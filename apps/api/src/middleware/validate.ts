import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { AppError } from "../lib/errors.js";

export function parseOrThrow<T>(
  schema: ZodType<T>,
  input: unknown,
  fallbackMessage = "Invalid request input"
): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const message = firstIssue
      ? `${firstIssue.path.join(".") || "input"}: ${firstIssue.message}`
      : fallbackMessage;
    throw new AppError(400, "VALIDATION_ERROR", message);
  }
  return result.data;
}

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    req.body = parseOrThrow(schema, req.body, "Invalid request body");
    next();
  };
}
