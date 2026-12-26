import {
  createInitialMatchState,
  replayBalls,
  TEAM_A,
  TEAM_B,
  toScoreSummary,
  type MatchSummary
} from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import type { MatchesRepo } from "../routes/matches.js";
import { toBallMessage } from "./simulator-repo.js";

export function createPrismaMatchesRepo(db: PrismaClient): MatchesRepo {
  return {
    async listMatches(): Promise<MatchSummary[]> {
      const rows = await db.match.findMany({ orderBy: { id: "asc" } });
      const results: MatchSummary[] = [];
      for (const m of rows) {
        const cycleBallRows = await db.ball.findMany({
          where: { matchId: m.id, cycle: m.cycle },
          orderBy: { seq: "asc" }
        });
        const base = createInitialMatchState({
          teamA: TEAM_A,
          teamB: TEAM_B,
          cycle: m.cycle,
          oversPerInnings: m.oversPerInnings,
          lastSeq: m.cycleStartSeq
        });
        const state = replayBalls(base, cycleBallRows.map(toBallMessage));
        results.push({
          id: m.id,
          name: m.name,
          teamA: m.teamA,
          teamB: m.teamB,
          status: state.status,
          cycle: m.cycle,
          cycleStartSeq: m.cycleStartSeq,
          lastSeq: m.lastSeq,
          oversPerInnings: m.oversPerInnings,
          updatedAt: m.updatedAt.toISOString(),
          score: toScoreSummary(state)
        });
      }
      return results;
    },
    async matchExists(matchId) {
      const row = await db.match.findUnique({
        where: { id: matchId },
        select: { id: true }
      });
      return row !== null;
    },
    async getBallsSince(matchId, since) {
      const rows = await db.ball.findMany({
        where: { matchId, seq: { gt: since } },
        orderBy: { seq: "asc" }
      });
      return rows.map(toBallMessage);
    }
  };
}
