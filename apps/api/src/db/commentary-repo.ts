import type { CommentaryMessage } from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import type { CommentaryRepo } from "../ai/commentary.js";

export function createPrismaCommentaryRepo(
  db: Pick<PrismaClient, "commentary">
): CommentaryRepo {
  return {
    async loadCachedByHash(matchId, limit = 1000) {
      const rows = await db.commentary.findMany({
        where: {
          matchId,
          source: "ai",
          ballHash: { not: null }
        },
        select: { ballHash: true, text: true },
        orderBy: { createdAt: "desc" },
        take: limit
      });
      const map = new Map<string, string>();
      for (const row of rows) {
        if (row.ballHash && !map.has(row.ballHash)) {
          map.set(row.ballHash, row.text);
        }
      }
      return map;
    },

    async save(matchId, commentary: CommentaryMessage, ballHash: string) {
      await db.commentary.upsert({
        where: { matchId_seq: { matchId, seq: commentary.seq } },
        // Never allow a slower template fallback write to overwrite an AI commentary line
        update:
          commentary.source === "ai"
            ? {
                text: commentary.text,
                source: commentary.source,
                ballHash
              }
            : {},
        create: {
          matchId,
          seq: commentary.seq,
          cycle: commentary.cycle,
          text: commentary.text,
          source: commentary.source,
          ballHash
        }
      });
    }
  };
}
