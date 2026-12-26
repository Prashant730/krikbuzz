import { EventEmitter } from "node:events";
import type { BallMessage, WsMessage } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import {
  InMemoryRealtimeBus,
  REDIS_EVENTS_CHANNEL,
  RedisRealtimeBus,
  shouldRunSimulator,
  type PubSubClientLike
} from "./bus.js";

function makeBall(seq: number): BallMessage {
  return {
    type: "ball",
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: ((seq - 1) % 6) + 1,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Harsh Gowda",
    runsBat: 1,
    extraType: null,
    extraRuns: 0,
    wicket: null
  };
}

class FakeRedisBroker {
  online = true;
  private readonly subs = new Map<string, Set<FakeRedisClient>>();

  attach(client: FakeRedisClient, channel: string) {
    let set = this.subs.get(channel);
    if (!set) {
      set = new Set();
      this.subs.set(channel, set);
    }
    set.add(client);
  }

  publish(channel: string, payload: string) {
    if (!this.online) return;
    for (const client of this.subs.get(channel) ?? []) {
      client.emit("message", channel, payload);
    }
  }

  restart() {
    this.online = true;
    for (const set of this.subs.values()) {
      for (const client of set) {
        client.emit("ready");
      }
    }
  }
}

class FakeRedisClient extends EventEmitter implements PubSubClientLike {
  constructor(private readonly broker: FakeRedisBroker) {
    super();
  }
  publish(channel: string, payload: string): Promise<number> {
    this.broker.publish(channel, payload);
    return Promise.resolve(1);
  }
  subscribe(channel: string): Promise<unknown> {
    this.broker.attach(this, channel);
    return Promise.resolve("OK");
  }
  quit(): Promise<unknown> {
    return Promise.resolve("OK");
  }
}

describe("RealtimeBus (single-instance & Redis scaling)", () => {
  it("runs single-instance cleanly and respects SIMULATOR_ENABLED", async () => {
    expect(shouldRunSimulator({})).toBe(true);
    expect(shouldRunSimulator({ SIMULATOR_ENABLED: "false" })).toBe(false);

    const bus = new InMemoryRealtimeBus();
    const got: number[] = [];
    bus.subscribe((_m, msg) => {
      if (msg.type === "ball") got.push(msg.seq);
    });
    await bus.publish("m1", makeBall(1));
    expect(got).toEqual([1]);
  });

  it("delivers balls, chat, and leaderboard across two instances via Redis pub/sub", async () => {
    const broker = new FakeRedisBroker();
    const busA = new RedisRealtimeBus({
      pub: new FakeRedisClient(broker),
      sub: new FakeRedisClient(broker)
    });
    const busB = new RedisRealtimeBus({
      pub: new FakeRedisClient(broker),
      sub: new FakeRedisClient(broker)
    });
    await busA.connect();
    await busB.connect();

    const seenA: WsMessage[] = [];
    const seenB: WsMessage[] = [];
    busA.subscribe((_m, msg) => seenA.push(msg));
    busB.subscribe((_m, msg) => seenB.push(msg));

    await busA.publish("m1", makeBall(1));
    await busA.publish("m1", {
      type: "chat",
      id: "c1",
      matchId: "m1",
      userId: "u1",
      name: "Riya",
      text: "Hello!",
      createdAt: "2026-12-26T12:00:00.000Z"
    });
    await busA.publish("m1", {
      type: "leaderboard",
      matchId: "m1",
      entries: []
    });

    expect(seenA.map((m) => m.type)).toEqual(["ball", "chat", "leaderboard"]);
    expect(seenB.map((m) => m.type)).toEqual(["ball", "chat", "leaderboard"]);
    expect(REDIS_EVENTS_CHANNEL).toBe("krikbuzz:events");
  });

  it("refills missed balls from DB after Redis restart with zero gaps or duplicates", async () => {
    const broker = new FakeRedisBroker();
    const dbBalls: BallMessage[] = [makeBall(1), makeBall(2)];

    const bus = new RedisRealtimeBus({
      pub: new FakeRedisClient(broker),
      sub: new FakeRedisClient(broker),
      getBallsSince: (_id, since) =>
        Promise.resolve(dbBalls.filter((b) => b.seq > since))
    });
    await bus.connect();

    const received: number[] = [];
    bus.subscribe((_m, msg) => {
      if (msg.type === "ball") received.push(msg.seq);
    });

    await bus.publish("m1", makeBall(1));
    await bus.publish("m1", makeBall(2));

    // Redis drops while ball 3 is saved to DB
    broker.online = false;
    dbBalls.push(makeBall(3));
    await bus.publish("m1", makeBall(3));

    // Redis restarts -> ready fires -> refills ball 3 from DB automatically
    broker.restart();
    await new Promise((r) => setTimeout(r, 30));

    // Ball 4 arrives live after restart (and duplicate ball 3 is ignored)
    dbBalls.push(makeBall(4));
    await bus.publish("m1", makeBall(3));
    await bus.publish("m1", makeBall(4));

    await new Promise((r) => setTimeout(r, 30));
    expect(received).toEqual([1, 2, 3, 4]);
  });
});
