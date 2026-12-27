import type { BallMessage } from "@krikbuzz/shared";
import * as webPush from "web-push";
import type { PushSubscription } from "web-push";

export interface PushSender {
  sendNotification(sub: PushSubscription, payload: string): Promise<unknown>;
}

function isExpiredPushError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (
    "statusCode" in err && (err.statusCode === 404 || err.statusCode === 410)
  );
}

export class WicketPushService {
  private readonly subscriptions = new Map<string, PushSubscription>();
  private readonly sender: PushSender;

  constructor(options: {
    vapidPublicKey?: string;
    vapidPrivateKey?: string;
    vapidSubject?: string;
    sender?: PushSender;
  } = {}) {
    if (options.vapidPublicKey && options.vapidPrivateKey) {
      webPush.setVapidDetails(
        options.vapidSubject ?? "mailto:admin@krikbuzz.local",
        options.vapidPublicKey,
        options.vapidPrivateKey
      );
    }
    this.sender = options.sender ?? webPush;
  }

  subscribe(sub: PushSubscription): void {
    this.subscriptions.set(sub.endpoint, sub);
  }

  unsubscribe(endpoint: string): void {
    this.subscriptions.delete(endpoint);
  }

  getSubscriptionCount(): number {
    return this.subscriptions.size;
  }

  hasSubscription(endpoint: string): boolean {
    return this.subscriptions.has(endpoint);
  }

  async notifyIfWicket(
    ball: BallMessage
  ): Promise<{ sent: number; removed: number }> {
    if (!ball.wicket) return { sent: 0, removed: 0 };

    const payload = JSON.stringify({
      title: "WICKET!",
      body: `${ball.wicket.playerOut} (${ball.wicket.kind.replace("_", " ")}) off ${ball.bowler} at ${ball.over - 1}.${ball.ball}`
    });

    let sent = 0;
    let removed = 0;

    for (const [endpoint, sub] of Array.from(this.subscriptions.entries())) {
      try {
        await this.sender.sendNotification(sub, payload);
        sent += 1;
      } catch (err) {
        if (isExpiredPushError(err)) {
          this.subscriptions.delete(endpoint);
          removed += 1;
        }
      }
    }

    return { sent, removed };
  }
}
