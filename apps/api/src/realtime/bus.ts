import type { BallMessage, WsMessage } from "@krikbuzz/shared";
import { Redis } from "ioredis";
import {
  RateLimiterMemory,
  RateLimiterRedis,
  type RateLimiterAbstract
} from "rate-limiter-flexible";
import { logger } from "../lib/logger.js";

export const REDIS_EVENTS_CHANNEL = "krikbuzz:events";

export interface RealtimeEnvelope {
  matchId: string;
  message: WsMessage;
}

export type RealtimeHandler = (matchId: string, message: WsMessage) => void;

export interface RealtimeBus {
  publish(matchId: string, message: WsMessage): Promise<void>;
  subscribe(handler: RealtimeHandler): () => void;
  close(): Promise<void>;
}

export function shouldRunSimulator(
  env: Record<string, string | undefined>
): boolean {
  return (env.SIMULATOR_ENABLED ?? "true").toLowerCase() !== "false";
}

export class InMemoryRealtimeBus implements RealtimeBus {
  private readonly handlers = new Set<RealtimeHandler>();

  publish(matchId: string, message: WsMessage): Promise<void> {
    for (const handler of this.handlers) {
      handler(matchId, message);
    }
    return Promise.resolve();
  }

  subscribe(handler: RealtimeHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  close(): Promise<void> {
    this.handlers.clear();
    return Promise.resolve();
  }
}

export interface PubSubClientLike {
  publish(channel: string, payload: string): Promise<number | void>;
  subscribe(channel: string): Promise<unknown>;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  quit(): Promise<unknown>;
}

export class RedisRealtimeBus implements RealtimeBus {
  private readonly pub: PubSubClientLike;
  private readonly sub: PubSubClientLike;
  private readonly handlers = new Set<RealtimeHandler>();
  private readonly lastBallSeq = new Map<string, number>();
  private readonly getBallsSince?: (
    matchId: string,
    since: number
  ) => Promise<BallMessage[]>;
  private readonly channel: string;
  private refillInFlight = false;

  constructor(options: {
    pub: PubSubClientLike;
    sub: PubSubClientLike;
    getBallsSince?: (matchId: string, since: number) => Promise<BallMessage[]>;
    channel?: string;
  }) {
    this.pub = options.pub;
    this.sub = options.sub;
    this.getBallsSince = options.getBallsSince;
    this.channel = options.channel ?? REDIS_EVENTS_CHANNEL;

    this.sub.on("message", (...args: unknown[]) => {
      const ch = args[0];
      const raw = args[1];
      if (ch !== this.channel || typeof raw !== "string") return;
      let envelope: RealtimeEnvelope;
      try {
        envelope = JSON.parse(raw) as RealtimeEnvelope;
      } catch {
        return;
      }
      void this.handleIncoming(envelope.matchId, envelope.message);
    });

    this.sub.on("ready", () => {
      void this.refillAllTrackedMatches();
    });
  }

  async connect(): Promise<void> {
    await this.sub.subscribe(this.channel);
  }

  trackBallSeq(matchId: string, seq: number): void {
    const prev = this.lastBallSeq.get(matchId) ?? 0;
    if (seq > prev) this.lastBallSeq.set(matchId, seq);
  }

  private emit(matchId: string, message: WsMessage): void {
    for (const handler of this.handlers) {
      handler(matchId, message);
    }
  }

  private async handleIncoming(
    matchId: string,
    message: WsMessage
  ): Promise<void> {
    if (message.type !== "ball") {
      this.emit(matchId, message);
      return;
    }

    const prev = this.lastBallSeq.get(matchId) ?? 0;
    // Drop duplicates from overlapping refill/pubsub
    if (prev > 0 && message.seq <= prev) {
      return;
    }

    // Gap detected (e.g., missed balls during Redis restart) -> refill from DB!
    if (prev > 0 && message.seq > prev + 1 && this.getBallsSince) {
      await this.refillMatch(matchId, prev);
      const afterRefill = this.lastBallSeq.get(matchId) ?? prev;
      if (message.seq <= afterRefill) return;
    }

    this.lastBallSeq.set(matchId, message.seq);
    this.emit(matchId, message);
  }

  async refillMatch(matchId: string, sinceSeq: number): Promise<void> {
    if (!this.getBallsSince) return;
    try {
      const missed = await this.getBallsSince(matchId, sinceSeq);
      missed.sort((a, b) => a.seq - b.seq);
      for (const ball of missed) {
        const current = this.lastBallSeq.get(matchId) ?? 0;
        if (ball.seq <= current) continue;
        this.lastBallSeq.set(matchId, ball.seq);
        this.emit(matchId, ball);
      }
    } catch (err) {
      logger.error({ err, matchId, sinceSeq }, "Failed to refill missed balls from DB");
    }
  }

  private async refillAllTrackedMatches(): Promise<void> {
    if (!this.getBallsSince || this.refillInFlight) return;
    this.refillInFlight = true;
    try {
      for (const [matchId, seq] of this.lastBallSeq.entries()) {
        await this.refillMatch(matchId, seq);
      }
    } finally {
      this.refillInFlight = false;
    }
  }

  async publish(matchId: string, message: WsMessage): Promise<void> {
    const payload = JSON.stringify({ matchId, message } satisfies RealtimeEnvelope);
    await this.pub.publish(this.channel, payload);
  }

  subscribe(handler: RealtimeHandler): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.handlers.clear();
    await Promise.allSettled([this.pub.quit(), this.sub.quit()]);
  }
}

export async function createRealtimeBus(options: {
  redisUrl?: string;
  getBallsSince?: (matchId: string, since: number) => Promise<BallMessage[]>;
}): Promise<{ bus: RealtimeBus; redisClient: Redis | null }> {
  const url = options.redisUrl?.trim();
  if (!url) {
    logger.info("REDIS_URL not set; running single-instance in-memory bus");
    return { bus: new InMemoryRealtimeBus(), redisClient: null };
  }

  const retryStrategy = (times: number) => Math.min(times * 200, 3000);
  const pub = new Redis(url, { retryStrategy });
  const sub = new Redis(url, { retryStrategy });
  const limiterClient = new Redis(url, { retryStrategy });

  const bus = new RedisRealtimeBus({
    pub,
    sub,
    getBallsSince: options.getBallsSince
  });
  await bus.connect();
  return { bus, redisClient: limiterClient };
}

export function createSharedRateLimiter(options: {
  redisClient: Redis | null;
  keyPrefix: string;
  points: number;
  duration: number;
}): RateLimiterAbstract {
  const fallback = new RateLimiterMemory({
    keyPrefix: `${options.keyPrefix}:mem`,
    points: options.points,
    duration: options.duration
  });
  if (!options.redisClient) {
    return fallback;
  }
  return new RateLimiterRedis({
    storeClient: options.redisClient,
    keyPrefix: options.keyPrefix,
    points: options.points,
    duration: options.duration,
    insuranceLimiter: fallback
  });
}
