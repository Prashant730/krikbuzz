import "dotenv/config";
import { DEMO_MATCH_ID } from "@krikbuzz/shared";
import { createGroqAskClassifier, AskService } from "./ai/ask.js";
import {
  CommentaryService,
  createGeminiCommentaryProvider,
  createGroqCommentaryProvider
} from "./ai/commentary.js";
import { createGroqSummaryPhraser, SummaryService } from "./ai/summary.js";
import {
  ChatModerator,
  createGroqModerationClassifier
} from "./chat/moderation.js";
import { createPrismaAuthRepo } from "./db/auth-repo.js";
import { createPrismaChatRepo } from "./db/chat-repo.js";
import { prisma } from "./db/client.js";
import { createPrismaCommentaryRepo } from "./db/commentary-repo.js";
import { createPrismaMatchesRepo } from "./db/matches-repo.js";
import { createPrismaPredictionsRepo } from "./db/predictions-repo.js";
import { createPrismaPushRepo } from "./db/push-repo.js";
import { createPrismaSummaryRepo } from "./db/summary-repo.js";
import { createPrismaSimulatorStore } from "./db/simulator-repo.js";
import { logger } from "./lib/logger.js";
import { WicketPushService } from "./push/service.js";
import {
  createRealtimeBus,
  createSharedRateLimiter,
  shouldRunSimulator
} from "./realtime/bus.js";
import { createFullServer } from "./server.js";

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  if (
    process.env.NODE_ENV === "development" ||
    process.env.NODE_ENV === "test"
  ) {
    return secret && secret.length >= 16
      ? secret
      : "dev-only-jwt-secret-change-in-env-32";
  }
  throw new Error(
    "JWT_SECRET must be set (min 32 chars) outside development/test"
  );
}

async function main() {
  const port = Number(process.env.PORT ?? 3000);
  const jwtSecret = resolveJwtSecret();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const groqModel = process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-20b";
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiModel = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  const matchesRepo = createPrismaMatchesRepo(prisma);
  const commentaryRepo = createPrismaCommentaryRepo(prisma);
  const summaryRepo = createPrismaSummaryRepo(prisma);
  const { bus, redisClient } = await createRealtimeBus({
    redisUrl: process.env.REDIS_URL,
    getBallsSince: (id, since) => matchesRepo.getBallsSince(id, since)
  });

  const pushService = new WicketPushService({
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY,
    vapidSubject: process.env.VAPID_SUBJECT,
    repo: createPrismaPushRepo(prisma)
  });
  await pushService.hydrate();

  const handle = await createFullServer({
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "7d",
    matchId: DEMO_MATCH_ID,
    simulatorEnabled: shouldRunSimulator(process.env),
    authRepo: createPrismaAuthRepo(prisma),
    matchesRepo,
    simulatorStore: createPrismaSimulatorStore(prisma),
    predictionsRepo: createPrismaPredictionsRepo(prisma),
    chatRepo: createPrismaChatRepo(prisma),
    commentaryRepo,
    summaryRepo,
    bus,
    moderator: new ChatModerator({
      aiClassifier: groqKey
        ? createGroqModerationClassifier({ apiKey: groqKey, model: groqModel })
        : undefined
    }),
    commentaryService: new CommentaryService({
      repo: commentaryRepo,
      matchId: DEMO_MATCH_ID,
      batchFlushMs: 10_000,
      groqProvider: groqKey
        ? createGroqCommentaryProvider({ apiKey: groqKey, model: groqModel })
        : undefined,
      geminiProvider: geminiKey
        ? createGeminiCommentaryProvider({ apiKey: geminiKey, model: geminiModel })
        : undefined,
      onAsyncCommentary: (msg) => {
        void bus.publish(DEMO_MATCH_ID, msg);
      }
    }),
    askService: new AskService({
      llmClassifier: groqKey
        ? createGroqAskClassifier({ apiKey: groqKey, model: groqModel })
        : undefined
    }),
    summaryService: new SummaryService({
      repo: summaryRepo,
      aiPhraser: groqKey
        ? createGroqSummaryPhraser({ apiKey: groqKey, model: groqModel })
        : undefined,
      onSummary: (s) => {
        void bus.publish(DEMO_MATCH_ID, s);
      }
    }),
    loginLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:login",
      points: 10,
      duration: 15 * 60
    }),
    loginIpLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:login-ip",
      points: 30,
      duration: 15 * 60
    }),
    signupLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:signup",
      points: 10,
      duration: 60 * 60
    }),
    matchesLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:matches",
      points: 300,
      duration: 60
    }),
    pushLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:push",
      points: 10,
      duration: 15 * 60
    }),
    chatLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:chat",
      points: 5,
      duration: 10
    }),
    askLimiter: createSharedRateLimiter({
      redisClient,
      keyPrefix: "rl:ask",
      points: 15,
      duration: 60
    }),
    push: { service: pushService, publicKey: process.env.VAPID_PUBLIC_KEY },
    onWicketBall: (ball) => pushService.notifyIfWicket(ball)
  });

  const boundPort = await handle.start(port);
  logger.info({ port: boundPort }, "Krikbuzz Live server ready");

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      const force = setTimeout(() => process.exit(1), 10_000);
      force.unref();
      void handle
        .shutdown()
        .then(async () => {
          await redisClient?.quit();
          await prisma.$disconnect();
          process.exit(0);
        });
    });
  }
}

const isMain =
  process.argv[1] !== undefined &&
  process.argv[1].replace(/\\/g, "/").endsWith("dist/index.js");

if (isMain) {
  main().catch((err: unknown) => {
    logger.fatal({ err }, "Failed to start Krikbuzz Live server");
    process.exit(1);
  });
}
