import type { BallMessage, MatchStatus } from "@krikbuzz/shared";
import type { PrismaClient } from "@prisma/client";
import { pruneOldCycles } from "../db/maintenance.js";
import type { SimulatorStore } from "../simulator/service.js";

export function toBallMessage(row: {
  seq: number;
  cycle: number;
  innings: number;
  over: number;
  ball: number;
  isLegal: boolean;
  striker: string;
  nonStriker: string;
  bowler: string;
  runsBat: number;
  extraType: "wide" | "noball" | "bye" | "legbye" | null;
  extraRuns: number;
  wicketKind: "caught" | "bowled" | "lbw" | "run_out" | "stumped" | null;
  wicketPlayerOut: string | null;
  wicketRunsCompleted: number | null;
  wicketFielder: string | null;
}): BallMessage {
  return {
    type: "ball",
    seq: row.seq,
    cycle: row.cycle,
    innings: row.innings,
    over: row.over,
    ball: row.ball,
    isLegal: row.isLegal,
    striker: row.striker,
    nonStriker: row.nonStriker,
    bowler: row.bowler,
    runsBat: row.runsBat,
    extraType: row.extraType,
    extraRuns: row.extraRuns,
    wicket:
      row.wicketKind && row.wicketPlayerOut
        ? {
            kind: row.wicketKind,
            playerOut: row.wicketPlayerOut,
            ...(row.wicketRunsCompleted !== null
              ? { runsCompleted: row.wicketRunsCompleted }
              : {}),
            ...(row.wicketFielder ? { fielder: row.wicketFielder } : {})
          }
        : null
  };
}

export function createPrismaSimulatorStore(db: PrismaClient): SimulatorStore {
  return {
    async loadMatch(matchId) {
      const m = await db.match.findUnique({ where: { id: matchId } });
      if (!m) {
        throw new Error(`Match not found: ${matchId}`);
      }
      return {
        id: m.id,
        seed: m.seed,
        cycle: m.cycle,
        cycleStartSeq: m.cycleStartSeq,
        lastSeq: m.lastSeq,
        oversPerInnings: m.oversPerInnings,
        status: m.status as MatchStatus
      };
    },
    async loadBallsForCycle(matchId, cycle) {
      const rows = await db.ball.findMany({
        where: { matchId, cycle },
        orderBy: { seq: "asc" }
      });
      return rows.map(toBallMessage);
    },
    async saveBallAndMatchState(matchId, ball, meta) {
      await db.$transaction([
        db.ball.create({
          data: {
            matchId,
            seq: ball.seq,
            cycle: ball.cycle,
            innings: ball.innings,
            over: ball.over,
            ball: ball.ball,
            isLegal: ball.isLegal,
            striker: ball.striker,
            nonStriker: ball.nonStriker,
            bowler: ball.bowler,
            runsBat: ball.runsBat,
            extraType: ball.extraType,
            extraRuns: ball.extraRuns,
            wicketKind: ball.wicket?.kind ?? null,
            wicketPlayerOut: ball.wicket?.playerOut ?? null,
            wicketRunsCompleted: ball.wicket?.runsCompleted ?? null,
            wicketFielder: ball.wicket?.fielder ?? null
          }
        }),
        db.match.update({
          where: { id: matchId },
          data: {
            cycle: meta.cycle,
            cycleStartSeq: meta.cycleStartSeq,
            lastSeq: meta.lastSeq,
            status: meta.status
          }
        })
      ]);
    },
    async pruneCycles(matchId, currentCycle) {
      await pruneOldCycles(db, matchId, currentCycle);
    }
  };
}
