import express from "express";
import { RateLimiterMemory } from "rate-limiter-flexible";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { WicketPushService } from "../push/service.js";
import { createPushRouter } from "./push.js";

describe("createPushRouter", () => {
  it("validates base64url keys strictly and enforces per-IP rate limiting", async () => {
    const push = new WicketPushService({
      sender: { sendNotification: vi.fn(() => Promise.resolve({})) }
    });
    const router = express.Router();
    router.use(
      createPushRouter(push, "test-pub-key", {
        rateLimiter: new RateLimiterMemory({ points: 2, duration: 60 })
      })
    );
    const app = createApp({ apiRouter: router });

    const invalidKey = await request(app)
      .post("/api/push/subscribe")
      .send({
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        keys: { p256dh: "short!", auth: "bad" }
      });
    expect(invalidKey.status).toBe(400);

    const validSub = {
      endpoint: "https://fcm.googleapis.com/fcm/send/abc123",
      keys: {
        p256dh: "BOr4r8a1B2c3D4e5F6g7H8i9J0k1L2m3",
        auth: "AbCdEfGhIjKl"
      }
    };
    expect(
      (await request(app).post("/api/push/subscribe").send(validSub)).status
    ).toBe(201);
    expect(
      (await request(app).post("/api/push/subscribe").send(validSub)).status
    ).toBe(429);
  });
});
