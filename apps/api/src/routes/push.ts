import { Router } from "express";
import PQueue from "p-queue";
import { RateLimiterMemory, type RateLimiterAbstract } from "rate-limiter-flexible";
import { z } from "zod";
import type { WicketPushService } from "../push/service.js";

// Only real browser push services, so the server cannot be made to call other hosts
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
const BASE64URL_RE = /^[A-Za-z0-9\-_]+=*$/;

const SubscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && PUSH_HOSTS.test(url.hostname);
    } catch {
      return false;
    }
  }),
  keys: z.object({
    p256dh: z.string().min(20).max(200).regex(BASE64URL_RE),
    auth: z.string().min(8).max(100).regex(BASE64URL_RE)
  })
});

export function createPushRouter(
  push: WicketPushService,
  publicKey?: string,
  options: { rateLimiter?: RateLimiterAbstract } = {}
): Router {
  const router = Router();
  const rateLimiter =
    options.rateLimiter ??
    new RateLimiterMemory({
      points: 10,
      duration: 15 * 60
    });
  const subscribeQueue = new PQueue({ concurrency: 1 });

  router.get("/push/key", (_req, res) => {
    res.json({ publicKey: publicKey ?? null });
  });
  router.post("/push/subscribe", async (req, res) => {
    try {
      await rateLimiter.consume(`push:${req.ip ?? "unknown"}`);
    } catch {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many push subscription attempts. Please wait and try again."
        }
      });
      return;
    }
    const parsed = SubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "BAD_SUBSCRIPTION", message: "Subscription rejected" } });
      return;
    }
    const accepted = await subscribeQueue.add(async () => {
      if (
        !push.hasSubscription(parsed.data.endpoint) &&
        push.getSubscriptionCount() >= 10_000
      ) {
        return false;
      }
      await push.subscribe(parsed.data);
      return true;
    });
    if (!accepted) {
      res.status(400).json({ error: { code: "BAD_SUBSCRIPTION", message: "Subscription rejected" } });
      return;
    }
    res.status(201).json({ ok: true });
  });
  return router;
}
