import {
  BallsQuerySchema,
  type BallMessage,
  type MatchSummary
} from "@krikbuzz/shared";
import { Router } from "express";
import type { RateLimiterAbstract } from "rate-limiter-flexible";
import { AppError } from "../lib/errors.js";
import { parseOrThrow } from "../middleware/validate.js";

export interface MatchesRepo {
  listMatches(): Promise<MatchSummary[]>;
  matchExists(matchId: string): Promise<boolean>;
  getBallsSince(matchId: string, since: number): Promise<BallMessage[]>;
  invalidateCache?(): void;
}

export function createMatchesRouter(options: {
  repo: MatchesRepo;
  rateLimiter?: RateLimiterAbstract;
}): Router {
  const router = Router();

  const checkRate = async (ip: string | undefined) => {
    if (!options.rateLimiter) return;
    try {
      await options.rateLimiter.consume(`matches:${ip ?? "unknown"}`);
    } catch {
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests. Please wait a moment and try again."
      );
    }
  };

  router.get("/matches", async (req, res) => {
    await checkRate(req.ip);
    const matches = await options.repo.listMatches();
    res.json({ matches });
  });

  router.get("/matches/:id/balls", async (req, res) => {
    await checkRate(req.ip);
    const matchId = String(req.params.id);
    const { since } = parseOrThrow(
      BallsQuerySchema,
      req.query,
      "Invalid since query parameter"
    );
    const exists = await options.repo.matchExists(matchId);
    if (!exists) {
      throw new AppError(404, "NOT_FOUND", "Match not found");
    }
    const balls = await options.repo.getBallsSince(matchId, since);
    // Guarantee strictly ascending order
    balls.sort((a, b) => a.seq - b.seq);
    res.json({ balls });
  });

  return router;
}
