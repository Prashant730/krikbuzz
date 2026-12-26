import {
  CreateChatSchema,
  type ChatMessage,
  type CreateChatRequest
} from "@krikbuzz/shared";
import { Router } from "express";
import { RateLimiterMemory, type RateLimiterAbstract } from "rate-limiter-flexible";
import type { ChatModerator } from "../chat/moderation.js";
import { AppError } from "../lib/errors.js";
import {
  requireAuth,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import { parseOrThrow } from "../middleware/validate.js";

export interface ChatRepo {
  listMessages(matchId: string, limit?: number): Promise<ChatMessage[]>;
  saveMessage(input: {
    matchId: string;
    userId: string;
    name: string;
    text: string;
  }): Promise<ChatMessage>;
}

export function createChatRouter(options: {
  getSecret: () => string;
  repo: ChatRepo;
  moderator: ChatModerator;
  matchExists: (matchId: string) => Promise<boolean>;
  onMessage?: (msg: ChatMessage) => void;
  rateLimiter?: RateLimiterAbstract;
}): Router {
  const router = Router();
  const rateLimiter =
    options.rateLimiter ??
    new RateLimiterMemory({
      points: 5,
      duration: 10
    });

  router.get("/matches/:id/chat", async (req, res) => {
    const matchId = String(req.params.id);
    if (!(await options.matchExists(matchId))) {
      throw new AppError(404, "NOT_FOUND", "Match not found");
    }
    const messages = await options.repo.listMessages(matchId, 100);
    res.json({ messages });
  });

  router.post(
    "/matches/:id/chat",
    requireAuth(options.getSecret),
    async (req: AuthenticatedRequest, res) => {
      const matchId = String(req.params.id);
      const user = req.authUser!;

      // 1. Rate limit FIRST: 5 messages per 10 seconds -> 429
      try {
        await rateLimiter.consume(`chat:${user.id}`);
      } catch {
        throw new AppError(
          429,
          "RATE_LIMITED",
          "Too many chat messages. Limit is 5 every 10 seconds."
        );
      }

      if (!(await options.matchExists(matchId))) {
        throw new AppError(404, "NOT_FOUND", "Match not found");
      }

      // 2. Validate length 1–300
      const { text } = parseOrThrow<CreateChatRequest>(
        CreateChatSchema,
        req.body,
        "Message must be 1 to 300 characters"
      );

      // 3. Moderate (normalise + obscenity + Hinglish + cache + Groq 3s timeout)
      const verdict = await options.moderator.moderate(text);
      if (!verdict.allowed) {
        throw new AppError(
          422,
          "MODERATION_BLOCKED",
          "Your message was blocked by moderation."
        );
      }

      // 4. Save BEFORE broadcasting
      const saved = await options.repo.saveMessage({
        matchId,
        userId: user.id,
        name: user.name,
        text
      });
      options.onMessage?.(saved);

      res.status(201).json(saved);
    }
  );

  return router;
}
