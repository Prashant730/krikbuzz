import type { BallMessage } from "@krikbuzz/shared";
import * as webPush from "web-push";
import type { PushSubscription } from "web-push";

export interface PushSender {
  sendNotification(sub: PushSubscription, payload: string): Promise<unknown>;
}

export interface PushSubscriptionRepo {
  list(): Promise<PushSubscription[]>;
  upsert(sub: PushSubscription): Promise<void>;
  delete(endpoint: string): Promise<void>;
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
  private readonly repo?: PushSubscriptionRepo;

  constructor(options: {
    vapidPublicKey?: string;
    vapidPrivateKey?: string;
    vapidSubject?: string;
    sender?: PushSender;
    repo?: PushSubscriptionRepo;
  } = {}) {
    if (options.vapidPublicKey && options.vapidPrivateKey) {
      webPush.setVapidDetails(
        options.vapidSubject ?? "mailto:admin@krikbuzz.local",
        options.vapidPublicKey,
        options.vapidPrivateKey
      );
    }
    this.sender = options.sender ?? webPush;
    this.repo = options.repo;
  }

  async hydrate(): Promise<void> {
    if (!this.repo) return;
    const saved = await this.repo.list();
    this.subscriptions.clear();
    for (const sub of saved) {
      this.subscriptions.set(sub.endpoint, sub);
    }
  }

  async subscribe(sub: PushSubscription): Promise<void> {
    if (this.repo) {
      await this.repo.upsert(sub);
    }
    this.subscriptions.set(sub.endpoint, sub);
  }

  async unsubscribe(endpoint: string): Promise<void> {
    if (this.repo) {
      await this.repo.delete(endpoint);
    }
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
    const entries = Array.from(this.subscriptions.entries());
    const BATCH_CONCURRENCY = 16;

    for (let i = 0; i < entries.length; i += BATCH_CONCURRENCY) {
      const batch = entries.slice(i, i + BATCH_CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map(async ([endpoint, sub]) => {
          try {
            await this.sender.sendNotification(sub, payload);
            return "sent" as const;
          } catch (err) {
            if (isExpiredPushError(err)) {
              this.subscriptions.delete(endpoint);
              if (this.repo) {
                await this.repo.delete(endpoint);
              }
              return "removed" as const;
            }
            return "failed" as const;
          }
        })
      );
      for (const r of results) {
        if (r.status === "fulfilled") {
          if (r.value === "sent") sent += 1;
          else if (r.value === "removed") removed += 1;
        }
      }
    }

    return { sent, removed };
  }
}
