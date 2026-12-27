import type { BallMessage, MatchStatus, ScoreSummary } from "./contracts.js";
import type { TeamRoster } from "./teams.js";

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  dismissal: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  wides: number;
  noBalls: number;
}

export interface ExtrasBreakdown {
  wide: number;
  noball: number;
  bye: number;
  legbye: number;
}

export interface OverRecord {
  innings: 1 | 2;
  over: number;
  bowler: string;
  runs: number;
  wickets: number;
  legalBalls: number;
}

export interface LastWicketInfo {
  playerOut: string;
  kind: string;
  bowler: string;
  runs: number;
  wickets: number;
  over: number;
  ball: number;
}

export interface InningsSnapshot {
  team: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  fours: number;
  sixes: number;
  extras: ExtrasBreakdown;
  batters: Record<string, BatterStats>;
  bowlers: Record<string, BowlerStats>;
  overRecords: OverRecord[];
}

export interface MatchState {
  teamA: TeamRoster;
  teamB: TeamRoster;
  oversPerInnings: number;
  cycle: number;
  innings: 1 | 2;
  status: MatchStatus;
  result: string | null;
  battingTeam: TeamRoster;
  bowlingTeam: TeamRoster;
  runs: number;
  wickets: number;
  legalBalls: number;
  over: number;
  ballInOver: number;
  striker: string;
  nonStriker: string;
  nextBatterIndex: number;
  bowler: string;
  previousBowler: string | null;
  isFreeHit: boolean;
  target: number | null;
  fours: number;
  sixes: number;
  extras: ExtrasBreakdown;
  batters: Record<string, BatterStats>;
  bowlers: Record<string, BowlerStats>;
  overRecords: OverRecord[];
  partnership: {
    runs: number;
    balls: number;
    batters: [string, string];
  };
  lastWicket: LastWicketInfo | null;
  innings1Summary: InningsSnapshot | null;
  lastSeq: number;
}

function makeBatter(name: string): BatterStats {
  return {
    name,
    runs: 0,
    ballsFaced: 0,
    fours: 0,
    sixes: 0,
    isOut: false,
    dismissal: null
  };
}

function makeBowler(name: string): BowlerStats {
  return {
    name,
    legalBalls: 0,
    runsConceded: 0,
    wickets: 0,
    wides: 0,
    noBalls: 0
  };
}

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calculateRequiredRunRate(
  target: number | null,
  runs: number,
  legalBalls: number,
  maxBalls: number
): number | null {
  if (target === null) return null;
  if (runs >= target) return 0;
  const remaining = maxBalls - legalBalls;
  if (remaining <= 0) return 0;
  return Number((((target - runs) * 6) / remaining).toFixed(2));
}

export function createInitialMatchState(options: {
  teamA: TeamRoster;
  teamB: TeamRoster;
  cycle?: number;
  oversPerInnings?: number;
  lastSeq?: number;
}): MatchState {
  const { teamA, teamB, cycle = 1, oversPerInnings = 20, lastSeq = 0 } = options;
  const striker = teamA.players[0]!;
  const nonStriker = teamA.players[1]!;
  const bowler = teamB.bowlers[0]!;

  return {
    teamA,
    teamB,
    oversPerInnings,
    cycle,
    innings: 1,
    status: "live",
    result: null,
    battingTeam: teamA,
    bowlingTeam: teamB,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    over: 1,
    ballInOver: 0,
    striker,
    nonStriker,
    nextBatterIndex: 2,
    bowler,
    previousBowler: null,
    isFreeHit: false,
    target: null,
    fours: 0,
    sixes: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    batters: {
      [striker]: makeBatter(striker),
      [nonStriker]: makeBatter(nonStriker)
    },
    bowlers: {
      [bowler]: makeBowler(bowler)
    },
    overRecords: [],
    partnership: {
      runs: 0,
      balls: 0,
      batters: [striker, nonStriker]
    },
    lastWicket: null,
    innings1Summary: null,
    lastSeq
  };
}

export function startSecondInnings(state: MatchState): MatchState {
  if (state.status !== "innings_break") {
    throw new Error("Cannot start second innings unless in innings_break");
  }
  const battingTeam = state.teamB;
  const bowlingTeam = state.teamA;
  const striker = battingTeam.players[0]!;
  const nonStriker = battingTeam.players[1]!;
  const bowler = bowlingTeam.bowlers[0]!;

  return {
    ...state,
    innings: 2,
    status: "live",
    battingTeam,
    bowlingTeam,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    over: 1,
    ballInOver: 0,
    striker,
    nonStriker,
    nextBatterIndex: 2,
    bowler,
    previousBowler: null,
    isFreeHit: false,
    fours: 0,
    sixes: 0,
    extras: { wide: 0, noball: 0, bye: 0, legbye: 0 },
    batters: {
      [striker]: makeBatter(striker),
      [nonStriker]: makeBatter(nonStriker)
    },
    bowlers: {
      [bowler]: makeBowler(bowler)
    },
    overRecords: [],
    partnership: {
      runs: 0,
      balls: 0,
      batters: [striker, nonStriker]
    },
    lastWicket: null
  };
}

export function getEligibleBowlers(state: MatchState): string[] {
  const maxBallsPerBowler = 4 * 6;
  return state.bowlingTeam.bowlers.filter((name) => {
    if (name === state.previousBowler) return false;
    const bowled = state.bowlers[name]?.legalBalls ?? 0;
    return bowled < maxBallsPerBowler;
  });
}

export function applyBall(state: MatchState, ball: BallMessage): MatchState {
  if (state.status === "completed") {
    throw new Error("Cannot apply ball to a completed match");
  }

  let current = state;
  if (current.status === "innings_break") {
    if (ball.innings !== 2) {
      throw new Error("First innings is over; expected innings 2 ball");
    }
    current = startSecondInnings(current);
  }

  if (ball.innings !== current.innings) {
    throw new Error(
      `Ball innings ${ball.innings} does not match state innings ${current.innings}`
    );
  }
  if (ball.over !== current.over) {
    throw new Error(
      `Ball over ${ball.over} does not match state over ${current.over}`
    );
  }

  const existingBowler = current.bowlers[ball.bowler] ?? makeBowler(ball.bowler);
  if (existingBowler.legalBalls >= 24) {
    throw new Error(`Bowler ${ball.bowler} exceeded max 4 overs`);
  }
  if (current.ballInOver === 0 && current.previousBowler === ball.bowler) {
    throw new Error(`Bowler ${ball.bowler} cannot bowl consecutive overs`);
  }

  if (
    current.isFreeHit &&
    ball.wicket !== null &&
    ball.wicket.kind !== "run_out"
  ) {
    throw new Error("Invalid wicket on free hit: only run_out is allowed");
  }

  const isWide = ball.extraType === "wide";
  const isNoBall = ball.extraType === "noball";
  const isBye = ball.extraType === "bye";
  const isLegBye = ball.extraType === "legbye";
  const isLegal = ball.isLegal;

  const totalBallRuns = ball.runsBat + ball.extraRuns;
  const batterRuns = isBye || isLegBye || isWide ? 0 : ball.runsBat;
  const bowlerRuns = isBye || isLegBye ? 0 : totalBallRuns;

  const batters: Record<string, BatterStats> = { ...current.batters };
  const strikerStats: BatterStats = {
    ...(batters[ball.striker] ?? makeBatter(ball.striker))
  };
  const nonStrikerStats: BatterStats = {
    ...(batters[ball.nonStriker] ?? makeBatter(ball.nonStriker))
  };

  if (!isWide) {
    strikerStats.ballsFaced += 1;
  }
  strikerStats.runs += batterRuns;
  if (batterRuns === 4) strikerStats.fours += 1;
  if (batterRuns === 6) strikerStats.sixes += 1;

  const bowlers: Record<string, BowlerStats> = { ...current.bowlers };
  const bowlerStats: BowlerStats = { ...existingBowler };
  if (isLegal) bowlerStats.legalBalls += 1;
  bowlerStats.runsConceded += bowlerRuns;
  if (isWide) bowlerStats.wides += 1;
  if (isNoBall) bowlerStats.noBalls += 1;

  const extras: ExtrasBreakdown = { ...current.extras };
  if (ball.extraType) {
    extras[ball.extraType] += ball.extraRuns;
  }

  const runs = current.runs + totalBallRuns;
  const legalBalls = current.legalBalls + (isLegal ? 1 : 0);
  const fours = current.fours + (batterRuns === 4 ? 1 : 0);
  const sixes = current.sixes + (batterRuns === 6 ? 1 : 0);

  let wickets = current.wickets;
  let striker = ball.striker;
  let nonStriker = ball.nonStriker;
  let nextBatterIndex = current.nextBatterIndex;
  let lastWicket = current.lastWicket;
  let partnership = {
    runs: current.partnership.runs + totalBallRuns,
    balls: current.partnership.balls + (isLegal ? 1 : 0),
    batters: [striker, nonStriker] as [string, string]
  };

  // Determine physical runs completed for strike rotation
  let runsRun: number;
  if (ball.wicket?.kind === "run_out" && ball.wicket.runsCompleted !== undefined) {
    runsRun = ball.wicket.runsCompleted;
  } else if (isWide) {
    runsRun = Math.max(0, ball.extraRuns - 1);
  } else if (isBye || isLegBye) {
    runsRun = ball.extraRuns;
  } else {
    runsRun = ball.runsBat;
  }

  if (runsRun % 2 === 1) {
    [striker, nonStriker] = [nonStriker, striker];
  }

  batters[ball.striker] = strikerStats;
  batters[ball.nonStriker] = nonStrikerStats;

  let wicketCredited = false;
  if (ball.wicket) {
    const outName = ball.wicket.playerOut;
    if (outName !== ball.striker && outName !== ball.nonStriker) {
      throw new Error(`Player out (${outName}) is not at the crease`);
    }
    const outStats: BatterStats = {
      ...(batters[outName] ?? makeBatter(outName)),
      isOut: true,
      dismissal: ball.wicket.kind
    };
    batters[outName] = outStats;
    wickets += 1;

    if (ball.wicket.kind !== "run_out") {
      bowlerStats.wickets += 1;
      wicketCredited = true;
    }

    lastWicket = {
      playerOut: outName,
      kind: ball.wicket.kind,
      bowler: ball.bowler,
      runs,
      wickets,
      over: ball.over,
      ball: ball.ball
    };

    if (wickets < 10) {
      const incoming = current.battingTeam.players[nextBatterIndex];
      if (!incoming) {
        throw new Error("No remaining batter available");
      }
      nextBatterIndex += 1;
      batters[incoming] = makeBatter(incoming);
      if (striker === outName) {
        striker = incoming;
      } else {
        nonStriker = incoming;
      }
      partnership = {
        runs: 0,
        balls: 0,
        batters: [striker, nonStriker]
      };
    } else {
      partnership = { runs: 0, balls: 0, batters: [striker, nonStriker] };
    }
  }

  bowlers[ball.bowler] = bowlerStats;

  // Update overRecords immutably
  const overRecords = current.overRecords.map((r) => ({ ...r }));
  let currentOverRec = overRecords.find(
    (r) => r.innings === current.innings && r.over === ball.over
  );
  if (!currentOverRec) {
    currentOverRec = {
      innings: current.innings,
      over: ball.over,
      bowler: ball.bowler,
      runs: 0,
      wickets: 0,
      legalBalls: 0
    };
    overRecords.push(currentOverRec);
  }
  currentOverRec.runs += totalBallRuns;
  if (ball.wicket) currentOverRec.wickets += 1;
  if (isLegal) currentOverRec.legalBalls += 1;
  // Silence unused warning if wicketCredited not needed outside stats
  void wicketCredited;

  // Free hit persists on wides/noballs, resets on legal balls
  const isFreeHit = isNoBall ? true : isLegal ? false : current.isFreeHit;

  // Over progression
  let ballInOver = current.ballInOver + (isLegal ? 1 : 0);
  let over = current.over;
  let previousBowler = current.previousBowler;
  if (ballInOver === 6) {
    ballInOver = 0;
    over += 1;
    previousBowler = ball.bowler;
    [striker, nonStriker] = [nonStriker, striker];
  }

  let status: MatchStatus = "live";
  let result: string | null = null;
  let target = current.target;
  let innings1Summary = current.innings1Summary;

  const maxBalls = current.oversPerInnings * 6;
  const targetReached =
    current.innings === 2 && target !== null && runs >= target;
  const inningsEnded = wickets >= 10 || legalBalls >= maxBalls;

  if (targetReached) {
    status = "completed";
    const wicketsLeft = 10 - wickets;
    result = `${current.battingTeam.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
  } else if (inningsEnded) {
    if (current.innings === 1) {
      status = "innings_break";
      target = runs + 1;
      innings1Summary = {
        team: current.battingTeam.name,
        runs,
        wickets,
        legalBalls,
        fours,
        sixes,
        extras,
        batters,
        bowlers,
        overRecords
      };
    } else if (target !== null) {
      status = "completed";
      if (runs === target - 1) {
        result = "Match tied";
      } else {
        const margin = target - 1 - runs;
        result = `${current.bowlingTeam.name} won by ${margin} run${margin === 1 ? "" : "s"}`;
      }
    }
  }

  return {
    ...current,
    runs,
    wickets,
    legalBalls,
    over,
    ballInOver,
    striker,
    nonStriker,
    nextBatterIndex,
    bowler: ball.bowler,
    previousBowler,
    isFreeHit,
    target,
    status,
    result,
    fours,
    sixes,
    extras,
    batters,
    bowlers,
    overRecords,
    partnership,
    lastWicket,
    innings1Summary,
    lastSeq: ball.seq
  };
}

export function replayBalls(
  initial: MatchState,
  balls: readonly BallMessage[]
): MatchState {
  return balls.reduce((acc, b) => applyBall(acc, b), initial);
}

export function toScoreSummary(state: MatchState): ScoreSummary {
  const maxBalls = state.oversPerInnings * 6;
  return {
    innings: state.innings,
    battingTeam: state.battingTeam.name,
    bowlingTeam: state.bowlingTeam.name,
    runs: state.runs,
    wickets: state.wickets,
    overs: formatOvers(state.legalBalls),
    legalBalls: state.legalBalls,
    runRate: calculateRunRate(state.runs, state.legalBalls),
    target: state.target,
    requiredRunRate: calculateRequiredRunRate(
      state.target,
      state.runs,
      state.legalBalls,
      maxBalls
    ),
    status: state.status,
    result: state.result
  };
}
