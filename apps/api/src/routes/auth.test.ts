import type { User } from "@krikbuzz/shared";
import express from "express";
import jwt from "jsonwebtoken";
import { RateLimiterMemory } from "rate-limiter-flexible";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { signToken } from "../lib/jwt.js";
import {
  requireAuth,
  requireRole,
  type AuthenticatedRequest
} from "../middleware/auth.js";
import {
  createAuthRouter,
  type AuthUserRecord,
  type AuthUserRepo
} from "./auth.js";

const SECRET = "test-jwt-secret-with-plenty-of-length-1234";

function makeMemoryRepo(): AuthUserRepo {
  const byEmail = new Map<string, AuthUserRecord>();
  let seq = 1;
  return {
    findByEmail(email) {
      return Promise.resolve(byEmail.get(email) ?? null);
    },
    createUser({ email, passwordHash, name }) {
      if (byEmail.has(email)) {
        const err = Object.assign(new Error("duplicate"), { code: "P2002" });
        return Promise.reject(err);
      }
      const record: AuthUserRecord = {
        id: `u${seq++}`,
        email,
        name,
        role: "FAN",
        passwordHash
      };
      byEmail.set(email, record);
      return Promise.resolve({
        id: record.id,
        email: record.email,
        name: record.name,
        role: record.role
      });
    }
  };
}

function buildTestApp(maxLoginAttempts = 10) {
  const repo = makeMemoryRepo();
  const router = express.Router();
  router.use(
    createAuthRouter({
      repo,
      jwtSecret: SECRET,
      loginLimiter: new RateLimiterMemory({
        points: maxLoginAttempts,
        duration: 60
      })
    })
  );
  router.get(
    "/me",
    requireAuth(() => SECRET),
    (req: AuthenticatedRequest, res) => {
      res.json({ user: req.authUser });
    }
  );
  router.post(
    "/admin-only",
    requireAuth(() => SECRET),
    requireRole("ADMIN"),
    (_req, res) => {
      res.json({ ok: true });
    }
  );
  return { app: createApp({ apiRouter: router }), repo };
}

describe("auth routes and role middleware", () => {
  it("signs up with lowercased email, ignores client role, returns no hash, rejects duplicate 409", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post("/api/auth/signup").send({
      email: "  Fan@Example.COM ",
      password: "strongpassword",
      name: "Riya",
      role: "ADMIN"
    });
    expect(res.status).toBe(201);
    const body = res.body as { token: string; user: User };
    expect(body.user).toEqual({
      id: "u1",
      email: "fan@example.com",
      name: "Riya",
      role: "FAN"
    });
    expect(body.token).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");

    const dup = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "strongpassword",
      name: "Riya Two"
    });
    expect(dup.status).toBe(409);
  });

  it("rejects short password (<8) on signup with 400", async () => {
    const { app } = buildTestApp();
    const res = await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "short",
      name: "Riya"
    });
    expect(res.status).toBe(400);
  });

  it("logs in successfully and returns identical 401 error for wrong email or password", async () => {
    const { app } = buildTestApp();
    await request(app).post("/api/auth/signup").send({
      email: "fan@example.com",
      password: "strongpassword",
      name: "Riya"
    });

    const ok = await request(app).post("/api/auth/login").send({
      email: "FAN@EXAMPLE.COM",
      password: "strongpassword"
    });
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).not.toContain("passwordHash");

    const badEmail = await request(app).post("/api/auth/login").send({
      email: "nobody@example.com",
      password: "strongpassword"
    });
    const badPassword = await request(app).post("/api/auth/login").send({
      email: "fan@example.com",
      password: "wrongpassword"
    });

    expect(badEmail.status).toBe(401);
    expect(badPassword.status).toBe(401);
    expect(badEmail.body).toEqual(badPassword.body);
  });

  it("returns 401 for missing, invalid, or expired tokens", async () => {
    const { app } = buildTestApp();

    expect((await request(app).get("/api/me")).status).toBe(401);
    expect(
      (
        await request(app)
          .get("/api/me")
          .set("Authorization", "Bearer not-a-real-token")
      ).status
    ).toBe(401);

    const expired = jwt.sign(
      { sub: "u1", email: "a@b.com", name: "A", role: "FAN" },
      SECRET,
      { expiresIn: -10 }
    );
    expect(
      (
        await request(app)
          .get("/api/me")
          .set("Authorization", `Bearer ${expired}`)
      ).status
    ).toBe(401);
  });

  it("returns 403 for fan on admin route and 200 for admin", async () => {
    const { app } = buildTestApp();
    const fanToken = signToken(
      { id: "u1", email: "fan@example.com", name: "Fan", role: "FAN" },
      SECRET
    );
    const adminToken = signToken(
      { id: "a1", email: "admin@example.com", name: "Admin", role: "ADMIN" },
      SECRET
    );

    expect(
      (
        await request(app)
          .post("/api/admin-only")
          .set("Authorization", `Bearer ${fanToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/admin-only")
          .set("Authorization", `Bearer ${adminToken}`)
      ).status
    ).toBe(200);
  });

  it("rate limits repeated login attempts with 429", async () => {
    const { app } = buildTestApp(2);
    for (let i = 0; i < 2; i += 1) {
      await request(app).post("/api/auth/login").send({
        email: "fan@example.com",
        password: "wrong"
      });
    }
    const third = await request(app).post("/api/auth/login").send({
      email: "fan@example.com",
      password: "wrong"
    });
    expect(third.status).toBe(429);
  });
});
