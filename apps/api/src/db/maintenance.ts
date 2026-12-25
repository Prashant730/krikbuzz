import type { PrismaClient } from "@prisma/client";

export const DEFAULT_RETENTION_CYCLES = 50;

export function getCycleCutoff(
  currentCycle: number,
  keepCycles = DEFAULT_RETENTION_CYCLES
): number {
  return currentCycle - keepCycles + 1;
}

export async function pruneOldCycles(
  db: Pick<PrismaClient, "ball" | "commentary" | "summary">,
  matchId: string,
  currentCycle: number,
  keepCycles = DEFAULT_RETENTION_CYCLES
): Promise<{ ballsDeleted: number; commentariesDeleted: number; summariesDeleted: number }> {
  const minCycleToKeep = getCycleCutoff(currentCycle, keepCycles);
  if (minCycleToKeep <= 1) {
    return { ballsDeleted: 0, commentariesDeleted: 0, summariesDeleted: 0 };
  }

  const [balls, commentaries, summaries] = await Promise.all([
    db.ball.deleteMany({
      where: { matchId, cycle: { lt: minCycleToKeep } }
    }),
    db.commentary.deleteMany({
      where: { matchId, cycle: { lt: minCycleToKeep } }
    }),
    db.summary.deleteMany({
      where: { matchId, cycle: { lt: minCycleToKeep } }
    })
  ]);

  return {
    ballsDeleted: balls.count,
    commentariesDeleted: commentaries.count,
    summariesDeleted: summaries.count
  };
}
