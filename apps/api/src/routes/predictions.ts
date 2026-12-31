import {
  CreatePredictionSchema,
  type CreatePredictionRequest,
  type LeaderboardEntry,
  type MatchState
} from "@krikbuzz/shared";
import { Router } from "express";
import { RateLimiterMemory, type RateLimiterAbstract } from "rate-limiter-flexible";
import { AppError } from "../lib/errors.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { validateBody } from "../middleware/validate.js";
import {
  getAllowedPredictionTarget,
  sumOverRuns,
  type PredictionsRepo
} from "../predictions/scoring.js";
import { isUniqueConstraintError } from "./auth.js";

export interface PredictionMatchContext {
  getState: () => MatchState | null;
  runInBallQueue: <T>(fn: () => Promise<T>) => Promise<T>;
  oversPerInnings: number;
}

export async function recoverUnscoredOvers(options: {
  matchId: string;
  repo: PredictionsRepo;
  oversPerInnings: number;
  onLeaderboard?: (entries: LeaderboardEntry[]) => void;
}): Promise<number> {
  const keys = await options.repo.getPendingOverKeys(options.matchId);
  let totalScored = 0;

  for (const key of keys) {
    const balls = await options.repo.getOverBalls(
      options.matchId,
      key.cycle,
      key.innings,
      key.over
    );
    const legalCount = balls.filter((b) => b.isLegal).length;
    if (legalCount >= 6) {
      totalScored += await options.repo.scoreOverTransaction({
        matchId: options.matchId,
        cycle: key.cycle,
        innings: key.innings,
        over: key.over,
        actualRuns: sumOverRuns(balls),
        isVoid: false
      });
    } else if (
      await options.repo.didInningsEnd(
        options.matchId,
        key.cycle,
        key.innings,
        options.oversPerInnings
      )
    ) {
      totalScored += await options.repo.scoreOverTransaction({
        matchId: options.matchId,
        cycle: key.cycle,
        innings: key.innings,
        over: key.over,
        actualRuns: null,
        isVoid: true
      });
    }
  }

  if (totalScored > 0 && options.onLeaderboard) {
    const entries = await options.repo.getLeaderboard(options.matchId);
    options.onLeaderboard(entries);
  }
  return totalScored;
}

export function createPredictionsRouter(options: {
  getSecret: () => string;
  repo: PredictionsRepo;
  getMatchContext: (matchId: string) => PredictionMatchContext | undefined;
  rateLimiter?: RateLimiterAbstract;
}): Router {
  const router = Router();
  const rateLimiter =
    options.rateLimiter ?? new RateLimiterMemory({ points: 10, duration: 60 });

  router.post(
    "/matches/:id/predictions",
    requireAuth(options.getSecret),
    rateLimit(
      rateLimiter,
      (req) => (req as AuthenticatedRequest).authUser!.id
    ),
    validateBody(CreatePredictionSchema),
    async (req: AuthenticatedRequest, res) => {
      const matchId = String(req.params.id);
      const ctx = options.getMatchContext(matchId);
      if (!ctx) {
        throw new AppError(404, "NOT_FOUND", "Match not found");
      }
      const { innings, over, bucket } = req.body as CreatePredictionRequest;
      const userId = req.authUser!.id;

      // Run lock check and insert inside the ball queue so it never races the first delivery.
      const created = await ctx.runInBallQueue(async () => {
        const state = ctx.getState();
        if (!state) {
          throw new AppError(409, "MATCH_NOT_READY", "Match is initializing");
        }
        const allowed = getAllowedPredictionTarget(state);
        if (innings !== allowed.innings || over !== allowed.over) {
          throw new AppError(
            409,
            "OVER_LOCKED",
            `Only innings ${allowed.innings}, over ${allowed.over} is open for predictions`
          );
        }
        const started = await options.repo.hasBallInOver(
          matchId,
          allowed.cycle,
          allowed.innings,
          allowed.over
        );
        if (started) {
          throw new AppError(
            409,
            "OVER_LOCKED",
            "This over has already started"
          );
        }

        try {
          return await options.repo.createPrediction({
            userId,
            matchId,
            cycle: allowed.cycle,
            innings: allowed.innings,
            over: allowed.over,
            bucket
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            throw new AppError(
              409,
              "ALREADY_PREDICTED",
              "You already submitted a prediction for this over"
            );
          }
          throw err;
        }
      });

      res.status(201).json(created);
    }
  );

  router.get(
    "/matches/:id/predictions/me",
    requireAuth(options.getSecret),
    async (req: AuthenticatedRequest, res) => {
      const matchId = String(req.params.id);
      if (!options.getMatchContext(matchId)) {
        throw new AppError(404, "NOT_FOUND", "Match not found");
      }
      const predictions = await options.repo.listUserPredictions(
        matchId,
        req.authUser!.id
      );
      res.json({ predictions });
    }
  );

  router.get("/matches/:id/leaderboard", async (req, res) => {
    const matchId = String(req.params.id);
    if (!options.getMatchContext(matchId)) {
      throw new AppError(404, "NOT_FOUND", "Match not found");
    }
    const entries = await options.repo.getLeaderboard(matchId);
    res.json({ entries });
  });

  return router;
}
