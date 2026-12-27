import type { BallMessage } from "@krikbuzz/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { signToken } from "../lib/jwt.js";
import { createSimulateRouter } from "../routes/simulate.js";
import {
  MatchSimulator,
  type MatchRecordSnapshot,
  type SimulatorStore
} from "./service.js";

function makeMemoryStore(
  overrides: Partial<MatchRecordSnapshot> = {}
): {
  store: SimulatorStore;
  match: MatchRecordSnapshot;
  balls: BallMessage[];
  failNext: { count: number };
} {
  const match: MatchRecordSnapshot = {
    id: "demo",
    seed: "seed-xyz",
    cycle: 1,
    cycleStartSeq: 0,
    lastSeq: 0,
    oversPerInnings: 2,
    status: "live",
    ...overrides
  };
  const balls: BallMessage[] = [];
  const failNext = { count: 0 };

  const store: SimulatorStore = {
    loadMatch() {
      return Promise.resolve({ ...match });
    },
    loadBallsForCycle(_matchId, cycle) {
      return Promise.resolve(balls.filter((b) => b.cycle === cycle));
    },
    saveBallAndMatchState(_matchId, ball, meta) {
      if (failNext.count > 0) {
        failNext.count -= 1;
        return Promise.reject(new Error("DB temporarily down"));
      }
      if (balls.some((b) => b.seq === ball.seq)) {
        return Promise.reject(new Error(`Duplicate seq ${ball.seq}`));
      }
      balls.push(ball);
      match.cycle = meta.cycle;
      match.cycleStartSeq = meta.cycleStartSeq;
      match.lastSeq = meta.lastSeq;
      match.status = meta.status;
      return Promise.resolve();
    }
  };

  return { store, match, balls, failNext };
}

describe("MatchSimulator", () => {
  it("produces identical match for the same seed", async () => {
    const a = makeMemoryStore({ oversPerInnings: 2 });
    const b = makeMemoryStore({ oversPerInnings: 2 });
    const simA = new MatchSimulator({ matchId: "demo", store: a.store });
    const simB = new MatchSimulator({ matchId: "demo", store: b.store });
    await simA.init();
    await simB.init();

    for (let i = 0; i < 15; i += 1) {
      await simA.tick();
      await simB.tick();
    }

    expect(a.balls).toEqual(b.balls);
    expect(simA.getState()!.runs).toBe(simB.getState()!.runs);
  });

  it("restores mid-innings from DB and continues deterministically", async () => {
    const ref = makeMemoryStore({ oversPerInnings: 2 });
    const simRef = new MatchSimulator({ matchId: "demo", store: ref.store });
    await simRef.init();
    for (let i = 0; i < 12; i += 1) {
      await simRef.tick();
    }

    // Restart from same DB after 6 balls
    const resumed = makeMemoryStore({ oversPerInnings: 2 });
    resumed.balls.push(...ref.balls.slice(0, 6));
    resumed.match.lastSeq = ref.balls[5]!.seq;
    const simResumed = new MatchSimulator({
      matchId: "demo",
      store: resumed.store
    });
    await simResumed.init();
    for (let i = 0; i < 6; i += 1) {
      await simResumed.tick();
    }

    expect(resumed.balls).toEqual(ref.balls);
  });

  it("runs concurrent timer + simulate calls through concurrency-1 queue with zero duplicates", async () => {
    const mem = makeMemoryStore({ oversPerInnings: 2 });
    const sim = new MatchSimulator({ matchId: "demo", store: mem.store });
    await sim.init();

    await Promise.all([
      sim.tick(),
      sim.tick("four"),
      sim.tick(),
      sim.tick("six"),
      sim.tick()
    ]);

    const seqs = mem.balls.map((b) => b.seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5]);
    expect(mem.balls[1]!.runsBat).toBe(4);
    expect(mem.balls[3]!.runsBat).toBe(6);
  });

  it("pauses without advancing state on DB failure and retries cleanly", async () => {
    const mem = makeMemoryStore({ oversPerInnings: 2 });
    const sim = new MatchSimulator({
      matchId: "demo",
      store: mem.store,
      retryPauseMs: 50
    });
    await sim.init();

    await sim.tick("single");
    mem.failNext.count = 1;
    await expect(sim.tick("four")).rejects.toThrow("DB temporarily down");
    expect(mem.balls).toHaveLength(1);
    expect(sim.getState()!.lastSeq).toBe(1);

    // Retry succeeds with exact next seq 2
    const retried = await sim.tick("four");
    expect(retried!.seq).toBe(2);
    expect(mem.balls).toHaveLength(2);
  });

  it("completes two full cycles with non-resetting seq and advancing cycleStartSeq", async () => {
    const mem = makeMemoryStore({ oversPerInnings: 1 });
    const sim = new MatchSimulator({ matchId: "demo", store: mem.store });
    await sim.init();

    // Run until cycle 1 completes
    let guard = 0;
    while (sim.getState()!.status !== "completed" && guard < 100) {
      await sim.tick();
      guard += 1;
    }
    const cycle1EndSeq = sim.getState()!.lastSeq;
    expect(sim.getState()!.cycle).toBe(1);
    expect(cycle1EndSeq).toBeGreaterThan(0);

    // Next tick starts cycle 2
    const firstOfCycle2 = await sim.tick();
    expect(firstOfCycle2!.cycle).toBe(2);
    expect(firstOfCycle2!.seq).toBe(cycle1EndSeq + 1);
    expect(sim.getCycleStartSeq()).toBe(cycle1EndSeq);

    // Finish cycle 2
    guard = 0;
    while (sim.getState()!.status !== "completed" && guard < 100) {
      await sim.tick();
      guard += 1;
    }
    expect(sim.getState()!.cycle).toBe(2);
    const cycle1Balls = mem.balls.filter((b) => b.cycle === 1);
    const cycle2Balls = mem.balls.filter((b) => b.cycle === 2);
    expect(cycle2Balls.map((b) => b.runsBat)).toEqual(
      cycle1Balls.map((b) => b.runsBat)
    );
  });

  it("rejects invalid forced outcome via simulate HTTP endpoint", async () => {
    const secret = "admin-test-secret-key-123456";
    const mem = makeMemoryStore({ oversPerInnings: 2 });
    const sim = new MatchSimulator({ matchId: "demo", store: mem.store });
    await sim.init();

    const router = express.Router();
    router.use(
      createSimulateRouter({
        getSecret: () => secret,
        getSimulator: (id) => (id === "demo" ? sim : undefined)
      })
    );
    const app = createApp({ apiRouter: router });
    const adminToken = signToken(
      { id: "a1", email: "a@b.com", name: "Admin", role: "ADMIN" },
      secret
    );

    const bad = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ outcome: "triple_six" });
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .post("/api/matches/demo/simulate")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ outcome: "four" });
    expect(ok.status).toBe(201);
    expect((ok.body as { ball: BallMessage }).ball.runsBat).toBe(4);
  });

  it("syncs replica in-memory state via applyExternalBall without DB ticks", async () => {
    const leaderMem = makeMemoryStore({ oversPerInnings: 1 });
    const leader = new MatchSimulator({ matchId: "demo", store: leaderMem.store });
    await leader.init();

    const replica = new MatchSimulator({ matchId: "demo", store: leaderMem.store });
    await replica.init();

    const b1 = await leader.tick("four");
    const b2 = await leader.tick("six");
    expect(b1).not.toBeNull();
    expect(b2).not.toBeNull();

    replica.applyExternalBall(b1!);
    replica.applyExternalBall(b1!); // duplicate ignored
    replica.applyExternalBall(b2!);

    expect(replica.getState()?.runs).toBe(10);
    expect(replica.getState()?.lastSeq).toBe(b2!.seq);
  });

  it("resyncs from DB and advances when saveBallAndMatchState hits P2002 (overlapping deploy race)", async () => {
    const mem = makeMemoryStore({ oversPerInnings: 2 });
    const oldInstance = new MatchSimulator({ matchId: "demo", store: mem.store });
    await oldInstance.init();
    await oldInstance.tick("single"); // seq=1

    // New instance boots when DB is still at seq=1
    const newInstance = new MatchSimulator({ matchId: "demo", store: mem.store });
    await newInstance.init();

    // Old instance writes seq=2 right before shutting down
    await oldInstance.tick("four");
    expect(mem.balls.map((b) => b.seq)).toEqual([1, 2]);

    // Wrap saveBallAndMatchState to emit Prisma P2002 on duplicate seq
    const originalSave = mem.store.saveBallAndMatchState.bind(mem.store);
    mem.store.saveBallAndMatchState = (matchId, ball, meta) => {
      if (mem.balls.some((b) => b.seq === ball.seq)) {
        const err = Object.assign(new Error("Unique constraint failed"), {
          code: "P2002"
        });
        return Promise.reject(err);
      }
      return originalSave(matchId, ball, meta);
    };

    const next = await newInstance.tick("six");
    expect(next!.seq).toBe(3);
    expect(next!.runsBat).toBe(6);
    expect(mem.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(newInstance.getState()?.lastSeq).toBe(3);
  });
});
