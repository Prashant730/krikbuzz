import type { AdminOverview, UserRole } from "@krikbuzz/shared";
import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth.js";

export type AdminOverviewData = AdminOverview;

export function createAdminRouter(options: {
  getSecret: () => string;
  resolveUserRole?: (userId: string) => Promise<UserRole | null>;
  getOverview: () => Promise<AdminOverviewData>;
}): Router {
  const router = Router();

  router.get(
    "/admin/overview",
    requireAuth(options.getSecret),
    requireRole("ADMIN", options.resolveUserRole),
    async (_req, res) => {
      const overview = await options.getOverview();
      res.json(overview);
    }
  );

  return router;
}
