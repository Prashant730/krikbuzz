import {
  createInitialMatchState,
  TEAM_A,
  TEAM_B,
  type BallMessage,
  type LeaderboardEntry,
  type Prediction,
  type PredictionBucket
} from "@krikbuzz/shared";
import express from "express";
import PQueue from "p-queue";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { signToken } from "../lib/jwt.js";
import {
  createPredictionsRouter,
  recoverUnscoredOvers
} from "../routes/predictions.js";
import {
  buildLeaderboard,
  scorePrediction,
  type PredictionsRepo
} from "./scoring.js";

const SECRET = "prediction-test-secret-123456";

function makeMemoryPredictionsRepo(users: Record<string, string>) {
  const preds: Array<Prediction & { userId: string }> = [];
  const balls: BallMessage[] = [];
  let idCounter = 1;

  const repo: PredictionsRepo = {
    hasBallInOver(_matchId, cycle, innings, over) {
      return Promise.resolve(
        balls.some(
          (b) => b.cycle === cycle && b.innings === innings && b.over === over
        )
      );
    },
    createPrediction(input) {
      const dup = preds.find(
        (p) =>
          p.userId === input.userId &&
          p.matchId === input.matchId &&
          p.cycle === input.cycle &&
          p.innings === input.innings &&
          p.over === input.over
      );
      if (dup) {
        return Promise.reject(Object.assign(new Error("dup"), { code: "P2002" }));
      }
      const created: Prediction & { userId: string } = {
        id: `p${idCounter++}`,
        userId: input.userId,
        matchId: input.matchId,
        cycle: input.cycle,
        innings: input.innings,
        over: input.over,
        bucket: input.bucket,
        actualRuns: null,
        points: null,
        status: "pending",
        createdAt: new Date().toISOString()
      };
      preds.push(created);
      return Promise.resolve(created);
    },
    listUserPredictions(matchId, userId) {
      return Promise.resolve(
        preds.filter((p) => p.matchId === matchId && p.userId === userId)
      );
    },
    scoreOverTransaction({ matchId, cycle, innings, over, actualRuns, isVoid }) {
      let updated = 0;
      for (const p of preds) {
        if (
          p.matchId === matchId &&
          p.cycle === cycle &&
          p.innings === innings &&
          p.over === over &&
          p.status === "pending"
        ) {
          p.status = isVoid ? "void" : "scored";
          p.actualRuns = isVoid ? null : (actualRuns ?? 0);
          p.points = isVoid
            ? 0
            : scorePrediction(p.bucket, actualRuns ?? 0);
          updated += 1;
        }
      }
      return Promise.resolve(updated);
    },
    getPendingOverKeys(matchId) {
      const seen = new Set<string>();
      const out: Array<{ cycle: number; innings: number; over: number }> = [];
      for (const p of preds) {
        if (p.matchId === matchId && p.status === "pending") {
          const k = `${p.cycle}:${p.innings}:${p.over}`;
          if (!seen.has(k)) {
            seen.add(k);
            out.push({ cycle: p.cycle, innings: p.innings, over: p.over });
          }
        }
      }
      return Promise.resolve(out);
    },
    getOverBalls(_matchId, cycle, innings, over) {
      return Promise.resolve(
        balls.filter(
          (b) => b.cycle === cycle && b.innings === innings && b.over === over
        )
      );
    },
    didInningsEnd(_matchId, cycle, innings) {
      const innBalls = balls.filter(
        (b) => b.cycle === cycle && b.innings === innings
      );
      return Promise.resolve(innBalls.some((b) => b.wicket !== null));
    },
    getLeaderboard(matchId) {
      return Promise.resolve(
        buildLeaderboard(
          preds
            .filter((p) => p.matchId === matchId)
            .map((p) => ({
              userId: p.userId,
              name: users[p.userId] ?? "Fan",
              points: p.points,
              status: p.status
            }))
        )
      );
    }
  };

  return { repo, preds, balls };
}

describe("prediction scoring boundaries", () => {
  it.each<[PredictionBucket, number, number]>([
    ["0-5", 5, 10],
    ["0-5", 6, 3],
    ["0-5", 10, 3],
    ["0-5", 11, 0],
    ["6-10", 5, 3],
    ["6-10", 6, 10],
    ["6-10", 10, 10],
    ["6-10", 11, 3],
    ["11+", 5, 0],
    ["11+", 6, 3],
    ["11+", 10, 3],
    ["11+", 11, 10]
  ])("scores pick=%s against actual=%d as %d pts", (pick, actual, expected) => {
    expect(scorePrediction(pick, actual)).toBe(expected);
  });
});

describe("predictions routes, lock queue, void over, and idempotent scoring", () => {
  it("rejects late predictions with 409 and deduplicates two concurrent tabs to one row", async () => {
    const state = createInitialMatchState({ teamA: TEAM_A, teamB: TEAM_B });
    const { repo, preds, balls } = makeMemoryPredictionsRepo({ u1: "Riya" });
    const queue = new PQueue({ concurrency: 1 });
    const router = express.Router();
    router.use(
      createPredictionsRouter({
        getSecret: () => SECRET,
        repo,
        getMatchContext: (id) =>
          id === "demo-match"
            ? {
                getState: () => state,
                runInBallQueue: (fn) => queue.add(fn),
                oversPerInnings: 20
              }
            : undefined
      })
    );
    const app = createApp({ apiRouter: router });
    const token = signToken(
      { id: "u1", email: "riya@krik.io", name: "Riya", role: "FAN" },
      SECRET
    );

    // Current over (over 1) is late -> 409
    const late = await request(app)
      .post("/api/matches/demo-match/predictions")
      .set("Authorization", `Bearer ${token}`)
      .send({ innings: 1, over: 1, bucket: "6-10" });
    expect(late.status).toBe(409);

    // Two tabs race on next over (over 2) -> exactly one row created!
    const [tab1, tab2] = await Promise.all([
      request(app)
        .post("/api/matches/demo-match/predictions")
        .set("Authorization", `Bearer ${token}`)
        .send({ innings: 1, over: 2, bucket: "6-10" }),
      request(app)
        .post("/api/matches/demo-match/predictions")
        .set("Authorization", `Bearer ${token}`)
        .send({ innings: 1, over: 2, bucket: "0-5" })
    ]);
    expect([tab1.status, tab2.status].sort()).toEqual([201, 409]);
    expect(preds).toHaveLength(1);

    // Even if over 3 were targeted after a ball existed in over 3, it locks with 409
    balls.push({
      type: "ball",
      seq: 13,
      cycle: 1,
      innings: 1,
      over: 2,
      ball: 1,
      isLegal: true,
      striker: TEAM_A.players[0]!,
      nonStriker: TEAM_A.players[1]!,
      bowler: TEAM_B.bowlers[0]!,
      runsBat: 1,
      extraType: null,
      extraRuns: 0,
      wicket: null
    });
    const afterStart = await request(app)
      .post("/api/matches/demo-match/predictions")
      .set("Authorization", `Bearer ${token}`)
      .send({ innings: 1, over: 2, bucket: "11+" });
    expect(afterStart.status).toBe(409);
  });

  it("scores once only, voids shortened over, recovers unscored overs, and broadcasts leaderboard", async () => {
    const { repo, preds, balls } = makeMemoryPredictionsRepo({
      u1: "Riya",
      u2: "Arjun"
    });
    await repo.createPrediction({
      userId: "u1",
      matchId: "demo-match",
      cycle: 1,
      innings: 1,
      over: 2,
      bucket: "6-10"
    });
    await repo.createPrediction({
      userId: "u2",
      matchId: "demo-match",
      cycle: 1,
      innings: 1,
      over: 3,
      bucket: "0-5"
    });

    // Over 2 has 6 legal balls totaling 8 runs (includes wide extra!)
    for (let i = 1; i <= 6; i += 1) {
      balls.push({
        type: "ball",
        seq: i,
        cycle: 1,
        innings: 1,
        over: 2,
        ball: i,
        isLegal: true,
        striker: TEAM_A.players[0]!,
        nonStriker: TEAM_A.players[1]!,
        bowler: TEAM_B.bowlers[0]!,
        runsBat: 1,
        extraType: null,
        extraRuns: 0,
        wicket: null
      });
    }
    balls.push({
      type: "ball",
      seq: 7,
      cycle: 1,
      innings: 1,
      over: 2,
      ball: 6,
      isLegal: false,
      striker: TEAM_A.players[0]!,
      nonStriker: TEAM_A.players[1]!,
      bowler: TEAM_B.bowlers[0]!,
      runsBat: 0,
      extraType: "wide",
      extraRuns: 2,
      wicket: null
    });
    // Over 3 cut short by wicket (only 1 legal ball)
    balls.push({
      type: "ball",
      seq: 8,
      cycle: 1,
      innings: 1,
      over: 3,
      ball: 1,
      isLegal: true,
      striker: TEAM_A.players[0]!,
      nonStriker: TEAM_A.players[1]!,
      bowler: TEAM_B.bowlers[1]!,
      runsBat: 0,
      extraType: null,
      extraRuns: 0,
      wicket: { kind: "bowled", playerOut: TEAM_A.players[0]! }
    });

    let broadcast: LeaderboardEntry[] = [];
    const firstRun = await recoverUnscoredOvers({
      matchId: "demo-match",
      repo,
      oversPerInnings: 20,
      onLeaderboard: (entries) => {
        broadcast = entries;
      }
    });
    expect(firstRun).toBe(2);
    expect(preds[0]!.status).toBe("scored");
    expect(preds[0]!.actualRuns).toBe(8);
    expect(preds[0]!.points).toBe(10);
    expect(preds[1]!.status).toBe("void");
    expect(preds[1]!.points).toBe(0);
    expect(broadcast).toHaveLength(1);
    expect(broadcast[0]).toMatchObject({ userId: "u1", points: 10, rank: 1 });

    // Rescoring adds nothing!
    const secondRun = await recoverUnscoredOvers({
      matchId: "demo-match",
      repo,
      oversPerInnings: 20
    });
    expect(secondRun).toBe(0);
    const lb = await repo.getLeaderboard("demo-match");
    expect(lb[0]!.points).toBe(10);
  });
});
