import "dotenv/config";
import http from "node:http";
import express from "express";
import { createApp } from "./app.js";
import { createPrismaAuthRepo } from "./db/auth-repo.js";
import { prisma } from "./db/client.js";
import { logger } from "./lib/logger.js";
import { createAuthRouter } from "./routes/auth.js";

export interface RunningServer {
  server: http.Server;
  shutdown: () => Promise<void>;
}

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set (min 16 chars) in production");
  }
  return "dev-only-jwt-secret-change-in-env";
}

export function startServer(port = Number(process.env.PORT ?? 3000)): RunningServer {
  const jwtSecret = resolveJwtSecret();
  const apiRouter = express.Router();
  apiRouter.use(
    createAuthRouter({
      repo: createPrismaAuthRepo(prisma),
      jwtSecret,
      jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d"
    })
  );

  const app = createApp({ apiRouter });
  const server = http.createServer(app);

  server.listen(port, () => {
    logger.info({ port }, "Krikbuzz Live API listening");
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("Shutting down server gracefully");
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await prisma.$disconnect().catch((err: unknown) => {
      logger.error({ err }, "Error disconnecting Prisma");
    });
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      const forceTimer = setTimeout(() => process.exit(1), 10_000);
      forceTimer.unref();
      void shutdown().then(() => process.exit(0));
    });
  }

  return { server, shutdown };
}

const isMain =
  process.argv[1] !== undefined &&
  process.argv[1].replace(/\\/g, "/").endsWith("dist/index.js");

if (isMain) {
  startServer();
}
