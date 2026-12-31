import http from "node:http";
import { DEMO_MATCH_ID, type BallMessage } from "@krikbuzz/shared";
import express from "express";
import { RateLimiterMemory, type RateLimiterAbstract } from "rate-limiter-flexible";
import { AskService } from "./ai/ask.js";
import { CommentaryService, type CommentaryRepo } from "./ai/commentary.js";
import { SummaryService, type SummaryRepo } from "./ai/summary.js";
import { createApp } from "./app.js";
import { ChatModerator } from "./chat/moderation.js";
import { logger } from "./lib/logger.js";
import { rateLimit } from "./middleware/rate-limit.js";
import { sumOverRuns, type PredictionsRepo } from "./predictions/scoring.js";
import {
  InMemoryRealtimeBus,
  type RealtimeBus
} from "./realtime/bus.js";
import { createAdminRouter, type AdminOverviewData } from "./routes/admin.js";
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
  matchIds?: readonly string[];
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
  createCommentaryService?: (matchId: string) => CommentaryService;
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
  apiLimiter?: RateLimiterAbstract;
  predictionLimiter?: RateLimiterAbstract;
  onWicketBall?: (ball: BallMessage) => Promise<unknown> | void;
  webDistDir?: string;
  push?: { service: WicketPushService; publicKey?: string };
  getAdminOverview?: (ctx: {
    wsClients: number;
    pushSubscriptions: number;
  }) => Promise<AdminOverviewData>;
}

export interface FullServerHandle {
  server: http.Server;
  hub: WsHub;
  simulator: MatchSimulator;
  simulators: Map<string, MatchSimulator>;
  bus: RealtimeBus;
  start: (port?: number) => Promise<number>;
  shutdown: () => Promise<void>;
}

export async function createFullServer(
  deps: FullServerDeps
): Promise<FullServerHandle> {
  const matchIds =
    deps.matchIds && deps.matchIds.length > 0
      ? deps.matchIds
      : [deps.matchId ?? DEMO_MATCH_ID];
  const primaryMatchId = matchIds[0]!;
  const bus = deps.bus ?? new InMemoryRealtimeBus();
  const moderator = deps.moderator ?? new ChatModerator();
  const askService = deps.askService ?? new AskService();

  const commentaryServices = new Map<string, CommentaryService>();
  for (const id of matchIds) {
    const svc =
      deps.createCommentaryService?.(id) ??
      deps.commentaryService ??
      new CommentaryService({
        repo: deps.commentaryRepo,
        matchId: id,
        onAsyncCommentary: (msg) => {
          void bus.publish(id, msg);
        }
      });
    await svc.hydrateCache(id);
    commentaryServices.set(id, svc);
  }

  const summaryService =
    deps.summaryService ??
    new SummaryService({
      repo: deps.summaryRepo,
      onSummary: (summary) => {
        void bus.publish(summary.matchId, summary);
      }
    });

  const simulators = new Map<string, MatchSimulator>();
  const startTimers: ReturnType<typeof setTimeout>[] = [];

  for (const id of matchIds) {
    const commentaryService = commentaryServices.get(id)!;
    const sim = new MatchSimulator({
      matchId: id,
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

    await sim.init();
    const initialState = sim.getState();
    await recoverUnscoredOvers({
      matchId: id,
      repo: deps.predictionsRepo,
      oversPerInnings: initialState?.oversPerInnings ?? 20,
      onLeaderboard: (entries) => {
        void bus.publish(id, {
          type: "leaderboard",
          matchId: id,
          entries
        });
      }
    });
    simulators.set(id, sim);
  }

  const simulator = simulators.get(primaryMatchId)!;

  const apiRouter = express.Router();
  const getSecret = () => deps.jwtSecret;

  // Baseline per-IP limit for every /api route (health check is outside this router)
  const apiLimiter =
    deps.apiLimiter ?? new RateLimiterMemory({ points: 600, duration: 60 });
  apiRouter.use(rateLimit(apiLimiter, (req) => req.ip ?? "unknown"));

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
      rateLimiter: deps.predictionLimiter,
      getMatchContext: (id) => {
        const sim = simulators.get(id);
        return sim
          ? {
              getState: () => sim.getState(),
              runInBallQueue: (fn) => sim.runInQueue(fn),
              oversPerInnings: sim.getState()?.oversPerInnings ?? 20
            }
          : undefined;
      }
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
      getMatchState: (id) => simulators.get(id)?.getState()
    })
  );
  apiRouter.use(
    createSimulateRouter({
      getSecret,
      getSimulator: (id) => simulators.get(id),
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

  let getWsClients = () => 0;
  if (deps.getAdminOverview) {
    const getOverview = deps.getAdminOverview;
    apiRouter.use(
      createAdminRouter({
        getSecret,
        resolveUserRole: deps.authRepo.findRoleById
          ? (userId) => deps.authRepo.findRoleById!(userId)
          : undefined,
        getOverview: () =>
          getOverview({
            wsClients: getWsClients(),
            pushSubscriptions: deps.push?.service.getSubscriptionCount() ?? 0
          })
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
  getWsClients = () => hub.getClientCount();

  const unsubscribe = bus.subscribe((targetMatchId, msg) => {
    if (!deps.simulatorEnabled && msg.type === "ball") {
      simulators.get(targetMatchId)?.applyExternalBall(msg);
      deps.matchesRepo.invalidateCache?.();
    }
    hub.broadcast(targetMatchId, msg);
  });

  if (deps.simulatorEnabled) {
    let idx = 0;
    for (const sim of simulators.values()) {
      if (idx === 0) {
        sim.start();
      } else {
        const timer = setTimeout(() => sim.start(), idx * 800);
        timer.unref();
        startTimers.push(timer);
      }
      idx += 1;
    }
  }

  return {
    server,
    hub,
    simulator,
    simulators,
    bus,
    async start(port = 3000) {
      await new Promise<void>((resolve) => {
        server.listen(port, () => resolve());
      });
      const addr = server.address() as { port: number };
      return addr.port;
    },
    async shutdown() {
      for (const timer of startTimers) clearTimeout(timer);
      for (const sim of simulators.values()) sim.stop();
      await Promise.all(
        Array.from(simulators.values(), (sim) => sim.waitForIdle())
      );
      unsubscribe();
      await hub.close();
      await bus.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  };
}
