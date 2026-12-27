import {
  applyBall,
  createInitialMatchState,
  getMatchTeams,
  replayBalls,
  startSecondInnings,
  type BallMessage,
  type MatchState,
  type MatchStatus,
  type SimulateOutcome
} from "@krikbuzz/shared";
import PQueue from "p-queue";
import { logger } from "../lib/logger.js";
import { generateNextBall } from "./generator.js";

export interface MatchRecordSnapshot {
  id: string;
  seed: string;
  cycle: number;
  cycleStartSeq: number;
  lastSeq: number;
  oversPerInnings: number;
  status: MatchStatus;
}

export interface SimulatorStore {
  loadMatch(matchId: string): Promise<MatchRecordSnapshot>;
  loadBallsForCycle(matchId: string, cycle: number): Promise<BallMessage[]>;
  saveBallAndMatchState(
    matchId: string,
    ball: BallMessage,
    meta: {
      cycle: number;
      cycleStartSeq: number;
      lastSeq: number;
      status: MatchStatus;
    }
  ): Promise<void>;
  pruneCycles?(matchId: string, currentCycle: number): Promise<void>;
}

export interface BallCommittedEvent {
  matchId: string;
  ball: BallMessage;
  prevState: MatchState;
  nextState: MatchState;
  cycleStartSeq: number;
  overCompleted: boolean;
  inningsEnded: boolean;
  cycleRestarted: boolean;
}

export interface SimulatorOptions {
  matchId: string;
  store: SimulatorStore;
  intervalMs?: number;
  retryPauseMs?: number;
  onBeforeSave?: (event: {
    matchId: string;
    ball: BallMessage;
    prevState: MatchState;
    nextState: MatchState;
  }) => Promise<void> | void;
  onBallCommitted?: (event: BallCommittedEvent) => Promise<void> | void;
}

function isBallSeqUniqueError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    err.code === "P2002"
  );
}

export class MatchSimulator {
  private readonly matchId: string;
  private readonly store: SimulatorStore;
  private readonly intervalMs: number;
  private readonly retryPauseMs: number;
  private readonly queue = new PQueue({ concurrency: 1 });
  private readonly onBeforeSave?: SimulatorOptions["onBeforeSave"];
  private readonly onBallCommitted?: SimulatorOptions["onBallCommitted"];

  private seed = "";
  private cycleStartSeq = 0;
  private state: MatchState | null = null;
  private deliveryIndex = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pausedUntil = 0;
  private started = false;
  private syncInFlight: Promise<MatchState> | null = null;

  constructor(options: SimulatorOptions) {
    this.matchId = options.matchId;
    this.store = options.store;
    this.intervalMs = options.intervalMs ?? 2500;
    this.retryPauseMs = options.retryPauseMs ?? 2000;
    this.onBeforeSave = options.onBeforeSave;
    this.onBallCommitted = options.onBallCommitted;
  }

  async init(): Promise<MatchState> {
    const match = await this.store.loadMatch(this.matchId);
    const balls = await this.store.loadBallsForCycle(this.matchId, match.cycle);

    this.seed = match.seed;
    this.cycleStartSeq = match.cycleStartSeq;

    const { teamA, teamB } = getMatchTeams(this.matchId);
    const base = createInitialMatchState({
      teamA,
      teamB,
      cycle: match.cycle,
      oversPerInnings: match.oversPerInnings,
      lastSeq: match.cycleStartSeq
    });

    const restored = replayBalls(base, balls);
    this.state = restored;
    this.deliveryIndex = balls.filter(
      (b) => b.innings === restored.innings
    ).length;
    return restored;
  }

  getState(): MatchState | null {
    return this.state;
  }

  getCycleStartSeq(): number {
    return this.cycleStartSeq;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.timer = setInterval(() => {
      if (Date.now() < this.pausedUntil || this.queue.size > 0) return;
      void this.tick().catch((err: unknown) => {
        logger.error({ err, matchId: this.matchId }, "Simulator tick failed");
      });
    }, this.intervalMs);
  }

  stop(): void {
    this.started = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async waitForIdle(): Promise<void> {
    await this.queue.onIdle();
  }

  runInQueue<T>(fn: () => Promise<T>): Promise<T> {
    return this.queue.add(fn);
  }

  private triggerReplicaSync(): void {
    if (this.syncInFlight) return;
    this.syncInFlight = this.init().finally(() => {
      this.syncInFlight = null;
    });
    void this.syncInFlight.catch(() => {});
  }

  /**
   * Advances local in-memory state on non-leader replicas (SIMULATOR_ENABLED=false)
   * when Redis pub/sub delivers a committed ball. Falls back to DB reload on gaps.
   */
  applyExternalBall(ball: BallMessage): void {
    const current = this.state;
    if (!current) {
      this.triggerReplicaSync();
      return;
    }
    if (ball.cycle < current.cycle) return;
    if (ball.cycle === current.cycle && ball.seq <= current.lastSeq) return;
    if (ball.seq > current.lastSeq + 1) {
      this.triggerReplicaSync();
      return;
    }

    try {
      let base = current;
      let cycleStartSeq = this.cycleStartSeq;
      let nextDeliveryIndex = this.deliveryIndex + 1;
      if (ball.cycle > current.cycle) {
        if (ball.innings !== 1 || ball.over !== 1) {
          this.triggerReplicaSync();
          return;
        }
        cycleStartSeq = ball.seq - 1;
        base = createInitialMatchState({
          teamA: current.teamA,
          teamB: current.teamB,
          cycle: ball.cycle,
          oversPerInnings: current.oversPerInnings,
          lastSeq: cycleStartSeq
        });
        nextDeliveryIndex = 1;
      } else if (base.status === "innings_break" && ball.innings === 2) {
        base = startSecondInnings(base);
        nextDeliveryIndex = 1;
      }
      this.state = applyBall(base, ball);
      this.cycleStartSeq = cycleStartSeq;
      this.deliveryIndex = nextDeliveryIndex;
    } catch {
      this.triggerReplicaSync();
    }
  }

  tick(forcedOutcome?: SimulateOutcome): Promise<BallMessage | null> {
    return this.queue.add(() => this.runTickAttempt(forcedOutcome, true));
  }

  private async runTickAttempt(
    forcedOutcome: SimulateOutcome | undefined,
    allowResync: boolean
  ): Promise<BallMessage | null> {
    if (!this.state) {
      await this.init();
    }
    const currentRaw = this.state!;
    let prevState = currentRaw;
    let cycleStartSeq = this.cycleStartSeq;
    let deliveryIndex = this.deliveryIndex;
    let cycleRestarted = false;

    if (prevState.status === "completed") {
      const nextCycle = prevState.cycle + 1;
      cycleStartSeq = prevState.lastSeq;
      prevState = createInitialMatchState({
        teamA: prevState.teamA,
        teamB: prevState.teamB,
        cycle: nextCycle,
        oversPerInnings: prevState.oversPerInnings,
        lastSeq: prevState.lastSeq
      });
      deliveryIndex = 0;
      cycleRestarted = true;
    } else if (prevState.status === "innings_break") {
      prevState = startSecondInnings(prevState);
      deliveryIndex = 0;
    }

    const ball = generateNextBall({
      seed: this.seed,
      state: prevState,
      deliveryIndex,
      forcedOutcome
    });
    const nextState = applyBall(prevState, ball);

    if (this.onBeforeSave) {
      await this.onBeforeSave({ matchId: this.matchId, ball, prevState, nextState });
    }

    // Save before updating in-memory state or broadcasting!
    try {
      await this.store.saveBallAndMatchState(this.matchId, ball, {
        cycle: nextState.cycle,
        cycleStartSeq,
        lastSeq: nextState.lastSeq,
        status: nextState.status
      });
    } catch (err) {
      if (allowResync && isBallSeqUniqueError(err)) {
        logger.warn(
          { matchId: this.matchId, seq: ball.seq },
          "Duplicate ball seq detected; resyncing simulator from DB"
        );
        await this.init();
        return this.runTickAttempt(forcedOutcome, false);
      }
      this.pausedUntil = Date.now() + this.retryPauseMs;
      throw err;
    }

    this.cycleStartSeq = cycleStartSeq;
    this.state = nextState;
    this.deliveryIndex = deliveryIndex + 1;
    this.pausedUntil = 0;

    if (cycleRestarted && this.store.pruneCycles) {
      await this.store.pruneCycles(this.matchId, nextState.cycle).catch((err: unknown) => {
        logger.error({ err, matchId: this.matchId }, "Failed to prune old cycles");
      });
    }

    const overCompleted = ball.isLegal && ball.ball === 6;
    const inningsEnded =
      nextState.status === "innings_break" ||
      nextState.status === "completed";

    if (this.onBallCommitted) {
      await this.onBallCommitted({
        matchId: this.matchId,
        ball,
        prevState,
        nextState,
        cycleStartSeq,
        overCompleted,
        inningsEnded,
        cycleRestarted
      });
    }

    return ball;
  }
}
