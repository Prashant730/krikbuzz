import type {
  BallMessage,
  LeaderboardEntry,
  MatchState,
  Prediction,
  PredictionBucket
} from "@krikbuzz/shared";

const BUCKET_ORDER: readonly PredictionBucket[] = ["0-5", "6-10", "11+"];

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

export function scorePrediction(
  pick: PredictionBucket,
  actualRuns: number
): 0 | 3 | 10 {
  const actualBucket = bucketForRuns(actualRuns);
  if (pick === actualBucket) return 10;
  const diff = Math.abs(
    BUCKET_ORDER.indexOf(pick) - BUCKET_ORDER.indexOf(actualBucket)
  );
  return diff === 1 ? 3 : 0;
}

export function sumOverRuns(balls: readonly BallMessage[]): number {
  return balls.reduce((sum, b) => sum + b.runsBat + b.extraRuns, 0);
}

export function getAllowedPredictionTarget(state: MatchState): {
  cycle: number;
  innings: 1 | 2;
  over: number;
} {
  if (state.status === "completed") {
    return { cycle: state.cycle + 1, innings: 1, over: 1 };
  }
  if (state.status === "innings_break") {
    return { cycle: state.cycle, innings: 2, over: 1 };
  }
  if (state.over < state.oversPerInnings) {
    return { cycle: state.cycle, innings: state.innings, over: state.over + 1 };
  }
  if (state.innings === 1) {
    return { cycle: state.cycle, innings: 2, over: 1 };
  }
  return { cycle: state.cycle + 1, innings: 1, over: 1 };
}

export function buildLeaderboard(
  rows: readonly {
    userId: string;
    name: string;
    points: number | null;
    status: "pending" | "scored" | "void";
  }[]
): LeaderboardEntry[] {
  const agg = new Map<
    string,
    {
      userId: string;
      name: string;
      points: number;
      exactHits: number;
      adjacentHits: number;
      totalScored: number;
    }
  >();

  for (const row of rows) {
    if (row.status !== "scored") continue;
    const pts = row.points ?? 0;
    const prev = agg.get(row.userId) ?? {
      userId: row.userId,
      name: row.name,
      points: 0,
      exactHits: 0,
      adjacentHits: 0,
      totalScored: 0
    };
    prev.points += pts;
    if (pts === 10) prev.exactHits += 1;
    if (pts === 3) prev.adjacentHits += 1;
    prev.totalScored += 1;
    agg.set(row.userId, prev);
  }

  return Array.from(agg.values())
    .sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.exactHits !== a.exactHits) return b.exactHits - a.exactHits;
      if (b.adjacentHits !== a.adjacentHits) return b.adjacentHits - a.adjacentHits;
      return a.name.localeCompare(b.name);
    })
    .map((entry, idx) => ({
      rank: idx + 1,
      ...entry
    }));
}

export interface PendingOverKey {
  cycle: number;
  innings: number;
  over: number;
}

export interface PredictionsRepo {
  hasBallInOver(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<boolean>;
  createPrediction(input: {
    userId: string;
    matchId: string;
    cycle: number;
    innings: number;
    over: number;
    bucket: PredictionBucket;
  }): Promise<Prediction>;
  listUserPredictions(matchId: string, userId: string): Promise<Prediction[]>;
  scoreOverTransaction(input: {
    matchId: string;
    cycle: number;
    innings: number;
    over: number;
    actualRuns: number | null;
    isVoid: boolean;
  }): Promise<number>;
  getPendingOverKeys(matchId: string): Promise<PendingOverKey[]>;
  getOverBalls(
    matchId: string,
    cycle: number,
    innings: number,
    over: number
  ): Promise<BallMessage[]>;
  didInningsEnd(
    matchId: string,
    cycle: number,
    innings: number,
    oversPerInnings: number
  ): Promise<boolean>;
  getLeaderboard(matchId: string): Promise<LeaderboardEntry[]>;
}
