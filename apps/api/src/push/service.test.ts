import type { BallMessage } from "@krikbuzz/shared";
import type { PushSubscription } from "web-push";
import { describe, expect, it, vi } from "vitest";
import { WicketPushService, type PushSubscriptionRepo } from "./service.js";

function makeBall(withWicket: boolean): BallMessage {
  return {
    type: "ball",
    seq: 10,
    cycle: 1,
    innings: 1,
    over: 2,
    ball: 4,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Harsh Gowda",
    runsBat: 0,
    extraType: null,
    extraRuns: 0,
    wicket: withWicket ? { kind: "bowled", playerOut: "Aarav Rao" } : null
  };
}

describe("WicketPushService", () => {
  it("skips non-wicket balls, sends wicket alerts, persists across restart, and removes expired (410/404) subscriptions", async () => {
    const stored = new Map<string, PushSubscription>();
    const repo: PushSubscriptionRepo = {
      list: vi.fn(() => Promise.resolve(Array.from(stored.values()))),
      upsert: vi.fn((sub: PushSubscription) => {
        stored.set(sub.endpoint, sub);
        return Promise.resolve();
      }),
      delete: vi.fn((endpoint: string) => {
        stored.delete(endpoint);
        return Promise.resolve();
      })
    };

    const sendNotification = vi.fn((sub: { endpoint: string }) => {
      if (sub.endpoint.includes("expired")) {
        return Promise.reject(Object.assign(new Error("Gone"), { statusCode: 410 }));
      }
      if (sub.endpoint.includes("missing")) {
        return Promise.reject(
          Object.assign(new Error("Not Found"), { statusCode: 404 })
        );
      }
      return Promise.resolve({ statusCode: 201 });
    });

    const service = new WicketPushService({
      sender: { sendNotification },
      repo
    });
    const makeSub = (endpoint: string) => ({
      endpoint,
      keys: { p256dh: "k1", auth: "a1" }
    });
    await service.subscribe(makeSub("https://push.example/active"));
    await service.subscribe(makeSub("https://push.example/expired"));
    await service.subscribe(makeSub("https://push.example/missing"));

    expect(stored.size).toBe(3);

    // Simulate restart with a fresh instance hydrated from repo
    const restarted = new WicketPushService({
      sender: { sendNotification },
      repo
    });
    await restarted.hydrate();
    expect(restarted.getSubscriptionCount()).toBe(3);

    expect(await restarted.notifyIfWicket(makeBall(false))).toEqual({
      sent: 0,
      removed: 0
    });
    expect(sendNotification).not.toHaveBeenCalled();

    const res = await restarted.notifyIfWicket(makeBall(true));
    expect(res).toEqual({ sent: 1, removed: 2 });
    expect(restarted.getSubscriptionCount()).toBe(1);
    expect(restarted.hasSubscription("https://push.example/active")).toBe(true);
    expect(restarted.hasSubscription("https://push.example/expired")).toBe(false);
    expect(restarted.hasSubscription("https://push.example/missing")).toBe(false);
    expect(stored.size).toBe(1);
    expect(stored.has("https://push.example/active")).toBe(true);
  });
});
