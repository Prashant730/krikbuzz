import { existsSync } from "node:fs";
import path from "node:path";
import express, { type Express, type Router } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { logger } from "./lib/logger.js";
import { errorHandler } from "./middleware/error-handler.js";

export interface CreateAppOptions {
  apiRouter?: Router;
  webDistDir?: string;
  allowedOrigins?: readonly string[];
}

function parseAllowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  app.disable("x-powered-by");

  const allowedOrigins = new Set(
    (options.allowedOrigins ?? parseAllowedOrigins()).map((o) =>
      o.replace(/\/+$/, "")
    )
  );
  if (allowedOrigins.size > 0) {
    app.use((req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.has(origin.replace(/\/+$/, ""))) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader(
          "Access-Control-Allow-Methods",
          "GET,POST,OPTIONS"
        );
        res.setHeader(
          "Access-Control-Allow-Headers",
          "Content-Type,Authorization"
        );
        if (req.method === "OPTIONS") {
          res.status(204).end();
          return;
        }
      }
      next();
    });
  }

  if (process.env.TRUST_PROXY !== undefined) {
    const raw = process.env.TRUST_PROXY.trim().toLowerCase();
    app.set(
      "trust proxy",
      raw === "true" ? true : raw === "false" ? false : Number(raw) || false
    );
  } else if (process.env.NODE_ENV === "production") {
    app.set("trust proxy", 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy:
        allowedOrigins.size > 0
          ? { policy: "cross-origin" }
          : { policy: "same-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          connectSrc: ["'self'", "ws:", "wss:"],
          imgSrc: ["'self'", "data:"],
          fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"]
        }
      }
    })
  );

  app.use(
    pinoHttp({
      logger,
      autoLogging: process.env.NODE_ENV !== "test"
    })
  );

  app.use(express.json({ limit: "64kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  if (options.apiRouter) {
    app.use("/api", options.apiRouter);
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "API route not found"
      }
    });
  });

  const webDistDir = options.webDistDir ?? path.resolve(import.meta.dirname, "../../web/dist");
  if (existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.use((req, res, next) => {
      if (req.method !== "GET") {
        next();
        return;
      }
      res.sendFile(path.join(webDistDir, "index.html"));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Route not found"
      }
    });
  });

  app.use(errorHandler);
  return app;
}
