import {
  AskResponseSchema,
  AuthResponseSchema,
  BallsResponseSchema,
  ChatHistoryResponseSchema,
  ChatMessageSchema,
  createInitialMatchState,
  DEMO_MATCH_ID,
  DEMO_MATCH_NAME,
  HealthResponseSchema,
  LeaderboardResponseSchema,
  MatchesResponseSchema,
  PredictionSchema,
  PredictionsMeResponseSchema,
  replayBalls,
  TEAM_A,
  TEAM_B,
  toScoreSummary,
  WsMessageSchema,
  type BallMessage,
  type ChatMessage,
  type Prediction,
  type SummaryWsMessage,
  type User,
  type WsMessage
} from "@krikbuzz/shared";
import bcrypt from "bcryptjs";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, type RawData } from "ws";
import { buildLeaderboard, scorePrediction } from "./predictions/scoring.js";
import type { AuthUserRecord } from "./routes/auth.js";
import { createFullServer, type FullServerHandle } from "./server.js";

const SECRET = "contract-test-secret-0123456789";

function parseWs(raw: RawData): WsMessage {
  const text = Buffer.isBuffer(raw)
    ? raw.toString("utf8")
    : Array.isArray(raw)
      ? Buffer.concat(raw).toString("utf8")
      : Buffer.from(raw).toString("utf8");
  return WsMessageSchema.parse(JSON.parse(text));
}

let active: FullServerHandle | null = null;
afterEach(async () => {
  await active?.shutdown();
  active = null;
});

async function bootContractServer() {
  const users = new Map<string, AuthUserRecord>();
  const adminHash = await bcrypt.hash("admin-pass-123", 10);
  users.set("admin@krik.io", {
    id: "admin-1",
    email: "admin@krik.io",
    name: "Admin",
    role: "ADMIN",
    passwordHash: adminHash
  });

  const match = {
    id: DEMO_MATCH_ID,
    name: DEMO_MATCH_NAME,
    teamA: TEAM_A.name,
    teamB: TEAM_B.name,
    seed: "contract-seed",
    cycle: 1,
    cycleStartSeq: 0,
    lastSeq: 0,
    oversPerInnings: 1,
    status: "live" as const
  };
  const balls: BallMessage[] = [];
  const preds: Array<Prediction & { userId: string }> = [];
  const chats: ChatMessage[] = [];
  const summaries = new Map<string, SummaryWsMessage>();
  let seqId = 1;

  const handle = await createFullServer({
    jwtSecret: SECRET,
    simulatorEnabled: false,
    authRepo: {
      findByEmail: (email) => Promise.resolve(users.get(email) ?? null),
      createUser: ({ email, passwordHash, name }) => {
        if (users.has(email)) {
          return Promise.reject(Object.assign(new Error("dup"), { code: "P2002" }));
        }
        const u: AuthUserRecord = {
          id: `u-${seqId++}`,
          email,
          name,
          role: "FAN",
          passwordHash
        };
        users.set(email, u);
        return Promise.resolve<User>({ id: u.id, email, name, role: "FAN" });
      }
    },
    matchesRepo: {
      listMatches: () => {
        const base = createInitialMatchState({
          teamA: TEAM_A,
          teamB: TEAM_B,
          cycle: match.cycle,
          oversPerInnings: match.oversPerInnings,
          lastSeq: match.cycleStartSeq
        });
        const state = replayBalls(
          base,
          balls.filter((b) => b.cycle === match.cycle)
        );
        return Promise.resolve([
          {
            id: match.id,
            name: match.name,
            teamA: match.teamA,
            teamB: match.teamB,
            status: state.status,
            cycle: match.cycle,
            cycleStartSeq: match.cycleStartSeq,
            lastSeq: match.lastSeq,
            oversPerInnings: match.oversPerInnings,
            updatedAt: new Date().toISOString(),
            score: toScoreSummary(state)
          }
        ]);
      },
      matchExists: (id) => Promise.resolve(id === match.id),
      getBallsSince: (_id, since) =>
        Promise.resolve(balls.filter((b) => b.seq > since))
    },
    simulatorStore: {
      loadMatch: () => Promise.resolve({ ...match }),
      loadBallsForCycle: (_id, cycle) =>
        Promise.resolve(balls.filter((b) => b.cycle === cycle)),
      saveBallAndMatchState: (_id, ball, meta) => {
        balls.push(ball);
        match.cycle = meta.cycle;
        match.cycleStartSeq = meta.cycleStartSeq;
        match.lastSeq = meta.lastSeq;
        match.status = meta.status as "live";
        return Promise.resolve();
      }
    },
    predictionsRepo: {
      hasBallInOver: (_id, c, inn, o) =>
        Promise.resolve(balls.some((b) => b.cycle === c && b.innings === inn && b.over === o)),
      createPrediction: (input) => {
        const p: Prediction & { userId: string } = {
          id: `p-${seqId++}`,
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
        preds.push(p);
        return Promise.resolve(p);
      },
      listUserPredictions: (mId, uId) =>
        Promise.resolve(preds.filter((p) => p.matchId === mId && p.userId === uId)),
      scoreOverTransaction: ({ matchId, cycle, innings, over, actualRuns, isVoid }) => {
        let count = 0;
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
            p.points = isVoid ? 0 : scorePrediction(p.bucket, actualRuns ?? 0);
            count += 1;
          }
        }
        return Promise.resolve(count);
      },
      getPendingOverKeys: () => Promise.resolve([]),
      getOverBalls: (_id, c, inn, o) =>
        Promise.resolve(balls.filter((b) => b.cycle === c && b.innings === inn && b.over === o)),
      didInningsEnd: () => Promise.resolve(false),
      getLeaderboard: () =>
        Promise.resolve(
          buildLeaderboard(
            preds.map((p) => ({
              userId: p.userId,
              name: Array.from(users.values()).find((u) => u.id === p.userId)?.name ?? "Fan",
              points: p.points,
              status: p.status
            }))
          )
        )
    },
    chatRepo: {
      listMessages: () => Promise.resolve([...chats]),
      saveMessage: (input) => {
        const msg: ChatMessage = {
          type: "chat",
          id: `c-${seqId++}`,
          matchId: input.matchId,
          userId: input.userId,
          name: input.name,
          text: input.text,
          createdAt: new Date().toISOString()
        };
        chats.push(msg);
        return Promise.resolve(msg);
      }
    },
    summaryRepo: {
      find: (m, c, i) => Promise.resolve(summaries.get(`${m}:${c}:${i}`) ?? null),
      save: (s) => {
        summaries.set(`${s.matchId}:${s.cycle}:${s.innings}`, s);
        return Promise.resolve(s);
      }
    }
  });

  const port = await handle.start(0);
  active = handle;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/ws`
  };
}

describe("Full API + WebSocket contract suite", () => {
  it("passes every endpoint contract and broadcasts all 5 WS message types", async () => {
    const { baseUrl, wsUrl } = await bootContractServer();

    // 1. Health
    const health = HealthResponseSchema.parse(
      await (await fetch(`${baseUrl}/api/health`)).json()
    );
    expect(health.status).toBe("ok");

    // 2. Auth signup + login (fan + admin)
    const signup = AuthResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/auth/signup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "fan@krik.io",
            password: "fan-password-123",
            name: "Riya"
          })
        })
      ).json()
    );
    const fanAuth = { Authorization: `Bearer ${signup.token}` };

    const adminLogin = AuthResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "admin@krik.io",
            password: "admin-pass-123"
          })
        })
      ).json()
    );
    const adminAuth = {
      Authorization: `Bearer ${adminLogin.token}`,
      "Content-Type": "application/json"
    };

    // 3. Open WebSocket and collect all message types
    const ws = new WebSocket(`${wsUrl}?matchId=${DEMO_MATCH_ID}`);
    const seenTypes = new Set<WsMessage["type"]>();
    ws.on("message", (raw) => {
      seenTypes.add(parseWs(raw).type);
    });
    await new Promise<void>((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });

    // 4. GET /matches
    const matches = MatchesResponseSchema.parse(
      await (await fetch(`${baseUrl}/api/matches`)).json()
    );
    expect(matches.matches[0]!.id).toBe(DEMO_MATCH_ID);

    // 5. Predictions (innings 1 over 1 -> wait: oversPerInnings=1 so next allowed target is inn 2 over 1!)
    const pred = PredictionSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/predictions`, {
          method: "POST",
          headers: { ...fanAuth, "Content-Type": "application/json" },
          body: JSON.stringify({ innings: 2, over: 1, bucket: "0-5" })
        })
      ).json()
    );
    expect(pred.status).toBe("pending");

    const myPreds = PredictionsMeResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/predictions/me`, {
          headers: fanAuth
        })
      ).json()
    );
    expect(myPreds.predictions).toHaveLength(1);

    // 6. Simulate 6 dot balls (innings 1 ends -> summary emitted) + 6 dot balls (innings 2 ends -> leaderboard scored)
    for (let i = 0; i < 12; i += 1) {
      const simRes = await fetch(
        `${baseUrl}/api/matches/${DEMO_MATCH_ID}/simulate`,
        {
          method: "POST",
          headers: adminAuth,
          body: JSON.stringify({ outcome: "dot" })
        }
      );
      expect(simRes.status).toBe(201);
    }

    // 7. GET /balls?since=0
    const replay = BallsResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/balls?since=0`)
      ).json()
    );
    expect(replay.balls).toHaveLength(12);

    // 8. GET /leaderboard
    const lb = LeaderboardResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/leaderboard`)
      ).json()
    );
    expect(lb.entries[0]!.points).toBe(10);

    // 9. Chat POST + GET
    const chatCreated = ChatMessageSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/chat`, {
          method: "POST",
          headers: { ...fanAuth, "Content-Type": "application/json" },
          body: JSON.stringify({ text: "What a thrilling tie!" })
        })
      ).json()
    );
    expect(chatCreated.text).toBe("What a thrilling tie!");
    const chatHistory = ChatHistoryResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/chat`)
      ).json()
    );
    expect(chatHistory.messages).toHaveLength(1);

    // 10. Ask
    const ask = AskResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/matches/${DEMO_MATCH_ID}/ask`, {
          method: "POST",
          headers: { ...fanAuth, "Content-Type": "application/json" },
          body: JSON.stringify({ question: "What is the score?" })
        })
      ).json()
    );
    expect(ask.answer).toMatch(/0\/0/);

    await new Promise((r) => setTimeout(r, 80));
    expect(Array.from(seenTypes).sort()).toEqual([
      "ball",
      "chat",
      "commentary",
      "leaderboard",
      "summary"
    ]);
    ws.close();
  });

  it("delivers balls to 50 concurrent WS clients within 1 second on the full server", async () => {
    const { baseUrl, wsUrl } = await bootContractServer();
    const adminLogin = AuthResponseSchema.parse(
      await (
        await fetch(`${baseUrl}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "admin@krik.io",
            password: "admin-pass-123"
          })
        })
      ).json()
    );

    const clients = await Promise.all(
      Array.from(
        { length: 50 },
        () =>
          new Promise<WebSocket>((resolve, reject) => {
            const ws = new WebSocket(`${wsUrl}?matchId=${DEMO_MATCH_ID}`);
            ws.once("open", () => resolve(ws));
            ws.once("error", reject);
          })
      )
    );

    const start = Date.now();
    const allGotBall = Promise.all(
      clients.map(
        (ws) =>
          new Promise<number>((resolve) => {
            ws.on("message", (raw) => {
              const msg = parseWs(raw);
              if (msg.type === "ball") resolve(msg.seq);
            });
          })
      )
    );

    const simRes = await fetch(
      `${baseUrl}/api/matches/${DEMO_MATCH_ID}/simulate`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminLogin.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ outcome: "four" })
      }
    );
    expect(simRes.status).toBe(201);

    const seqs = await allGotBall;
    expect(seqs).toHaveLength(50);
    expect(seqs.every((s) => s === 1)).toBe(true);
    expect(Date.now() - start).toBeLessThan(1000);

    for (const ws of clients) ws.close();
  });
});
