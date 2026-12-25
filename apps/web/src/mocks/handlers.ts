import { LoginRequestSchema, SignupRequestSchema } from "@krikbuzz/shared";
import { http, HttpResponse } from "msw";
import { MOCK_BALLS, MOCK_MATCH, MOCK_USER } from "./fixtures";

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
        { error: { code: "EMAIL_TAKEN", message: "An account with this email already exists" } },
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
  })
];
