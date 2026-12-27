import type { User, UserRole } from "@krikbuzz/shared";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.js";
import { verifyToken } from "../lib/jwt.js";

export interface AuthenticatedRequest extends Request {
  authUser?: User;
}

export function requireAuth(getSecret: () => string) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    const token = header.slice("Bearer ".length).trim();
    if (!token) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    try {
      req.authUser = verifyToken(token, getSecret());
      next();
    } catch {
      throw new AppError(401, "UNAUTHORIZED", "Invalid or expired token");
    }
  };
}

export function requireRole(
  role: UserRole,
  resolveUserRole?: (userId: string) => Promise<UserRole | null>
) {
  return async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ) => {
    if (!req.authUser) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    if (req.authUser.role !== role) {
      throw new AppError(403, "FORBIDDEN", "Insufficient permissions");
    }
    if (resolveUserRole) {
      const currentRole = await resolveUserRole(req.authUser.id);
      if (!currentRole) {
        throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      }
      if (currentRole !== role) {
        throw new AppError(403, "FORBIDDEN", "Insufficient permissions");
      }
    }
    next();
  };
}
