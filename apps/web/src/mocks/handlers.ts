import {
  AskRequestSchema,
  CreateChatSchema,
  CreatePredictionSchema,
  LoginRequestSchema,
  SignupRequestSchema
} from "@krikbuzz/shared";
import { http, HttpResponse } from "msw";
import {
  MOCK_BALLS,
  MOCK_CHAT,
  MOCK_LEADERBOARD,
  MOCK_MATCH,
  MOCK_PREDICTIONS,
  MOCK_USER
} from "./fixtures";

export const handlers = [
  http.get("/api/health", () => HttpResponse.json({ status: "ok" })),

  http.post("/api/auth/login", async ({ request }) => {
    const body: unknown = await request.json();
    const parsed = LoginRequestSchema.safeParse(body);
    if (!parsed.success) {
      return HttpResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid login payload" } },
        { status: 400 }
      );
    }
    if (
      parsed.data.email === MOCK_USER.email &&
      parsed.data.password === "password123"
    ) {
      return HttpResponse.json({
        token: "mock-jwt-token",
        user: MOCK_USER
      });
    }
    return HttpResponse.json(
      { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } },
      { status: 401 }
    );
  }),

  http.post("/api/auth/signup", async ({ request }) => {
    const body: unknown = await request.json();
    const parsed = SignupRequestSchema.safeParse(body);
    if (!parsed.success) {
      return HttpResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid signup payload" } },
        { status: 400 }
      );
    }
    if (parsed.data.email === MOCK_USER.email) {
      return HttpResponse.json(
        {
          error: {
            code: "EMAIL_TAKEN",
            message: "An account with this email already exists"
          }
        },
        { status: 409 }
      );
    }
    return HttpResponse.json(
      {
        token: "mock-jwt-token-new",
        user: {
          id: "user-new",
          email: parsed.data.email,
          name: parsed.data.name,
          role: "FAN"
        }
      },
      { status: 201 }
    );
  }),

  http.get("/api/matches", () => HttpResponse.json({ matches: [MOCK_MATCH] })),

  http.get("/api/matches/:id/balls", ({ request }) => {
    const url = new URL(request.url);
    const since = Number(url.searchParams.get("since") ?? "0");
    return HttpResponse.json({
      balls: MOCK_BALLS.filter((b) => b.seq > since)
    });
  }),

  http.get("/api/matches/:id/predictions/me", ({ request }) => {
    if (!request.headers.get("Authorization")) {
      return HttpResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
        { status: 401 }
      );
    }
    return HttpResponse.json({ predictions: MOCK_PREDICTIONS });
  }),

  http.post("/api/matches/:id/predictions", async ({ request, params }) => {
    if (!request.headers.get("Authorization")) {
      return HttpResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
        { status: 401 }
      );
    }
    const body: unknown = await request.json();
    const parsed = CreatePredictionSchema.safeParse(body);
    if (!parsed.success) {
      return HttpResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid prediction" } },
        { status: 400 }
      );
    }
    return HttpResponse.json(
      {
        id: "pred-new",
        matchId: String(params.id),
        cycle: MOCK_MATCH.cycle,
        innings: parsed.data.innings,
        over: parsed.data.over,
        bucket: parsed.data.bucket,
        actualRuns: null,
        points: null,
        status: "pending",
        createdAt: "2026-12-26T12:00:10.000Z"
      },
      { status: 201 }
    );
  }),

  http.get("/api/matches/:id/leaderboard", () =>
    HttpResponse.json({ entries: MOCK_LEADERBOARD })
  ),

  http.get("/api/matches/:id/chat", () =>
    HttpResponse.json({ messages: MOCK_CHAT })
  ),

  http.post("/api/matches/:id/chat", async ({ request, params }) => {
    if (!request.headers.get("Authorization")) {
      return HttpResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
        { status: 401 }
      );
    }
    const body: unknown = await request.json();
    const parsed = CreateChatSchema.safeParse(body);
    if (!parsed.success) {
      return HttpResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid chat message" } },
        { status: 400 }
      );
    }
    return HttpResponse.json(
      {
        type: "chat",
        id: "chat-new",
        matchId: String(params.id),
        userId: MOCK_USER.id,
        name: MOCK_USER.name,
        text: parsed.data.text,
        createdAt: "2026-12-26T12:00:15.000Z"
      },
      { status: 201 }
    );
  }),

  http.post("/api/matches/:id/ask", async ({ request }) => {
    if (!request.headers.get("Authorization")) {
      return HttpResponse.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication required" } },
        { status: 401 }
      );
    }
    const body: unknown = await request.json();
    const parsed = AskRequestSchema.safeParse(body);
    if (!parsed.success) {
      return HttpResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "Invalid question" } },
        { status: 400 }
      );
    }
    return HttpResponse.json({
      answer: "Bengaluru Bolts are 112/3 in 12.4 overs.",
      intent: "score"
    });
  })
];
