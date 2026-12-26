import {
  BallsQuerySchema,
  type BallMessage,
  type MatchSummary
} from "@krikbuzz/shared";
import { Router } from "express";
import { AppError } from "../lib/errors.js";
import { parseOrThrow } from "../middleware/validate.js";

export interface MatchesRepo {
  listMatches(): Promise<MatchSummary[]>;
  matchExists(matchId: string): Promise<boolean>;
  getBallsSince(matchId: string, since: number): Promise<BallMessage[]>;
}

export function createMatchesRouter(options: { repo: MatchesRepo }): Router {
  const router = Router();

  router.get("/matches", async (_req, res) => {
    const matches = await options.repo.listMatches();
    res.json({ matches });
  });

  router.get("/matches/:id/balls", async (req, res) => {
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
