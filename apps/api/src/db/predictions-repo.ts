import type { Prediction, PredictionBucket } from "@krikbuzz/shared";
import type {
  PredictionBucket as PrismaBucket,
  PrismaClient
} from "@prisma/client";
import {
  buildLeaderboard,
  scorePrediction,
  type PredictionsRepo
} from "../predictions/scoring.js";
import { toBallMessage } from "./simulator-repo.js";

function toPrismaBucket(bucket: PredictionBucket): PrismaBucket {
  if (bucket === "0-5") return "ZERO_TO_FIVE";
  if (bucket === "6-10") return "SIX_TO_TEN";
  return "ELEVEN_PLUS";
}

function fromPrismaBucket(bucket: PrismaBucket): PredictionBucket {
  if (bucket === "ZERO_TO_FIVE") return "0-5";
  if (bucket === "SIX_TO_TEN") return "6-10";
  return "11+";
}

function toPrediction(row: {
  id: string;
  matchId: string;
  cycle: number;
  innings: number;
  over: number;
  bucket: PrismaBucket;
  actualRuns: number | null;
  points: number | null;
  status: "pending" | "scored" | "void";
  createdAt: Date;
}): Prediction {
  return {
    id: row.id,
    matchId: row.matchId,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    bucket: fromPrismaBucket(row.bucket),
    actualRuns: row.actualRuns,
    points:
      row.points === 0 || row.points === 3 || row.points === 10
        ? row.points
        : null,
    status: row.status,
    createdAt: row.createdAt.toISOString()
  };
}

export function createPrismaPredictionsRepo(db: PrismaClient): PredictionsRepo {
  return {
    async hasBallInOver(matchId, cycle, innings, over) {
      const count = await db.ball.count({
        where: { matchId, cycle, innings, over }
      });
      return count > 0;
    },

    async createPrediction(input) {
      const row = await db.prediction.create({
        data: {
          userId: input.userId,
          matchId: input.matchId,
          cycle: input.cycle,
          innings: input.innings,
          over: input.over,
          bucket: toPrismaBucket(input.bucket)
        }
      });
      return toPrediction(row);
    },

    async listUserPredictions(matchId, userId) {
      const rows = await db.prediction.findMany({
        where: { matchId, userId },
        orderBy: [{ cycle: "desc" }, { innings: "desc" }, { over: "desc" }],
        take: 100
      });
      return rows.map(toPrediction);
    },

    async scoreOverTransaction(input) {
      return db.$transaction(async (tx) => {
        const pending = await tx.prediction.findMany({
          where: {
            matchId: input.matchId,
            cycle: input.cycle,
            innings: input.innings,
            over: input.over,
            status: "pending"
          }
        });
        let updated = 0;
        for (const p of pending) {
          const nextPoints = input.isVoid
            ? 0
            : scorePrediction(fromPrismaBucket(p.bucket), input.actualRuns ?? 0);
          const res = await tx.prediction.updateMany({
            where: { id: p.id, status: "pending" },
            data: {
              status: input.isVoid ? "void" : "scored",
              actualRuns: input.isVoid ? null : (input.actualRuns ?? 0),
              points: nextPoints,
              scoredAt: new Date()
            }
          });
          updated += res.count;
        }
        return updated;
      });
    },

    async getPendingOverKeys(matchId) {
      const rows = await db.prediction.findMany({
        where: { matchId, status: "pending" },
        select: { cycle: true, innings: true, over: true },
        distinct: ["cycle", "innings", "over"]
      });
      return rows;
    },

    async getOverBalls(matchId, cycle, innings, over) {
      const rows = await db.ball.findMany({
        where: { matchId, cycle, innings, over },
        orderBy: { seq: "asc" }
      });
      return rows.map(toBallMessage);
    },

    async didInningsEnd(matchId, cycle, innings, oversPerInnings) {
      const balls = await db.ball.findMany({
        where: { matchId, cycle, innings }
      });
      const wickets = balls.filter((b) => b.wicketKind !== null).length;
      const legalBalls = balls.filter((b) => b.isLegal).length;
      if (wickets >= 10 || legalBalls >= oversPerInnings * 6) return true;
      if (innings === 1) {
        const inn2Count = await db.ball.count({
          where: { matchId, cycle, innings: 2 }
        });
        return inn2Count > 0;
      }
      const match = await db.match.findUnique({ where: { id: matchId } });
      return match ? match.cycle > cycle : false;
    },

    async getLeaderboard(matchId) {
      const rows = await db.prediction.findMany({
        where: { matchId, status: "scored" },
        select: {
          userId: true,
          points: true,
          status: true,
          user: { select: { name: true } }
        }
      });
      return buildLeaderboard(
        rows.map((r) => ({
          userId: r.userId,
          name: r.user.name,
          points: r.points,
          status: r.status
        }))
      );
    }
  };
}
