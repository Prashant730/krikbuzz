import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { signToken } from "../lib/jwt.js";
import { createAdminRouter, type AdminOverviewData } from "./admin.js";

const SECRET = "test-admin-jwt-secret-with-plenty-of-length-1234";

const SAMPLE_OVERVIEW: AdminOverviewData = {
  matchId: "demo",
  simulatorEnabled: true,
  redisConfigured: false,
  ai: {
    groqConfigured: true,
    groqModel: "openai/gpt-oss-20b",
    geminiConfigured: true,
    geminiModel: "gemini-3.5-flash-lite"
  },
  realtime: {
    wsClients: 12,
    pushSubscriptions: 3
  },
  totals: {
    users: 8,
    balls: 145,
    predictions: 24,
    chatMessages: 19,
    summaries: 2
  }
};

function buildTestApp(options?: {
  resolveUserRole?: (userId: string) => Promise<"FAN" | "ADMIN" | null>;
}) {
  const getOverview = vi.fn(() => Promise.resolve(SAMPLE_OVERVIEW));
  const router = express.Router();
  router.use(
    createAdminRouter({
      getSecret: () => SECRET,
      resolveUserRole: options?.resolveUserRole,
      getOverview
    })
  );
  return { app: createApp({ apiRouter: router }), getOverview };
}

describe("GET /api/admin/overview", () => {
  it("returns 401 when unauthenticated", async () => {
    const { app, getOverview } = buildTestApp();
    const res = await request(app).get("/api/admin/overview");
    expect(res.status).toBe(401);
    expect(getOverview).not.toHaveBeenCalled();
  });

  it("returns 403 for a FAN user", async () => {
    const { app, getOverview } = buildTestApp();
    const fanToken = signToken(
      { id: "u1", email: "fan@example.com", name: "Fan", role: "FAN" },
      SECRET
    );
    const res = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${fanToken}`);
    expect(res.status).toBe(403);
    expect(getOverview).not.toHaveBeenCalled();
  });

  it("returns 403 immediately if a previously-admin user is demoted in DB", async () => {
    const { app, getOverview } = buildTestApp({
      resolveUserRole: () => Promise.resolve("FAN")
    });
    const adminToken = signToken(
      { id: "a1", email: "admin@example.com", name: "Admin", role: "ADMIN" },
      SECRET
    );
    const res = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(403);
    expect(getOverview).not.toHaveBeenCalled();
  });

  it("returns overview telemetry for ADMIN with no secrets, emails, or hashes", async () => {
    const { app, getOverview } = buildTestApp({
      resolveUserRole: () => Promise.resolve("ADMIN")
    });
    const adminToken = signToken(
      { id: "a1", email: "admin@example.com", name: "Admin", role: "ADMIN" },
      SECRET
    );
    const res = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(SAMPLE_OVERVIEW);
    expect(getOverview).toHaveBeenCalledTimes(1);

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("password");
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("apiKey");
    expect(serialized).not.toContain("token");
  });
});
