import {
  createInitialMatchState,
  DEMO_MATCH_ID,
  getMatchTeams,
  replayBalls,
  toScoreSummary,
  type MatchSummary
} from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import type { MatchesRepo } from "../routes/matches.js";
import { toBallMessage } from "./simulator-repo.js";

const MATCHES_CACHE_TTL_MS = 1000;
const MAX_BALLS_REPLAY_LIMIT = 2000;

export function createPrismaMatchesRepo(db: PrismaClient): MatchesRepo {
  let cachedMatches: { data: MatchSummary[]; expiresAt: number } | null = null;
  let inFlightMatches: Promise<MatchSummary[]> | null = null;

  return {
    invalidateCache() {
      cachedMatches = null;
    },
    async listMatches(): Promise<MatchSummary[]> {
      if (cachedMatches && Date.now() < cachedMatches.expiresAt) {
        return cachedMatches.data;
      }
      if (inFlightMatches) {
        return inFlightMatches;
      }
      inFlightMatches = (async () => {
        const rows = await db.match.findMany({ orderBy: { id: "asc" } });
        rows.sort((a, b) => {
          if (a.id === DEMO_MATCH_ID) return -1;
          if (b.id === DEMO_MATCH_ID) return 1;
          return a.id.localeCompare(b.id);
        });
        const results: MatchSummary[] = [];
        for (const m of rows) {
          const cycleBallRows = await db.ball.findMany({
            where: { matchId: m.id, cycle: m.cycle },
            orderBy: { seq: "asc" }
          });
          const { teamA, teamB } = getMatchTeams(m.id);
          const base = createInitialMatchState({
            teamA,
            teamB,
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
        cachedMatches = {
          data: results,
          expiresAt: Date.now() + MATCHES_CACHE_TTL_MS
        };
        return results;
      })().finally(() => {
        inFlightMatches = null;
      });
      return inFlightMatches;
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
        orderBy: { seq: "desc" },
        take: MAX_BALLS_REPLAY_LIMIT
      });
      return rows.reverse().map(toBallMessage);
    }
  };
}
