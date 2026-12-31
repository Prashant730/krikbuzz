import express from "express";
import { RateLimiterMemory } from "rate-limiter-flexible";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { errorHandler } from "./error-handler.js";
import { rateLimit } from "./rate-limit.js";

describe("rateLimit", () => {
  it("returns 429 with Retry-After once the limit is used up", async () => {
    const app = express();
    const limiter = new RateLimiterMemory({ points: 2, duration: 60 });
    app.get("/", rateLimit(limiter, () => "k"), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);

    await request(app).get("/").expect(200);
    await request(app).get("/").expect(200);
    const blocked = await request(app).get("/").expect(429);
    const body = blocked.body as { error: { code: string } };
    expect(body.error.code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  });
});
