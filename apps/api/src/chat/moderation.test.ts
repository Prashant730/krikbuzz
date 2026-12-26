import type { ChatMessage } from "@krikbuzz/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { signToken } from "../lib/jwt.js";
import { createChatRouter, type ChatRepo } from "../routes/chat.js";
import { ChatModerator } from "./moderation.js";

const SECRET = "chat-test-secret-123456789";

function buildChatApp(options?: {
  aiClassifier?: (text: string, signal: AbortSignal) => Promise<boolean>;
  timeoutMs?: number;
}) {
  const stored: ChatMessage[] = [];
  const broadcasted: ChatMessage[] = [];
  let seq = 1;
  const repo: ChatRepo = {
    listMessages: () => Promise.resolve([...stored]),
    saveMessage: (input) => {
      const msg: ChatMessage = {
        type: "chat",
        id: `c${seq++}`,
        matchId: input.matchId,
        userId: input.userId,
        name: input.name,
        text: input.text,
        createdAt: new Date().toISOString()
      };
      stored.push(msg);
      return Promise.resolve(msg);
    }
  };
  const router = express.Router();
  router.use(
    createChatRouter({
      getSecret: () => SECRET,
      repo,
      moderator: new ChatModerator(options),
      matchExists: (id) => Promise.resolve(id === "m1"),
      onMessage: (msg) => broadcasted.push(msg)
    })
  );
  const token = signToken(
    { id: "u1", email: "fan@krik.io", name: "Riya", role: "FAN" },
    SECRET
  );
  return { app: createApp({ apiRouter: router }), token, stored, broadcasted };
}

describe("chat moderation and rate limiting", () => {
  it("rate limits the 6th message within 10 seconds with 429", async () => {
    const { app, token, stored } = buildChatApp();
    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app)
        .post("/api/matches/m1/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ text: `Go team ${i}!` });
      expect(res.status).toBe(201);
    }
    const sixth = await request(app)
      .post("/api/matches/m1/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "Sixth message" });
    expect(sixth.status).toBe(429);
    expect(stored).toHaveLength(5);
  });

  it("blocks disguised English and Hinglish abuse with 422 without storing or broadcasting", async () => {
    const { app, token, stored, broadcasted } = buildChatApp();
    const samples = [
      "f u c k you",
      "f.u.u.u.c.k",
      "m@d@rch0d",
      "what a chuuutiya shot",
      "b.h.o.s.d.i"
    ];
    for (const text of samples) {
      const res = await request(app)
        .post("/api/matches/m1/chat")
        .set("Authorization", `Bearer ${token}`)
        .send({ text });
      expect(res.status, `expected 422 for: ${text}`).toBe(422);
    }
    expect(stored).toHaveLength(0);
    expect(broadcasted).toHaveLength(0);
  });

  it('allows "Kohli killed it" and falls back to local filter when AI fails/times out', async () => {
    const failingAi = vi.fn(() => Promise.reject(new Error("Groq down")));
    const { app, token, stored } = buildChatApp({ aiClassifier: failingAi });

    const res = await request(app)
      .post("/api/matches/m1/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "Kohli killed it" });

    expect(res.status).toBe(201);
    expect(failingAi).toHaveBeenCalledTimes(1);
    expect(stored[0]!.text).toBe("Kohli killed it");
  });

  it("caches AI verdict so repeated clean text skips AI call", async () => {
    const ai = vi.fn(() => Promise.resolve(false));
    const { app, token } = buildChatApp({ aiClassifier: ai });

    await request(app)
      .post("/api/matches/m1/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "What a cover drive" });
    await request(app)
      .post("/api/matches/m1/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ text: "What a cover drive" });

    expect(ai).toHaveBeenCalledTimes(1);
  });
});
