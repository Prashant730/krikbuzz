import type { NextFunction, Request, Response } from "express";
import type { RateLimiterAbstract } from "rate-limiter-flexible";
import { AppError } from "../lib/errors.js";

export function rateLimit(
  limiter: RateLimiterAbstract,
  getKey: (req: Request) => string
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await limiter.consume(getKey(req));
    } catch (rejection) {
      const msBeforeNext =
        typeof rejection === "object" &&
        rejection !== null &&
        "msBeforeNext" in rejection &&
        typeof rejection.msBeforeNext === "number"
          ? rejection.msBeforeNext
          : undefined;
      if (msBeforeNext && msBeforeNext > 0) {
        res.setHeader("Retry-After", Math.ceil(msBeforeNext / 1000));
      }
      throw new AppError(
        429,
        "RATE_LIMITED",
        "Too many requests. Please wait a moment and try again."
      );
    }
    next();
  };
}
