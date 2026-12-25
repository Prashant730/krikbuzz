import type {
  BallMessage,
  ChatMessage,
  CommentaryMessage,
  LeaderboardEntry,
  MatchSummary,
  Prediction,
  User
} from "@krikbuzz/shared";

export const MOCK_USER: User = {
  id: "user-1",
  email: "fan@krikbuzz.local",
  name: "Riya Sharma",
  role: "FAN"
};

export const MOCK_MATCH: MatchSummary = {
  id: "demo-match",
  name: "Mumbai Meteors vs Bengaluru Bolts",
  teamA: "Mumbai Meteors",
  teamB: "Bengaluru Bolts",
  status: "live",
  cycle: 1,
  cycleStartSeq: 0,
  lastSeq: 6,
  oversPerInnings: 20,
  updatedAt: "2026-12-26T12:00:00.000Z",
  score: {
    innings: 2,
    battingTeam: "Bengaluru Bolts",
    bowlingTeam: "Mumbai Meteors",
    runs: 112,
    wickets: 3,
    overs: "12.4",
    legalBalls: 76,
    runRate: 8.84,
    target: 168,
    requiredRunRate: 7.64,
    status: "live",
    result: null
  }
};

export const MOCK_BALLS: BallMessage[] = [
  {
    type: "ball",
    seq: 1,
    cycle: 1,
    innings: 2,
    over: 12,
    ball: 1,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Dev Malik",
    runsBat: 0,
    extraType: null,
    extraRuns: 0,
    wicket: null
  },
  {
    type: "ball",
    seq: 2,
    cycle: 1,
    innings: 2,
    over: 12,
    ball: 2,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Dev Malik",
    runsBat: 4,
    extraType: null,
    extraRuns: 0,
    wicket: null
  },
  {
    type: "ball",
    seq: 3,
    cycle: 1,
    innings: 2,
    over: 12,
    ball: 2,
    isLegal: false,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Dev Malik",
    runsBat: 0,
    extraType: "wide",
    extraRuns: 1,
    wicket: null
  },
  {
    type: "ball",
    seq: 4,
    cycle: 1,
    innings: 2,
    over: 12,
    ball: 3,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Dev Malik",
    runsBat: 1,
    extraType: null,
    extraRuns: 0,
    wicket: null
  },
  {
    type: "ball",
    seq: 5,
    cycle: 1,
    innings: 2,
    over: 12,
    ball: 4,
    isLegal: true,
    striker: "Kabir Sen",
    nonStriker: "Aarav Rao",
    bowler: "Dev Malik",
    runsBat: 6,
    extraType: null,
    extraRuns: 0,
    wicket: null
  },
  {
    type: "ball",
    seq: 6,
    cycle: 1,
    innings: 2,
    over: 12,
    ball: 5,
    isLegal: true,
    striker: "Kabir Sen",
    nonStriker: "Aarav Rao",
    bowler: "Dev Malik",
    runsBat: 0,
    extraType: null,
    extraRuns: 0,
    wicket: { kind: "caught", playerOut: "Kabir Sen", fielder: "Rohan Iyer" }
  }
];

export const MOCK_COMMENTARY: Record<number, CommentaryMessage> = {
  2: {
    type: "commentary",
    seq: 2,
    cycle: 1,
    text: "Crisp cover drive by Aarav Rao races to the fence.",
    source: "template",
    createdAt: "2026-12-26T12:00:02.000Z"
  },
  5: {
    type: "commentary",
    seq: 5,
    cycle: 1,
    text: "Kabir Sen launches Dev Malik cleanly over long-on for six.",
    source: "ai",
    createdAt: "2026-12-26T12:00:05.000Z"
  },
  6: {
    type: "commentary",
    seq: 6,
    cycle: 1,
    text: "Wicket! Kabir Sen caught by Rohan Iyer off Dev Malik.",
    source: "template",
    createdAt: "2026-12-26T12:00:06.000Z"
  }
};

export const MOCK_PREDICTIONS: Prediction[] = [
  {
    id: "pred-1",
    matchId: "demo-match",
    cycle: 1,
    innings: 2,
    over: 11,
    bucket: "6-10",
    actualRuns: 8,
    points: 10,
    status: "scored",
    createdAt: "2026-12-26T11:58:00.000Z"
  }
];

export const MOCK_LEADERBOARD: LeaderboardEntry[] = [
  {
    rank: 1,
    userId: "user-1",
    name: "Riya Sharma",
    points: 23,
    exactHits: 2,
    adjacentHits: 1,
    totalScored: 4
  },
  {
    rank: 2,
    userId: "user-2",
    name: "Arjun Nair",
    points: 13,
    exactHits: 1,
    adjacentHits: 1,
    totalScored: 4
  }
];

export const MOCK_CHAT: ChatMessage[] = [
  {
    type: "chat",
    id: "chat-1",
    matchId: "demo-match",
    userId: "user-2",
    name: "Arjun Nair",
    text: "What a six over long-on!",
    createdAt: "2026-12-26T12:00:05.000Z"
  }
];
