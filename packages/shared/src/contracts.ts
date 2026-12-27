import { z } from "zod";

const nonNegativeIntInput = z.union([
  z.number().int().min(0),
  z.string().regex(/^\d+$/).transform((v) => Number(v))
]);

// --- Errors & Health ---

export const HealthResponseSchema = z.object({
  status: z.literal("ok")
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1)
  })
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// --- Auth & Users ---

export const UserRoleSchema = z.enum(["FAN", "ADMIN"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const UserSchema = z.object({
  id: z.string().min(1),
  email: z.email(),
  name: z.string().min(1).max(100),
  role: UserRoleSchema
});
export type User = z.infer<typeof UserSchema>;

export const SignupRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(100)
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(128)
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: UserSchema
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// --- Cricket Primitives & Ball ---

export const ExtraTypeSchema = z.enum(["wide", "noball", "bye", "legbye"]);
export type ExtraType = z.infer<typeof ExtraTypeSchema>;

export const WicketKindSchema = z.enum([
  "caught",
  "bowled",
  "lbw",
  "run_out",
  "stumped"
]);
export type WicketKind = z.infer<typeof WicketKindSchema>;

export const WicketSchema = z.object({
  kind: WicketKindSchema,
  playerOut: z.string().min(1),
  runsCompleted: z.number().int().min(0).max(6).optional(),
  fielder: z.string().min(1).optional()
});
export type Wicket = z.infer<typeof WicketSchema>;

export const BallMessageSchema = z
  .object({
    type: z.literal("ball"),
    seq: z.number().int().min(1),
    cycle: z.number().int().min(1),
    innings: z.number().int().min(1).max(2),
    over: z.number().int().min(1).max(20),
    ball: z.number().int().min(0).max(6),
    isLegal: z.boolean(),
    striker: z.string().min(1),
    nonStriker: z.string().min(1),
    bowler: z.string().min(1),
    runsBat: z.number().int().min(0).max(6),
    extraType: ExtraTypeSchema.nullable(),
    extraRuns: z.number().int().min(0),
    wicket: WicketSchema.nullable()
  })
  .superRefine((data, ctx) => {
    if (data.isLegal && data.ball < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["ball"],
        message: "Legal ball must have ball index 1..6"
      });
    }
    if (data.extraType === null) {
      if (!data.isLegal) {
        ctx.addIssue({
          code: "custom",
          path: ["isLegal"],
          message: "Delivery without extras must be legal"
        });
      }
      if (data.extraRuns !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["extraRuns"],
          message: "extraRuns must be 0 when extraType is null"
        });
      }
    } else if (data.extraType === "wide" || data.extraType === "noball") {
      if (data.isLegal) {
        ctx.addIssue({
          code: "custom",
          path: ["isLegal"],
          message: `${data.extraType} cannot be a legal delivery`
        });
      }
      if (data.extraRuns < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["extraRuns"],
          message: `${data.extraType} must award at least 1 extra run`
        });
      }
      if (data.extraType === "wide" && data.runsBat !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["runsBat"],
          message: "wide cannot include batter runs"
        });
      }
    } else {
      // bye or legbye
      if (!data.isLegal) {
        ctx.addIssue({
          code: "custom",
          path: ["isLegal"],
          message: `${data.extraType} must be a legal delivery`
        });
      }
      if (data.extraRuns < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["extraRuns"],
          message: `${data.extraType} must award at least 1 extra run`
        });
      }
      if (data.runsBat !== 0) {
        ctx.addIssue({
          code: "custom",
          path: ["runsBat"],
          message: `${data.extraType} cannot include batter runs`
        });
      }
    }
  });
export type BallMessage = z.infer<typeof BallMessageSchema>;

// --- Matches & Score ---

export const MatchStatusSchema = z.enum(["live", "innings_break", "completed"]);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const ScoreSummarySchema = z.object({
  innings: z.number().int().min(1).max(2),
  battingTeam: z.string().min(1),
  bowlingTeam: z.string().min(1),
  runs: z.number().int().min(0),
  wickets: z.number().int().min(0).max(10),
  overs: z.string().regex(/^\d+\.[0-6]$/),
  legalBalls: z.number().int().min(0).max(120),
  runRate: z.number().min(0),
  target: z.number().int().min(1).nullable(),
  requiredRunRate: z.number().min(0).nullable(),
  status: MatchStatusSchema,
  result: z.string().nullable()
});
export type ScoreSummary = z.infer<typeof ScoreSummarySchema>;

export const MatchSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  teamA: z.string().min(1),
  teamB: z.string().min(1),
  status: MatchStatusSchema,
  cycle: z.number().int().min(1),
  cycleStartSeq: z.number().int().min(0),
  lastSeq: z.number().int().min(0),
  oversPerInnings: z.number().int().min(1).max(20),
  updatedAt: z.iso.datetime(),
  score: ScoreSummarySchema
});
export type MatchSummary = z.infer<typeof MatchSummarySchema>;

export const MatchesResponseSchema = z.object({
  matches: z.array(MatchSummarySchema)
});
export type MatchesResponse = z.infer<typeof MatchesResponseSchema>;

export const BallsQuerySchema = z.object({
  since: z.preprocess(
    (v) => (v === undefined || v === "" ? 0 : v),
    nonNegativeIntInput
  )
});
export type BallsQuery = z.infer<typeof BallsQuerySchema>;

export const BallsResponseSchema = z.object({
  balls: z.array(BallMessageSchema)
});
export type BallsResponse = z.infer<typeof BallsResponseSchema>;

// --- Predictions & Leaderboard ---

export const PredictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const CreatePredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: PredictionBucketSchema
});
export type CreatePredictionRequest = z.infer<typeof CreatePredictionSchema>;

export const PredictionStatusSchema = z.enum(["pending", "scored", "void"]);
export type PredictionStatus = z.infer<typeof PredictionStatusSchema>;

export const PredictionSchema = z.object({
  id: z.string().min(1),
  matchId: z.string().min(1),
  cycle: z.number().int().min(1),
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(20),
  bucket: PredictionBucketSchema,
  actualRuns: z.number().int().min(0).nullable(),
  points: z.union([z.literal(0), z.literal(3), z.literal(10)]).nullable(),
  status: PredictionStatusSchema,
  createdAt: z.iso.datetime()
});
export type Prediction = z.infer<typeof PredictionSchema>;

export const PredictionsMeResponseSchema = z.object({
  predictions: z.array(PredictionSchema)
});
export type PredictionsMeResponse = z.infer<typeof PredictionsMeResponseSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  points: z.number().int().min(0),
  exactHits: z.number().int().min(0),
  adjacentHits: z.number().int().min(0),
  totalScored: z.number().int().min(0)
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const LeaderboardResponseSchema = z.object({
  entries: z.array(LeaderboardEntrySchema)
});
export type LeaderboardResponse = z.infer<typeof LeaderboardResponseSchema>;

// --- Chat ---

export const CreateChatSchema = z.object({
  text: z.string().trim().min(1).max(300)
});
export type CreateChatRequest = z.infer<typeof CreateChatSchema>;

export const ChatMessageSchema = z.object({
  type: z.literal("chat"),
  id: z.string().min(1),
  matchId: z.string().min(1),
  userId: z.string().min(1),
  name: z.string().min(1),
  text: z.string().min(1).max(300),
  createdAt: z.iso.datetime()
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

export const ChatHistoryResponseSchema = z.object({
  messages: z.array(ChatMessageSchema)
});
export type ChatHistoryResponse = z.infer<typeof ChatHistoryResponseSchema>;

// --- Ask ---

export const AskRequestSchema = z.object({
  question: z.string().trim().min(1).max(300)
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

export const AskResponseSchema = z.object({
  answer: z.string().min(1),
  intent: z.string().min(1).optional()
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

// --- Simulator ---

export const SimulateOutcomeSchema = z.enum([
  "dot",
  "single",
  "two",
  "three",
  "four",
  "six",
  "wide",
  "noball",
  "bye",
  "legbye",
  "caught",
  "bowled",
  "lbw",
  "run_out",
  "stumped"
]);
export type SimulateOutcome = z.infer<typeof SimulateOutcomeSchema>;

export const SimulateRequestSchema = z.object({
  outcome: SimulateOutcomeSchema.optional()
});
export type SimulateRequest = z.infer<typeof SimulateRequestSchema>;

export const SimulateResponseSchema = z.object({
  ball: BallMessageSchema
});
export type SimulateResponse = z.infer<typeof SimulateResponseSchema>;

// --- Admin Overview (read-only telemetry, no secrets) ---

export const AdminOverviewSchema = z.object({
  matchId: z.string().min(1),
  simulatorEnabled: z.boolean(),
  redisConfigured: z.boolean(),
  ai: z.object({
    groqConfigured: z.boolean(),
    groqModel: z.string().nullable(),
    geminiConfigured: z.boolean(),
    geminiModel: z.string().nullable()
  }),
  realtime: z.object({
    wsClients: z.number().int().min(0),
    pushSubscriptions: z.number().int().min(0)
  }),
  totals: z.object({
    users: z.number().int().min(0),
    balls: z.number().int().min(0),
    predictions: z.number().int().min(0),
    chatMessages: z.number().int().min(0),
    summaries: z.number().int().min(0)
  }),
  matches: z
    .array(
      z.object({
        matchId: z.string().min(1),
        balls: z.number().int().min(0),
        predictions: z.number().int().min(0),
        chatMessages: z.number().int().min(0),
        summaries: z.number().int().min(0)
      })
    )
    .optional()
});
export type AdminOverview = z.infer<typeof AdminOverviewSchema>;

// --- Other WebSocket Messages & Query ---

export const CommentaryMessageSchema = z.object({
  type: z.literal("commentary"),
  seq: z.number().int().min(1),
  cycle: z.number().int().min(1),
  text: z.string().min(1),
  source: z.enum(["ai", "template"]),
  createdAt: z.iso.datetime()
});
export type CommentaryMessage = z.infer<typeof CommentaryMessageSchema>;

export const LeaderboardWsMessageSchema = z.object({
  type: z.literal("leaderboard"),
  matchId: z.string().min(1),
  entries: z.array(LeaderboardEntrySchema)
});
export type LeaderboardWsMessage = z.infer<typeof LeaderboardWsMessageSchema>;

export const SummaryWsMessageSchema = z.object({
  type: z.literal("summary"),
  matchId: z.string().min(1),
  cycle: z.number().int().min(1),
  innings: z.number().int().min(1).max(2),
  highlights: z.array(z.string().min(1)).length(3),
  text: z.string().min(1),
  source: z.enum(["ai", "template"]),
  createdAt: z.iso.datetime()
});
export type SummaryWsMessage = z.infer<typeof SummaryWsMessageSchema>;

export const WsMessageSchema = z.discriminatedUnion("type", [
  BallMessageSchema,
  CommentaryMessageSchema,
  ChatMessageSchema,
  LeaderboardWsMessageSchema,
  SummaryWsMessageSchema
]);
export type WsMessage = z.infer<typeof WsMessageSchema>;

export const WsQuerySchema = z.object({
  matchId: z.string().min(1),
  since: z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : v),
    nonNegativeIntInput.optional()
  )
});
export type WsQuery = z.infer<typeof WsQuerySchema>;
