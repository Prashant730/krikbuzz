import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";

describe("Express API base", () => {
  it("returns ok health response with helmet headers", async () => {
    const app = createApp();
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns 400 JSON error on malformed JSON body without stack trace", async () => {
    const app = createApp();
    const res = await request(app)
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: "INVALID_JSON", message: "Invalid JSON payload" }
    });
    expect(JSON.stringify(res.body)).not.toMatch(/at\s+\w+\s+\(/);
    expect(JSON.stringify(res.body)).not.toContain("stack");
  });

  it("returns 413 when body exceeds 64kb", async () => {
    const app = createApp();
    const res = await request(app)
      .post("/api/health")
      .send({ big: "a".repeat(70_000) });
    expect(res.status).toBe(413);
    expect(res.body).toMatchObject({
      error: { code: "PAYLOAD_TOO_LARGE" }
    });
  });

  it("returns 404 for unknown API route", async () => {
    const app = createApp();
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: "NOT_FOUND", message: "API route not found" }
    });
  });

  it("hides stack traces on unhandled 500 errors", async () => {
    const router = express.Router();
    router.get("/boom", () => {
      throw new Error("Sensitive database connection string secret");
    });
    const app = createApp({ apiRouter: router });
    const res = await request(app).get("/api/boom");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Internal server error" }
    });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain("Sensitive");
    expect(text).not.toContain("stack");
  });

  it("allows configured CORS origins with preflight 204 and blocks unlisted origins", async () => {
    const app = createApp({
      allowedOrigins: ["https://krikbuzz.vercel.app"]
    });

    const preflight = await request(app)
      .options("/api/health")
      .set("Origin", "https://krikbuzz.vercel.app");
    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe(
      "https://krikbuzz.vercel.app"
    );

    const allowed = await request(app)
      .get("/api/health")
      .set("Origin", "https://krikbuzz.vercel.app");
    expect(allowed.status).toBe(200);
    expect(allowed.headers["access-control-allow-origin"]).toBe(
      "https://krikbuzz.vercel.app"
    );

    const blocked = await request(app)
      .get("/api/health")
      .set("Origin", "https://evil.example");
    expect(blocked.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
