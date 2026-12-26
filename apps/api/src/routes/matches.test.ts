import type { BallMessage, MatchSummary } from "@krikbuzz/shared";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createMatchesRouter, type MatchesRepo } from "./matches.js";

const SAMPLE_MATCH: MatchSummary = {
  id: "demo-match",
  name: "Mumbai Meteors vs Bengaluru Bolts",
  teamA: "Mumbai Meteors",
  teamB: "Bengaluru Bolts",
  status: "live",
  cycle: 1,
  cycleStartSeq: 0,
  lastSeq: 5,
  oversPerInnings: 20,
  updatedAt: "2026-12-26T12:00:00.000Z",
  score: {
    innings: 1,
    battingTeam: "Mumbai Meteors",
    bowlingTeam: "Bengaluru Bolts",
    runs: 10,
    wickets: 0,
    overs: "0.5",
    legalBalls: 5,
    runRate: 12,
    target: null,
    requiredRunRate: null,
    status: "live",
    result: null
  }
};

function makeBall(seq: number): BallMessage {
  return {
    type: "ball",
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: seq,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Harsh Gowda",
    runsBat: 2,
    extraType: null,
    extraRuns: 0,
    wicket: null
  };
}

function buildApp() {
  // Deliberately unsorted to verify endpoint enforces ascending order
  const stored = [makeBall(4), makeBall(1), makeBall(5), makeBall(2), makeBall(3)];
  const repo: MatchesRepo = {
    listMatches: () => Promise.resolve([SAMPLE_MATCH]),
    matchExists: (id) => Promise.resolve(id === SAMPLE_MATCH.id),
    getBallsSince: (_id, since) =>
      Promise.resolve(stored.filter((b) => b.seq > since))
  };
  const router = express.Router();
  router.use(createMatchesRouter({ repo }));
  return createApp({ apiRouter: router });
}

describe("matches endpoints", () => {
  it("lists matches including score, cycleStartSeq, and lastSeq", async () => {
    const app = buildApp();
    const res = await request(app).get("/api/matches");
    expect(res.status).toBe(200);
    const body = res.body as { matches: MatchSummary[] };
    expect(body.matches[0]).toMatchObject({
      id: "demo-match",
      cycleStartSeq: 0,
      lastSeq: 5,
      score: { runs: 10, wickets: 0, overs: "0.5" }
    });
  });

  it("handles since=0, missing since, mid, latest, beyond latest in ascending order", async () => {
    const app = buildApp();

    const s0 = await request(app).get("/api/matches/demo-match/balls?since=0");
    expect(s0.status).toBe(200);
    expect((s0.body as { balls: BallMessage[] }).balls.map((b) => b.seq)).toEqual([
      1, 2, 3, 4, 5
    ]);

    const missing = await request(app).get("/api/matches/demo-match/balls");
    expect(missing.status).toBe(200);
    expect(
      (missing.body as { balls: BallMessage[] }).balls.map((b) => b.seq)
    ).toEqual([1, 2, 3, 4, 5]);

    const mid = await request(app).get("/api/matches/demo-match/balls?since=2");
    expect((mid.body as { balls: BallMessage[] }).balls.map((b) => b.seq)).toEqual([
      3, 4, 5
    ]);

    const latest = await request(app).get("/api/matches/demo-match/balls?since=5");
    expect(latest.body).toEqual({ balls: [] });

    const beyond = await request(app).get("/api/matches/demo-match/balls?since=99");
    expect(beyond.body).toEqual({ balls: [] });
  });

  it.each(["-1", "abc", "1.5", "%20"])(
    "returns 400 for invalid since=%s",
    async (bad) => {
      const app = buildApp();
      const res = await request(app).get(
        `/api/matches/demo-match/balls?since=${bad}`
      );
      expect(res.status).toBe(400);
    }
  );

  it("returns 404 for unknown match", async () => {
    const app = buildApp();
    const res = await request(app).get("/api/matches/unknown-id/balls?since=0");
    expect(res.status).toBe(404);
  });
});
