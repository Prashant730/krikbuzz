import {
  SimulateRequestSchema,
  type SimulateRequest,
  type UserRole
} from "@krikbuzz/shared";
import { Router } from "express";
import { AppError } from "../lib/errors.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validateBody } from "../middleware/validate.js";
import type { MatchSimulator } from "../simulator/service.js";

export function createSimulateRouter(options: {
  getSecret: () => string;
  getSimulator: (matchId: string) => MatchSimulator | undefined;
  resolveUserRole?: (userId: string) => Promise<UserRole | null>;
}): Router {
  const router = Router();

  router.post(
    "/matches/:id/simulate",
    requireAuth(options.getSecret),
    requireRole("ADMIN", options.resolveUserRole),
    validateBody(SimulateRequestSchema),
    async (req, res) => {
      const matchId = String(req.params.id);
      const sim = options.getSimulator(matchId);
      if (!sim) {
        throw new AppError(404, "NOT_FOUND", "Match not found");
      }
      const { outcome } = req.body as SimulateRequest;
      let ball;
      try {
        ball = await sim.tick(outcome);
      } catch (err) {
        if (err instanceof Error && /free hit/i.test(err.message)) {
          throw new AppError(409, "INVALID_FOR_FREE_HIT", err.message);
        }
        throw err;
      }
      res.status(201).json({ ball });
    }
  );

  return router;
}
