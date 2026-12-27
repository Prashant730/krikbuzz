import type { SummaryWsMessage } from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import type { SummaryRepo } from "../ai/summary.js";

function toSummaryMessage(row: {
  matchId: string;
  cycle: number;
  innings: number;
  highlights: unknown;
  text: string;
  source: "ai" | "template";
  createdAt: Date;
}): SummaryWsMessage {
  return {
    type: "summary",
    matchId: row.matchId,
    cycle: row.cycle,
    innings: row.innings,
    highlights: Array.isArray(row.highlights)
      ? row.highlights.map(String)
      : [],
    text: row.text,
    source: row.source,
    createdAt: row.createdAt.toISOString()
  };
}

export function createPrismaSummaryRepo(
  db: Pick<PrismaClient, "summary">
): SummaryRepo {
  return {
    async find(matchId, cycle, innings) {
      const row = await db.summary.findUnique({
        where: { matchId_cycle_innings: { matchId, cycle, innings } }
      });
      return row ? toSummaryMessage(row) : null;
    },
    async findByContent(matchId, innings, highlights) {
      const target = JSON.stringify(highlights);
      const rows = await db.summary.findMany({
        where: { matchId, innings, source: "ai" },
        orderBy: { createdAt: "desc" },
        take: 100
      });
      for (const row of rows) {
        if (JSON.stringify(row.highlights) === target) {
          return { text: row.text, source: row.source };
        }
      }
      return null;
    },
    async save(summary) {
      const row = await db.summary.create({
        data: {
          matchId: summary.matchId,
          cycle: summary.cycle,
          innings: summary.innings,
          highlights: summary.highlights,
          text: summary.text,
          source: summary.source
        }
      });
      return toSummaryMessage(row);
    }
  };
}
