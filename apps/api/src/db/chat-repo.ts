import type { ChatMessage } from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import type { ChatRepo } from "../routes/chat.js";

export function createPrismaChatRepo(
  db: Pick<PrismaClient, "chatMessage">
): ChatRepo {
  return {
    async listMessages(matchId, limit = 100): Promise<ChatMessage[]> {
      const rows = await db.chatMessage.findMany({
        where: { matchId },
        orderBy: { createdAt: "desc" },
        take: limit
      });
      return rows.reverse().map((r) => ({
        type: "chat",
        id: r.id,
        matchId: r.matchId,
        userId: r.userId,
        name: r.name,
        text: r.text,
        createdAt: r.createdAt.toISOString()
      }));
    },

    async saveMessage(input): Promise<ChatMessage> {
      const row = await db.chatMessage.create({ data: input });
      return {
        type: "chat",
        id: row.id,
        matchId: row.matchId,
        userId: row.userId,
        name: row.name,
        text: row.text,
        createdAt: row.createdAt.toISOString()
      };
    }
  };
}
