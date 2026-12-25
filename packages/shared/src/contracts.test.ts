import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  AskRequestSchema,
  AskResponseSchema,
  AuthResponseSchema,
  BallMessageSchema,
  BallsQuerySchema,
  BallsResponseSchema,
  ChatHistoryResponseSchema,
  ChatMessageSchema,
  CommentaryMessageSchema,
  CreateChatSchema,
  CreatePredictionSchema,
  HealthResponseSchema,
  LeaderboardResponseSchema,
  LeaderboardWsMessageSchema,
  LoginRequestSchema,
  MatchesResponseSchema,
  PredictionSchema,
  PredictionsMeResponseSchema,
  SignupRequestSchema,
  SimulateRequestSchema,
  SummaryWsMessageSchema,
  WsMessageSchema,
  WsQuerySchema
} from "./contracts.js";

const validBall = {
  type: "ball" as const,
  seq: 12,
  cycle: 1,
  innings: 1,
  over: 2,
  ball: 6,
  isLegal: true,
  striker: "Aarav Rao",
  nonStriker: "Kabir Sen",
  bowler: "Dev Malik",
  runsBat: 4,
  extraType: null,
  extraRuns: 0,
  wicket: null
};

const nowIso = "2026-12-26T12:00:00.000Z";

describe("health & error schemas", () => {
  it("accepts valid health response and rejects wrong status", () => {
    expect(HealthResponseSchema.parse({ status: "ok" })).toEqual({
      status: "ok"
    });
    expect(HealthResponseSchema.safeParse({ status: "down" }).success).toBe(
      false
    );
  });

  it("validates structured error envelope", () => {
    const valid = { error: { code: "NOT_FOUND", message: "Match not found" } };
    expect(ApiErrorSchema.parse(valid)).toEqual(valid);
    expect(ApiErrorSchema.safeParse({ message: "oops" }).success).toBe(false);
    expect(
      ApiErrorSchema.safeParse({ error: { code: "", message: "x" } }).success
    ).toBe(false);
  });
});

describe("auth schemas", () => {
  it("lowercases signup email and strips injected role", () => {
    const parsed = SignupRequestSchema.parse({
      email: "  Fan@Example.COM ",
      password: "strongpassword",
      name: "  Riya  ",
      role: "ADMIN"
    });
    expect(parsed).toEqual({
      email: "fan@example.com",
      password: "strongpassword",
      name: "Riya"
    });
    expect("role" in parsed).toBe(false);
  });

  it("rejects short signup password and invalid email", () => {
    expect(
      SignupRequestSchema.safeParse({
        email: "bad-email",
        password: "strongpassword",
        name: "Riya"
      }).success
    ).toBe(false);
    expect(
      SignupRequestSchema.safeParse({
        email: "fan@example.com",
        password: "short",
        name: "Riya"
      }).success
    ).toBe(false);
    expect(
      SignupRequestSchema.safeParse({
        email: "fan@example.com",
        password: "strongpassword",
        name: "   "
      }).success
    ).toBe(false);
  });

  it("validates login and auth response", () => {
    expect(
      LoginRequestSchema.parse({ email: "ADMIN@Krik.io", password: "x" })
    ).toEqual({ email: "admin@krik.io", password: "x" });
    expect(
      LoginRequestSchema.safeParse({ email: "admin@krik.io", password: "" })
        .success
    ).toBe(false);

    const auth = {
      token: "jwt.token.here",
      user: {
        id: "u1",
        email: "fan@example.com",
        name: "Riya",
        role: "FAN" as const
      }
    };
    expect(AuthResponseSchema.parse(auth)).toEqual(auth);
    expect(
      AuthResponseSchema.safeParse({
        token: "jwt",
        user: { ...auth.user, role: "SUPERADMIN" }
      }).success
    ).toBe(false);
  });
});

describe("ball & match schemas", () => {
  it("accepts legal, wide, noball, bye, legbye, and wicket balls", () => {
    expect(BallMessageSchema.parse(validBall)).toEqual(validBall);

    const wide = {
      ...validBall,
      ball: 0,
      isLegal: false,
      runsBat: 0,
      extraType: "wide" as const,
      extraRuns: 1
    };
    expect(BallMessageSchema.parse(wide)).toEqual(wide);

    const noball = {
      ...validBall,
      ball: 2,
      isLegal: false,
      runsBat: 4,
      extraType: "noball" as const,
      extraRuns: 1
    };
    expect(BallMessageSchema.parse(noball)).toEqual(noball);

    const legbye = {
      ...validBall,
      ball: 3,
      isLegal: true,
      runsBat: 0,
      extraType: "legbye" as const,
      extraRuns: 2
    };
    expect(BallMessageSchema.parse(legbye)).toEqual(legbye);

    const runOut = {
      ...validBall,
      runsBat: 1,
      wicket: {
        kind: "run_out" as const,
        playerOut: "Kabir Sen",
        runsCompleted: 1,
        fielder: "Zain Ali"
      }
    };
    expect(BallMessageSchema.parse(runOut)).toEqual(runOut);
  });

  it("rejects inconsistent ball payloads", () => {
    // legal wide
    expect(
      BallMessageSchema.safeParse({
        ...validBall,
        isLegal: true,
        runsBat: 0,
        extraType: "wide",
        extraRuns: 1
      }).success
    ).toBe(false);
    // wide with batter runs
    expect(
      BallMessageSchema.safeParse({
        ...validBall,
        isLegal: false,
        runsBat: 2,
        extraType: "wide",
        extraRuns: 1
      }).success
    ).toBe(false);
    // null extra with extraRuns
    expect(
      BallMessageSchema.safeParse({ ...validBall, extraRuns: 1 }).success
    ).toBe(false);
    // illegal without extra
    expect(
      BallMessageSchema.safeParse({ ...validBall, isLegal: false }).success
    ).toBe(false);
    // legal bye with batter runs
    expect(
      BallMessageSchema.safeParse({
        ...validBall,
        runsBat: 1,
        extraType: "bye",
        extraRuns: 1
      }).success
    ).toBe(false);
    // legal delivery with ball 0
    expect(BallMessageSchema.safeParse({ ...validBall, ball: 0 }).success).toBe(
      false
    );
    // over 21
    expect(
      BallMessageSchema.safeParse({ ...validBall, over: 21 }).success
    ).toBe(false);
    // unknown wicket kind
    expect(
      BallMessageSchema.safeParse({
        ...validBall,
        wicket: { kind: "hit_wicket", playerOut: "Aarav Rao" }
      }).success
    ).toBe(false);
  });

  it("validates matches response and balls query", () => {
    const matches = {
      matches: [
        {
          id: "m1",
          name: "Mumbai Meteors vs Bengaluru Bolts",
          teamA: "Mumbai Meteors",
          teamB: "Bengaluru Bolts",
          status: "live" as const,
          cycle: 1,
          cycleStartSeq: 0,
          lastSeq: 12,
          oversPerInnings: 20,
          updatedAt: nowIso,
          score: {
            innings: 1,
            battingTeam: "Mumbai Meteors",
            bowlingTeam: "Bengaluru Bolts",
            runs: 18,
            wickets: 1,
            overs: "2.0",
            legalBalls: 12,
            runRate: 9.0,
            target: null,
            requiredRunRate: null,
            status: "live" as const,
            result: null
          }
        }
      ]
    };
    expect(MatchesResponseSchema.parse(matches)).toEqual(matches);
    expect(BallsResponseSchema.parse({ balls: [validBall] })).toEqual({
      balls: [validBall]
    });

    expect(BallsQuerySchema.parse({})).toEqual({ since: 0 });
    expect(BallsQuerySchema.parse({ since: "" })).toEqual({ since: 0 });
    expect(BallsQuerySchema.parse({ since: "42" })).toEqual({ since: 42 });
    expect(BallsQuerySchema.safeParse({ since: "-1" }).success).toBe(false);
    expect(BallsQuerySchema.safeParse({ since: "1.5" }).success).toBe(false);
    expect(BallsQuerySchema.safeParse({ since: "abc" }).success).toBe(false);
    expect(BallsQuerySchema.safeParse({ since: "   " }).success).toBe(false);
  });
});

describe("prediction, leaderboard, chat, ask, simulate schemas", () => {
  it("validates predictions and leaderboard", () => {
    expect(
      CreatePredictionSchema.parse({ innings: 1, over: 5, bucket: "6-10" })
    ).toEqual({ innings: 1, over: 5, bucket: "6-10" });
    expect(
      CreatePredictionSchema.safeParse({
        innings: 1,
        over: 0,
        bucket: "0-5"
      }).success
    ).toBe(false);
    expect(
      CreatePredictionSchema.safeParse({
        innings: 1,
        over: 5,
        bucket: "10-15"
      }).success
    ).toBe(false);

    const pred = {
      id: "p1",
      matchId: "m1",
      cycle: 1,
      innings: 1,
      over: 5,
      bucket: "6-10" as const,
      actualRuns: 8,
      points: 10 as const,
      status: "scored" as const,
      createdAt: nowIso
    };
    expect(PredictionSchema.parse(pred)).toEqual(pred);
    expect(
      PredictionsMeResponseSchema.parse({ predictions: [pred] })
    ).toEqual({ predictions: [pred] });
    expect(
      PredictionSchema.safeParse({ ...pred, points: 5 }).success
    ).toBe(false);

    const lb = {
      entries: [
        {
          rank: 1,
          userId: "u1",
          name: "Riya",
          points: 23,
          exactHits: 2,
          adjacentHits: 1,
          totalScored: 4
        }
      ]
    };
    expect(LeaderboardResponseSchema.parse(lb)).toEqual(lb);
  });

  it("validates chat, ask, simulate", () => {
    expect(CreateChatSchema.parse({ text: "  Great shot!  " })).toEqual({
      text: "Great shot!"
    });
    expect(CreateChatSchema.safeParse({ text: "   " }).success).toBe(false);
    expect(CreateChatSchema.safeParse({ text: "a".repeat(301) }).success).toBe(
      false
    );

    const chatMsg = {
      type: "chat" as const,
      id: "c1",
      matchId: "m1",
      userId: "u1",
      name: "Riya",
      text: "Great shot!",
      createdAt: nowIso
    };
    expect(ChatMessageSchema.parse(chatMsg)).toEqual(chatMsg);
    expect(ChatHistoryResponseSchema.parse({ messages: [chatMsg] })).toEqual({
      messages: [chatMsg]
    });

    expect(AskRequestSchema.parse({ question: "  Who leads runs? " })).toEqual({
      question: "Who leads runs?"
    });
    expect(AskRequestSchema.safeParse({ question: "" }).success).toBe(false);
    expect(AskResponseSchema.parse({ answer: "Score is 18/1." })).toEqual({
      answer: "Score is 18/1."
    });

    expect(SimulateRequestSchema.parse({})).toEqual({});
    expect(SimulateRequestSchema.parse({ outcome: "six" })).toEqual({
      outcome: "six"
    });
    expect(
      SimulateRequestSchema.safeParse({ outcome: "double_six" }).success
    ).toBe(false);
  });
});

describe("WebSocket message and query schemas", () => {
  it("accepts all 5 WS message types and rejects unknown types", () => {
    const commentary = {
      type: "commentary" as const,
      seq: 12,
      cycle: 1,
      text: "Aarav drives cleanly through covers for four.",
      source: "ai" as const,
      createdAt: nowIso
    };
    const chat = {
      type: "chat" as const,
      id: "c1",
      matchId: "m1",
      userId: "u1",
      name: "Riya",
      text: "Nice!",
      createdAt: nowIso
    };
    const leaderboard = {
      type: "leaderboard" as const,
      matchId: "m1",
      entries: []
    };
    const summary = {
      type: "summary" as const,
      matchId: "m1",
      cycle: 1,
      innings: 1,
      highlights: [
        "Top score: Aarav 52",
        "Best bowling: Dev 3/21",
        "Biggest over: 19 runs"
      ],
      text: "Meteors finish strongly.",
      source: "template" as const,
      createdAt: nowIso
    };

    expect(CommentaryMessageSchema.parse(commentary)).toEqual(commentary);
    expect(LeaderboardWsMessageSchema.parse(leaderboard)).toEqual(leaderboard);
    expect(SummaryWsMessageSchema.parse(summary)).toEqual(summary);

    for (const msg of [validBall, commentary, chat, leaderboard, summary]) {
      expect(WsMessageSchema.parse(msg)).toEqual(msg);
    }

    expect(
      SummaryWsMessageSchema.safeParse({ ...summary, highlights: ["only one"] })
        .success
    ).toBe(false);
    expect(
      WsMessageSchema.safeParse({ type: "ping", ts: 123 }).success
    ).toBe(false);
  });

  it("validates WS query with optional since", () => {
    expect(WsQuerySchema.parse({ matchId: "m1" })).toEqual({
      matchId: "m1",
      since: undefined
    });
    expect(WsQuerySchema.parse({ matchId: "m1", since: "" })).toEqual({
      matchId: "m1",
      since: undefined
    });
    expect(WsQuerySchema.parse({ matchId: "m1", since: "10" })).toEqual({
      matchId: "m1",
      since: 10
    });
    expect(WsQuerySchema.safeParse({ matchId: "" }).success).toBe(false);
    expect(WsQuerySchema.safeParse({ matchId: "m1", since: "-5" }).success).toBe(
      false
    );
  });
});
