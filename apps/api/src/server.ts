import http from "node:http";
import { DEMO_MATCH_ID, type BallMessage } from "@krikbuzz/shared";
import express from "express";
import type { RateLimiterAbstract } from "rate-limiter-flexible";
import { AskService } from "./ai/ask.js";
import { CommentaryService, type CommentaryRepo } from "./ai/commentary.js";
import { SummaryService, type SummaryRepo } from "./ai/summary.js";
import { createApp } from "./app.js";
import { ChatModerator } from "./chat/moderation.js";
import { logger } from "./lib/logger.js";
import { sumOverRuns, type PredictionsRepo } from "./predictions/scoring.js";
import {
  InMemoryRealtimeBus,
  type RealtimeBus
} from "./realtime/bus.js";
import { createAskRouter } from "./routes/ask.js";
import { createAuthRouter, type AuthUserRepo } from "./routes/auth.js";
import { createChatRouter, type ChatRepo } from "./routes/chat.js";
import { createMatchesRouter, type MatchesRepo } from "./routes/matches.js";
import {
  createPredictionsRouter,
  recoverUnscoredOvers
} from "./routes/predictions.js";
import { createPushRouter } from "./routes/push.js";
import type { WicketPushService } from "./push/service.js";
import { createSimulateRouter } from "./routes/simulate.js";
import { MatchSimulator, type SimulatorStore } from "./simulator/service.js";
import { WsHub } from "./ws/hub.js";

export interface FullServerDeps {
  jwtSecret: string;
  jwtExpiresIn?: string;
  matchId?: string;
  simulatorEnabled?: boolean;
  simulatorIntervalMs?: number;
  authRepo: AuthUserRepo;
  matchesRepo: MatchesRepo;
  simulatorStore: SimulatorStore;
  predictionsRepo: PredictionsRepo;
  chatRepo: ChatRepo;
  commentaryRepo?: CommentaryRepo;
  summaryRepo: SummaryRepo;
  moderator?: ChatModerator;
  commentaryService?: CommentaryService;
  askService?: AskService;
  summaryService?: SummaryService;
  bus?: RealtimeBus;
  loginLimiter?: RateLimiterAbstract;
  loginIpLimiter?: RateLimiterAbstract;
  signupLimiter?: RateLimiterAbstract;
  matchesLimiter?: RateLimiterAbstract;
  pushLimiter?: RateLimiterAbstract;
  chatLimiter?: RateLimiterAbstract;
  askLimiter?: RateLimiterAbstract;
  onWicketBall?: (ball: BallMessage) => Promise<unknown> | void;
  webDistDir?: string;
  push?: { service: WicketPushService; publicKey?: string };
}

export interface FullServerHandle {
  server: http.Server;
  hub: WsHub;
  simulator: MatchSimulator;
  bus: RealtimeBus;
  start: (port?: number) => Promise<number>;
  shutdown: () => Promise<void>;
}

export async function createFullServer(
  deps: FullServerDeps
): Promise<FullServerHandle> {
  const matchId = deps.matchId ?? DEMO_MATCH_ID;
  const bus = deps.bus ?? new InMemoryRealtimeBus();
  const moderator = deps.moderator ?? new ChatModerator();
  const askService = deps.askService ?? new AskService();

  const commentaryService =
    deps.commentaryService ??
    new CommentaryService({
      repo: deps.commentaryRepo,
      matchId,
      onAsyncCommentary: (msg) => {
        void bus.publish(matchId, msg);
      }
    });
  await commentaryService.hydrateCache(matchId);

  const summaryService =
    deps.summaryService ??
    new SummaryService({
      repo: deps.summaryRepo,
      onSummary: (summary) => {
        void bus.publish(matchId, summary);
      }
    });

  const simulator = new MatchSimulator({
    matchId,
    store: deps.simulatorStore,
    intervalMs: deps.simulatorIntervalMs ?? 2500,
    onBallCommitted: async (event) => {
      deps.matchesRepo.invalidateCache?.();
      // Broadcast saved ball immediately (never blocked by AI)
      await bus.publish(event.matchId, event.ball);

      // Non-blocking commentary (template immediately on miss, AI async)
      const commentary = commentaryService.getCommentaryNow(event.ball);
      await bus.publish(event.matchId, commentary);

      if (event.ball.wicket && deps.onWicketBall) {
        void Promise.resolve(deps.onWicketBall(event.ball)).catch(() => {});
      }

      // Score completed over or void shortened over at innings end
      if (event.overCompleted) {
        const overBalls = await deps.predictionsRepo.getOverBalls(
          event.matchId,
          event.ball.cycle,
          event.ball.innings,
          event.ball.over
        );
        const scored = await deps.predictionsRepo.scoreOverTransaction({
          matchId: event.matchId,
          cycle: event.ball.cycle,
          innings: event.ball.innings,
          over: event.ball.over,
          actualRuns: sumOverRuns(overBalls),
          isVoid: false
        });
        if (scored > 0) {
          const entries = await deps.predictionsRepo.getLeaderboard(event.matchId);
          await bus.publish(event.matchId, {
            type: "leaderboard",
            matchId: event.matchId,
            entries
          });
        }
      } else if (event.inningsEnded) {
        const overBalls = await deps.predictionsRepo.getOverBalls(
          event.matchId,
          event.ball.cycle,
          event.ball.innings,
          event.ball.over
        );
        const legalCount = overBalls.filter((b) => b.isLegal).length;
        if (legalCount < 6) {
          const voided = await deps.predictionsRepo.scoreOverTransaction({
            matchId: event.matchId,
            cycle: event.ball.cycle,
            innings: event.ball.innings,
            over: event.ball.over,
            actualRuns: null,
            isVoid: true
          });
          if (voided > 0) {
            const entries = await deps.predictionsRepo.getLeaderboard(
              event.matchId
            );
            await bus.publish(event.matchId, {
              type: "leaderboard",
              matchId: event.matchId,
              entries
            });
          }
        }
      }

      // Generate innings summary once (non-blocking)
      if (event.inningsEnded) {
        const inn = event.ball.innings === 2 ? 2 : 1;
        void summaryService
          .generateOnce(event.matchId, event.nextState, inn)
          .catch((err: unknown) => {
            logger.error({ err, matchId: event.matchId, inn }, "Summary generation failed");
          });
      }
    }
  });

  await simulator.init();
  const initialState = simulator.getState();
  await recoverUnscoredOvers({
    matchId,
    repo: deps.predictionsRepo,
    oversPerInnings: initialState?.oversPerInnings ?? 20,
    onLeaderboard: (entries) => {
      void bus.publish(matchId, {
        type: "leaderboard",
        matchId,
        entries
      });
    }
  });

  const apiRouter = express.Router();
  const getSecret = () => deps.jwtSecret;

  apiRouter.use(
    createAuthRouter({
      repo: deps.authRepo,
      jwtSecret: deps.jwtSecret,
      jwtExpiresIn: deps.jwtExpiresIn,
      loginLimiter: deps.loginLimiter,
      loginIpLimiter: deps.loginIpLimiter,
      signupLimiter: deps.signupLimiter
    })
  );
  apiRouter.use(
    createMatchesRouter({
      repo: deps.matchesRepo,
      rateLimiter: deps.matchesLimiter
    })
  );
  apiRouter.use(
    createPredictionsRouter({
      getSecret,
      repo: deps.predictionsRepo,
      getMatchContext: (id) =>
        id === matchId
          ? {
              getState: () => simulator.getState(),
              runInBallQueue: (fn) => simulator.runInQueue(fn),
              oversPerInnings: simulator.getState()?.oversPerInnings ?? 20
            }
          : undefined
    })
  );
  apiRouter.use(
    createChatRouter({
      getSecret,
      repo: deps.chatRepo,
      moderator,
      matchExists: (id) => deps.matchesRepo.matchExists(id),
      rateLimiter: deps.chatLimiter,
      onMessage: (msg) => {
        void bus.publish(msg.matchId, msg);
      }
    })
  );
  apiRouter.use(
    createAskRouter({
      getSecret,
      askService,
      rateLimiter: deps.askLimiter,
      getMatchState: (id) => (id === matchId ? simulator.getState() : undefined)
    })
  );
  apiRouter.use(
    createSimulateRouter({
      getSecret,
      getSimulator: (id) => (id === matchId ? simulator : undefined),
      resolveUserRole: deps.authRepo.findRoleById
        ? (userId) => deps.authRepo.findRoleById!(userId)
        : undefined
    })
  );

  if (deps.push) {
    apiRouter.use(
      createPushRouter(deps.push.service, deps.push.publicKey, {
        rateLimiter: deps.pushLimiter
      })
    );
  }

  const app = createApp({ apiRouter, webDistDir: deps.webDistDir });
  const server = http.createServer(app);
  const hub = new WsHub({
    server,
    matchExists: (id) => deps.matchesRepo.matchExists(id),
    getBallsSince: (id, since) => deps.matchesRepo.getBallsSince(id, since)
  });

  const unsubscribe = bus.subscribe((targetMatchId, msg) => {
    if (!deps.simulatorEnabled && targetMatchId === matchId && msg.type === "ball") {
      simulator.applyExternalBall(msg);
      deps.matchesRepo.invalidateCache?.();
    }
    hub.broadcast(targetMatchId, msg);
  });

  if (deps.simulatorEnabled) {
    simulator.start();
  }

  return {
    server,
    hub,
    simulator,
    bus,
    async start(port = 3000) {
      await new Promise<void>((resolve) => {
        server.listen(port, () => resolve());
      });
      const addr = server.address() as { port: number };
      return addr.port;
    },
    async shutdown() {
      simulator.stop();
      await simulator.waitForIdle();
      unsubscribe();
      await hub.close();
      await bus.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}
