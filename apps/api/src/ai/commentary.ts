import { createHash } from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import {
  ALL_CATALOG_PLAYERS,
  type BallMessage,
  type CommentaryMessage
} from "@krikbuzz/shared";
import Groq from "groq-sdk";
import { LRUCache } from "lru-cache";
import CircuitBreaker from "opossum";
import { logger } from "../lib/logger.js";

const ALL_PLAYER_NAMES: readonly string[] = ALL_CATALOG_PLAYERS;

export const BATCH_SIZE = 12;
export const MAX_COMMENTARY_WORDS = 15;

export function hashBallData(ball: BallMessage): string {
  const payload = JSON.stringify({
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
    wicket: ball.wicket
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 24);
}

function pickVariant(seq: number, options: readonly string[]): string {
  return options[Math.abs(seq) % options.length]!;
}

export function buildTemplateCommentary(ball: BallMessage): string {
  if (ball.wicket) {
    const kind = ball.wicket.kind.replace("_", " ");
    const fielder = ball.wicket.fielder ? ` by ${ball.wicket.fielder}` : "";
    return pickVariant(ball.seq, [
      `Wicket! ${ball.wicket.playerOut} goes, ${kind}${fielder} off ${ball.bowler}!`,
      `Massive breakthrough! ${ball.bowler} removes ${ball.wicket.playerOut}, ${kind}${fielder}.`,
      `Out! ${ball.wicket.playerOut} walks back, ${kind}${fielder} off ${ball.bowler}.`,
      `Strike! ${ball.bowler} gets ${ball.wicket.playerOut}, out ${kind}${fielder}.`
    ]);
  }
  if (ball.extraType === "wide") {
    return pickVariant(ball.seq, [
      `Wide ball from ${ball.bowler} to ${ball.striker}, ${ball.extraRuns} extra run.`,
      `Strays wide from ${ball.bowler}! ${ball.extraRuns} extra added against ${ball.striker}.`,
      `Called wide, ${ball.bowler} must reload to ${ball.striker}. ${ball.extraRuns} extra.`
    ]);
  }
  if (ball.extraType === "noball") {
    const bat = ball.runsBat > 0 ? ` and ${ball.runsBat} off the bat` : "";
    return pickVariant(ball.seq, [
      `No ball from ${ball.bowler}! Free hit next, ${ball.extraRuns} extra${bat}.`,
      `Overstepped! ${ball.bowler} concedes ${ball.extraRuns} extra${bat} to ${ball.striker}.`,
      `No ball called! ${ball.striker} earns a free hit, ${ball.extraRuns} extra${bat}.`
    ]);
  }
  if (ball.extraType === "bye") {
    return pickVariant(ball.seq, [
      `${ball.extraRuns} bye taken off ${ball.bowler} to ${ball.striker}.`,
      `Sneaked through for ${ball.extraRuns} bye off ${ball.bowler}.`
    ]);
  }
  if (ball.extraType === "legbye") {
    return pickVariant(ball.seq, [
      `${ball.extraRuns} leg bye taken off ${ball.bowler} to ${ball.striker}.`,
      `Deflected for ${ball.extraRuns} leg bye off ${ball.bowler}.`
    ]);
  }
  if (ball.runsBat === 6) {
    return pickVariant(ball.seq, [
      `SIX! ${ball.striker} launches ${ball.bowler} miles over the ropes!`,
      `Huge maximum! ${ball.striker} sends ${ball.bowler} sailing for six!`,
      `Gone all the way! Six brilliant runs for ${ball.striker} off ${ball.bowler}.`,
      `Cracked clean! ${ball.striker} smokes ${ball.bowler} for a massive six!`
    ]);
  }
  if (ball.runsBat === 4) {
    return pickVariant(ball.seq, [
      `FOUR! ${ball.striker} races it to the fence off ${ball.bowler}!`,
      `Crisp boundary! ${ball.striker} takes four runs off ${ball.bowler}.`,
      `Pierced cleanly! Four runs for ${ball.striker} against ${ball.bowler}.`,
      `Sweetly timed by ${ball.striker}, four runs conceded by ${ball.bowler}!`
    ]);
  }
  if (ball.runsBat === 0) {
    return pickVariant(ball.seq, [
      `Dot ball! Tight line from ${ball.bowler} to ${ball.striker}.`,
      `No run there. ${ball.bowler} keeps ${ball.striker} quiet.`,
      `Good discipline from ${ball.bowler}, dot ball to ${ball.striker}.`,
      `Defended solidly by ${ball.striker}; dot ball from ${ball.bowler}.`
    ]);
  }
  if (ball.runsBat === 1) {
    return pickVariant(ball.seq, [
      `Quick single! ${ball.striker} rotates strike off ${ball.bowler}.`,
      `One run taken cleanly by ${ball.striker} off ${ball.bowler}.`,
      `Busy batting from ${ball.striker}, takes a single off ${ball.bowler}.`
    ]);
  }
  return pickVariant(ball.seq, [
    `${ball.striker} hustles back for ${ball.runsBat} runs off ${ball.bowler}.`,
    `Smart running! ${ball.runsBat} runs added by ${ball.striker} off ${ball.bowler}.`,
    `${ball.striker} collects ${ball.runsBat} more runs against ${ball.bowler}.`
  ]);
}

export function validateCommentaryLine(
  rawLine: string,
  ball: BallMessage,
  knownNames: readonly string[] = ALL_PLAYER_NAMES
): boolean {
  const line = rawLine.trim();
  if (!line || /[\r\n]/.test(line)) return false;
  if (line.includes("```") || line.startsWith("{") || line.startsWith("[")) {
    return false;
  }

  const words = line.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > MAX_COMMENTARY_WORDS) return false;

  // Reject any number token not present in this ball's data (allow 0-indexed display over too)
  const allowedNumbers = new Set<string>([
    String(ball.over),
    String(Math.max(0, ball.over - 1)),
    String(ball.ball),
    String(ball.runsBat),
    String(ball.extraRuns),
    String(ball.runsBat + ball.extraRuns)
  ]);
  if (ball.wicket?.runsCompleted !== undefined) {
    allowedNumbers.add(String(ball.wicket.runsCompleted));
  }
  const numbersInLine = line.match(/\d+/g) ?? [];
  for (const num of numbersInLine) {
    if (!allowedNumbers.has(num)) return false;
  }

  // Reject any known player name not participating in this ball
  const allowedNames = new Set<string>([
    ball.striker.toLowerCase(),
    ball.nonStriker.toLowerCase(),
    ball.bowler.toLowerCase()
  ]);
  if (ball.wicket?.playerOut) {
    allowedNames.add(ball.wicket.playerOut.toLowerCase());
  }
  if (ball.wicket?.fielder) {
    allowedNames.add(ball.wicket.fielder.toLowerCase());
  }

  const allowedTokens = new Set<string>();
  for (const name of allowedNames) {
    for (const part of name.split(/\s+/)) {
      if (part.length >= 3) allowedTokens.add(part);
    }
  }

  const lower = line.toLowerCase();
  const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const known of knownNames) {
    const lk = known.toLowerCase();
    if (allowedNames.has(lk)) continue;
    if (lower.includes(lk)) return false;
    for (const part of lk.split(/\s+/)) {
      if (part.length >= 4 && !allowedTokens.has(part)) {
        const re = new RegExp(`\\b${escapeRegex(part)}\\b`, "i");
        if (re.test(lower)) return false;
      }
    }
  }

  return true;
}

export interface BatchResult {
  lines: string[];
  promptTokens?: number;
  completionTokens?: number;
}

export type CommentaryProviderFn = (
  balls: readonly BallMessage[],
  signal: AbortSignal
) => Promise<BatchResult>;

function isRateLimitError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  return (
    ("status" in err && err.status === 429) ||
    ("code" in err && err.code === 429) ||
    (err instanceof Error && /\b429\b|rate.?limit/i.test(err.message))
  );
}

export function createGroqCommentaryProvider(options: {
  apiKey: string;
  model: string;
}): CommentaryProviderFn {
  const client = new Groq({ apiKey: options.apiKey, maxRetries: 0 });
  return async (balls, signal) => {
    const compact = balls.map((b, i) => ({
      i,
      over: `${b.over - 1}.${b.ball}`,
      striker: b.striker,
      bowler: b.bowler,
      runsBat: b.runsBat,
      extraType: b.extraType,
      extraRuns: b.extraRuns,
      wicket: b.wicket
    }));
    const resp = await client.chat.completions.create(
      {
        model: options.model,
        temperature: 0.3,
        max_tokens: 600,
        reasoning_effort: "low",
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'You are a lively TV cricket commentator. Write one punchy, natural broadcast line per delivery (max 15 words), varying verbs and rhythm (pressure on dots, excitement on fours/sixes/wickets, crisp on singles/extras). Use ONLY names, outcomes, and numbers present in that delivery object — never invent shot zones, speeds, crowd reactions, or unmentioned players. Return JSON: {"lines":["..."]}.'
          },
          { role: "user", content: JSON.stringify(compact) }
        ]
      } as Parameters<typeof client.chat.completions.create>[0],
      { signal }
    );
    const body = resp as {
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const parsed = JSON.parse(body.choices?.[0]?.message?.content ?? "{}") as {
      lines?: unknown;
    };
    return {
      lines: Array.isArray(parsed.lines) ? parsed.lines.map(String) : [],
      promptTokens: body.usage?.prompt_tokens,
      completionTokens: body.usage?.completion_tokens
    };
  };
}

export function createGeminiCommentaryProvider(options: {
  apiKey: string;
  model: string;
}): CommentaryProviderFn {
  const ai = new GoogleGenAI({ apiKey: options.apiKey });
  return async (balls, signal) => {
    const compact = balls.map((b, i) => ({
      i,
      over: `${b.over - 1}.${b.ball}`,
      striker: b.striker,
      bowler: b.bowler,
      runsBat: b.runsBat,
      extraType: b.extraType,
      extraRuns: b.extraRuns,
      wicket: b.wicket
    }));
    const resp = await ai.models.generateContent({
      model: options.model,
      contents: `You are a lively TV cricket commentator. Write one punchy, natural broadcast line per delivery (max 15 words), varying phrasing. Use ONLY names, outcomes, and numbers present in each delivery object — never invent shot zones, speeds, crowd reactions, or unmentioned players. Return JSON {"lines":["..."]}: ${JSON.stringify(compact)}`,
      config: {
        responseMimeType: "application/json",
        abortSignal: signal
      }
    });
    const parsed = JSON.parse(resp.text ?? "{}") as { lines?: unknown };
    return {
      lines: Array.isArray(parsed.lines) ? parsed.lines.map(String) : [],
      promptTokens: resp.usageMetadata?.promptTokenCount,
      completionTokens: resp.usageMetadata?.candidatesTokenCount
    };
  };
}

interface ProviderState {
  name: string;
  breaker: CircuitBreaker<[readonly BallMessage[]], BatchResult>;
  backoffUntil: number;
  backoffMs: number;
}

export interface CommentaryRepo {
  loadCachedByHash(matchId: string, limit?: number): Promise<Map<string, string>>;
  save(matchId: string, msg: CommentaryMessage, ballHash: string): Promise<void>;
}

export interface CommentaryServiceOptions {
  groqProvider?: CommentaryProviderFn;
  geminiProvider?: CommentaryProviderFn;
  repo?: CommentaryRepo;
  matchId?: string;
  timeoutMs?: number;
  baseBackoffMs?: number;
  breakerVolumeThreshold?: number;
  breakerResetTimeoutMs?: number;
  onTokens?: (info: {
    provider: string;
    promptTokens?: number;
    completionTokens?: number;
  }) => void;
  onAsyncCommentary?: (msg: CommentaryMessage) => void;
  knownNames?: readonly string[];
  batchFlushMs?: number;
}

export class CommentaryService {
  private readonly cache = new LRUCache<string, string>({
    max: 1000
  });
  private readonly inFlight = new Set<string>();
  private readonly pendingBatch: BallMessage[] = [];
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly batchFlushMs: number;
  private readonly providers: ProviderState[] = [];
  private readonly baseBackoffMs: number;
  private readonly knownNames: readonly string[];
  private readonly repo?: CommentaryRepo;
  private readonly matchId?: string;
  private readonly onTokens?: CommentaryServiceOptions["onTokens"];
  private readonly onAsyncCommentary?: CommentaryServiceOptions["onAsyncCommentary"];

  constructor(options: CommentaryServiceOptions = {}) {
    const timeoutMs = options.timeoutMs ?? 3000;
    this.baseBackoffMs = options.baseBackoffMs ?? 2000;
    this.knownNames = options.knownNames ?? ALL_PLAYER_NAMES;
    this.repo = options.repo;
    this.matchId = options.matchId;
    this.onTokens = options.onTokens;
    this.onAsyncCommentary = options.onAsyncCommentary;
    this.batchFlushMs = options.batchFlushMs ?? 0;

    const addProvider = (name: string, fn?: CommentaryProviderFn) => {
      if (!fn) return;
      const wrapped = async (balls: readonly BallMessage[]): Promise<BatchResult> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          return await fn(balls, controller.signal);
        } finally {
          clearTimeout(timer);
        }
      };
      const breaker = new CircuitBreaker(wrapped, {
        timeout: timeoutMs + 50,
        errorThresholdPercentage: 50,
        volumeThreshold: options.breakerVolumeThreshold ?? 3,
        resetTimeout: options.breakerResetTimeoutMs ?? 30_000
      });
      this.providers.push({
        name,
        breaker,
        backoffUntil: 0,
        backoffMs: this.baseBackoffMs
      });
    };

    // Strict order: Groq -> Gemini -> template
    addProvider("groq", options.groqProvider);
    addProvider("gemini", options.geminiProvider);
  }

  async hydrateCache(matchId = this.matchId): Promise<number> {
    if (!this.repo || !matchId) return 0;
    const entries = await this.repo.loadCachedByHash(matchId);
    for (const [hash, text] of entries.entries()) {
      this.cache.set(hash, text);
    }
    return entries.size;
  }

  getCached(ball: BallMessage): string | undefined {
    return this.cache.get(hashBallData(ball));
  }

  async pregenerateBatch(balls: readonly BallMessage[]): Promise<void> {
    for (let i = 0; i < balls.length; i += BATCH_SIZE) {
      const chunk = balls.slice(i, i + BATCH_SIZE).filter((b) => {
        const h = hashBallData(b);
        return !this.cache.has(h);
      });
      if (chunk.length === 0) continue;
      await this.generateChunk(chunk);
    }
  }

  private async generateChunk(chunk: readonly BallMessage[]): Promise<boolean> {
    for (const provider of this.providers) {
      if (Date.now() < provider.backoffUntil) continue;
      if (provider.breaker.opened) continue;

      try {
        const res = await provider.breaker.fire(chunk);
        provider.backoffMs = this.baseBackoffMs;
        provider.backoffUntil = 0;

        this.onTokens?.({
          provider: provider.name,
          promptTokens: res.promptTokens,
          completionTokens: res.completionTokens
        });
        logger.info(
          {
            provider: provider.name,
            balls: chunk.length,
            promptTokens: res.promptTokens,
            completionTokens: res.completionTokens
          },
          "Generated AI commentary batch"
        );

        let anyValid = false;
        for (let i = 0; i < chunk.length; i += 1) {
          const ball = chunk[i]!;
          const candidate = res.lines[i] ?? "";
          if (validateCommentaryLine(candidate, ball, this.knownNames)) {
            this.cache.set(hashBallData(ball), candidate.trim());
            anyValid = true;
          }
        }
        if (anyValid) return true;
      } catch (err) {
        if (isRateLimitError(err)) {
          provider.backoffUntil = Date.now() + provider.backoffMs;
          provider.backoffMs = Math.min(provider.backoffMs * 2, 60_000);
        }
        logger.warn(
          { provider: provider.name, err: err instanceof Error ? err.message : String(err) },
          "Commentary provider failed; falling back"
        );
      }
    }
    return false;
  }

  // Never blocks the live ball feed: returns cached AI or template synchronously.
  getCommentaryNow(ball: BallMessage): CommentaryMessage {
    const hash = hashBallData(ball);
    const cached = this.cache.get(hash);
    if (cached) {
      const msg: CommentaryMessage = {
        type: "commentary",
        seq: ball.seq,
        cycle: ball.cycle,
        text: cached,
        source: "ai",
        createdAt: new Date().toISOString()
      };
      if (this.repo && this.matchId) {
        void this.repo.save(this.matchId, msg, hash).catch(() => {});
      }
      return msg;
    }

    if (this.providers.length > 0 && !this.inFlight.has(hash)) {
      this.inFlight.add(hash);
      if (this.batchFlushMs > 0) {
        this.pendingBatch.push(ball);
        if (this.pendingBatch.length >= BATCH_SIZE) {
          this.flushPendingBatch();
        } else if (this.batchTimer === null) {
          this.batchTimer = setTimeout(() => this.flushPendingBatch(), this.batchFlushMs);
          this.batchTimer.unref();
        }
      } else {
        this.dispatchChunk([ball]);
      }
    }

    const fallback: CommentaryMessage = {
      type: "commentary",
      seq: ball.seq,
      cycle: ball.cycle,
      text: buildTemplateCommentary(ball),
      source: "template",
      createdAt: new Date().toISOString()
    };
    if (this.repo && this.matchId) {
      void this.repo.save(this.matchId, fallback, hash).catch(() => {});
    }
    return fallback;
  }

  private flushPendingBatch(): void {
    if (this.batchTimer !== null) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    while (this.pendingBatch.length > 0) {
      const chunk = this.pendingBatch.splice(0, BATCH_SIZE);
      this.dispatchChunk(chunk);
    }
  }

  private dispatchChunk(chunk: readonly BallMessage[]): void {
    void this.generateChunk(chunk)
      .then(() => {
        for (const ball of chunk) {
          const hash = hashBallData(ball);
          const updated = this.cache.get(hash);
          if (!updated) continue;
          const msg: CommentaryMessage = {
            type: "commentary",
            seq: ball.seq,
            cycle: ball.cycle,
            text: updated,
            source: "ai",
            createdAt: new Date().toISOString()
          };
          if (this.repo && this.matchId) {
            void this.repo.save(this.matchId, msg, hash).catch(() => {});
          }
          this.onAsyncCommentary?.(msg);
        }
      })
      .finally(() => {
        for (const ball of chunk) {
          this.inFlight.delete(hashBallData(ball));
        }
      });
  }
}
