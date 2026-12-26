import type { BallMessage } from "@krikbuzz/shared";
import { describe, expect, it, vi } from "vitest";
import { WicketPushService } from "./service.js";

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
  it("skips non-wicket balls, sends wicket alerts, and removes expired (410/404) subscriptions", async () => {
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

    const service = new WicketPushService({ sender: { sendNotification } });
    const makeSub = (endpoint: string) => ({
      endpoint,
      keys: { p256dh: "k1", auth: "a1" }
    });
    service.subscribe(makeSub("https://push.example/active"));
    service.subscribe(makeSub("https://push.example/expired"));
    service.subscribe(makeSub("https://push.example/missing"));

    expect(await service.notifyIfWicket(makeBall(false))).toEqual({
      sent: 0,
      removed: 0
    });
    expect(sendNotification).not.toHaveBeenCalled();

    const res = await service.notifyIfWicket(makeBall(true));
    expect(res).toEqual({ sent: 1, removed: 2 });
    expect(service.getSubscriptionCount()).toBe(1);
    expect(service.hasSubscription("https://push.example/active")).toBe(true);
    expect(service.hasSubscription("https://push.example/expired")).toBe(false);
    expect(service.hasSubscription("https://push.example/missing")).toBe(false);
  });
});
