import { Router } from "express";
import { z } from "zod";
import type { WicketPushService } from "../push/service.js";

// Only real browser push services, so the server cannot be made to call other hosts
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;

const SubscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && PUSH_HOSTS.test(url.hostname);
  }),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) })
});

export function createPushRouter(push: WicketPushService, publicKey?: string): Router {
  const router = Router();
  router.get("/push/key", (_req, res) => {
    res.json({ publicKey: publicKey ?? null });
  });
  router.post("/push/subscribe", async (req, res) => {
    const parsed = SubscriptionSchema.safeParse(req.body);
    if (
      !parsed.success ||
      (!push.hasSubscription(parsed.data.endpoint) &&
        push.getSubscriptionCount() >= 10_000)
    ) {
      res.status(400).json({ error: { code: "BAD_SUBSCRIPTION", message: "Subscription rejected" } });
      return;
    }
    await push.subscribe(parsed.data);
    res.status(201).json({ ok: true });
  });
  return router;
}
