import {
  AskRequestSchema,
  type AskRequest,
  type MatchState
} from "@krikbuzz/shared";
import { Router } from "express";
import { RateLimiterMemory, type RateLimiterAbstract } from "rate-limiter-flexible";
import type { AskService } from "../ai/ask.js";
import { AppError } from "../lib/errors.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { parseOrThrow } from "../middleware/validate.js";

export function createAskRouter(options: {
  getSecret: () => string;
  askService: AskService;
  getMatchState: (matchId: string) => MatchState | null | undefined;
  rateLimiter?: RateLimiterAbstract;
}): Router {
  const router = Router();
  const rateLimiter =
    options.rateLimiter ??
    new RateLimiterMemory({
      points: 15,
      duration: 60
    });

  router.post(
    "/matches/:id/ask",
    requireAuth(options.getSecret),
    async (req: AuthenticatedRequest, res) => {
      const matchId = String(req.params.id);
      const user = req.authUser!;

      const state = options.getMatchState(matchId);
      if (state === undefined) {
        throw new AppError(404, "NOT_FOUND", "Match not found");
      }

      const { question } = parseOrThrow<AskRequest>(
        AskRequestSchema,
        req.body,
        "Question must be 1 to 300 characters"
      );

      try {
        await rateLimiter.consume(`ask:${user.id}`);
      } catch {
        throw new AppError(
          429,
          "RATE_LIMITED",
          "Too many questions. Please wait a minute and try again."
        );
      }

      const result = await options.askService.answer(state, question);
      res.json(result);
    }
  );

  return router;
}
