import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";

interface BodyParserError extends Error {
  status?: number;
  type?: string;
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message
      }
    });
    return;
  }

  if (err instanceof Error) {
    const bpErr = err as BodyParserError;
    if (bpErr.type === "entity.parse.failed" || (err instanceof SyntaxError && bpErr.status === 400)) {
      res.status(400).json({
        error: {
          code: "INVALID_JSON",
          message: "Invalid JSON payload"
        }
      });
      return;
    }
    if (bpErr.type === "entity.too.large" || bpErr.status === 413) {
      res.status(413).json({
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: "Request body exceeds allowed size"
        }
      });
      return;
    }
  }

  logger.error({ err, method: req.method, path: req.path }, "Unhandled request error");
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Internal server error"
    }
  });
}
