import {
  formatOvers,
  type MatchState,
  type SummaryWsMessage
} from "@krikbuzz/shared";
import Groq from "groq-sdk";
import { isUniqueConstraintError } from "../routes/auth.js";

export interface SummaryRepo {
  find(
    matchId: string,
    cycle: number,
    innings: 1 | 2
  ): Promise<SummaryWsMessage | null>;
  findByContent?(
    matchId: string,
    innings: 1 | 2,
    highlights: readonly [string, string, string]
  ): Promise<Pick<SummaryWsMessage, "text" | "source"> | null>;
  save(summary: SummaryWsMessage): Promise<SummaryWsMessage>;
}

export type SummaryAiPhraser = (
  highlights: readonly [string, string, string],
  headline: string,
  signal: AbortSignal
) => Promise<string>;

export function extractInningsHighlights(
  state: MatchState,
  innings: 1 | 2
): {
  headline: string;
  highlights: [string, string, string];
} {
  const snap =
    innings === 1 && state.innings1Summary
      ? state.innings1Summary
      : {
          team: state.battingTeam.name,
          runs: state.runs,
          wickets: state.wickets,
          legalBalls: state.legalBalls,
          batters: state.batters,
          bowlers: state.bowlers,
          overRecords: state.overRecords
        };

  const batters = Object.values(snap.batters).sort(
    (a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced || a.name.localeCompare(b.name)
  );
  const topBatter = batters[0];
  const topScoreLine = topBatter
    ? `Top score: ${topBatter.name} ${topBatter.runs} (${topBatter.ballsFaced}b)`
    : "Top score: No batting data";

  const bowlers = Object.values(snap.bowlers).sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded || a.name.localeCompare(b.name)
  );
  const bestBowler = bowlers[0];
  const bestBowlLine =
    bestBowler && bestBowler.wickets > 0
      ? `Best bowling: ${bestBowler.name} ${bestBowler.wickets}/${bestBowler.runsConceded} (${formatOvers(bestBowler.legalBalls)} ov)`
      : "Best bowling: No wickets taken";

  const overs = [...snap.overRecords].sort(
    (a, b) => b.runs - a.runs || a.over - b.over
  );
  const biggestOver = overs[0];
  const bigOverLine = biggestOver
    ? `Biggest over: Over ${biggestOver.over} (${biggestOver.runs} runs)`
    : "Biggest over: None completed";

  const suffix =
    innings === 2 && state.result ? ` — ${state.result}` : "";
  const headline = `${snap.team} ${snap.runs}/${snap.wickets} (${formatOvers(snap.legalBalls)} ov)${suffix}`;

  return {
    headline,
    highlights: [topScoreLine, bestBowlLine, bigOverLine]
  };
}

export function buildTemplateSummary(
  headline: string,
  highlights: readonly [string, string, string]
): string {
  return `${headline}. ${highlights[0]}; ${highlights[1]}; ${highlights[2]}.`;
}

export function createGroqSummaryPhraser(options: {
  apiKey: string;
  model: string;
}): SummaryAiPhraser {
  const client = new Groq({ apiKey: options.apiKey, maxRetries: 0 });
  return async (highlights, headline, signal) => {
    const resp = await client.chat.completions.create(
      {
        model: options.model,
        temperature: 0.3,
        max_tokens: 600,
        ...(options.model.includes("gpt-oss") ? { reasoning_effort: "low" as const } : {}),
        messages: [
          {
            role: "system",
            content:
              "Rewrite the provided innings headline and 3 highlights into one concise 1-2 sentence cricket summary (max 50 words). Do not invent any new stats or names."
          },
          {
            role: "user",
            content: JSON.stringify({ headline, highlights })
          }
        ]
      },
      { signal }
    );
    return (resp.choices[0]?.message?.content ?? "").trim();
  };
}

export class SummaryService {
  private readonly repo: SummaryRepo;
  private readonly aiPhraser?: SummaryAiPhraser;
  private readonly timeoutMs: number;
  private readonly onSummary?: (summary: SummaryWsMessage) => void;
  private readonly inFlight = new Map<string, Promise<SummaryWsMessage>>();

  constructor(options: {
    repo: SummaryRepo;
    aiPhraser?: SummaryAiPhraser;
    timeoutMs?: number;
    onSummary?: (summary: SummaryWsMessage) => void;
  }) {
    this.repo = options.repo;
    this.aiPhraser = options.aiPhraser;
    this.timeoutMs = options.timeoutMs ?? 3000;
    this.onSummary = options.onSummary;
  }

  async generateOnce(
    matchId: string,
    state: MatchState,
    innings: 1 | 2
  ): Promise<SummaryWsMessage> {
    const key = `${matchId}:${state.cycle}:${innings}`;
    const inflight = this.inFlight.get(key);
    if (inflight) return inflight;

    const task = this.runGenerate(matchId, state, innings).finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, task);
    return task;
  }

  private async runGenerate(
    matchId: string,
    state: MatchState,
    innings: 1 | 2
  ): Promise<SummaryWsMessage> {
    const existing = await this.repo.find(matchId, state.cycle, innings);
    if (existing) return existing;

    const { headline, highlights } = extractInningsHighlights(state, innings);
    let text = buildTemplateSummary(headline, highlights);
    let source: "ai" | "template" = "template";

    const cachedByContent = this.repo.findByContent
      ? await this.repo.findByContent(matchId, innings, highlights)
      : null;

    if (cachedByContent && cachedByContent.source === "ai") {
      text = cachedByContent.text;
      source = cachedByContent.source;
    } else if (this.aiPhraser) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const candidate = (
          await this.aiPhraser(highlights, headline, controller.signal)
        ).trim();
        const words = candidate.split(/\s+/).filter(Boolean);
        if (candidate && words.length <= 50) {
          text = candidate;
          source = "ai";
        }
      } catch {
        // Fallback silently to deterministic template
      } finally {
        clearTimeout(timer);
      }
    }

    const candidateSummary: SummaryWsMessage = {
      type: "summary",
      matchId,
      cycle: state.cycle,
      innings,
      highlights,
      text,
      source,
      createdAt: new Date().toISOString()
    };

    try {
      const saved = await this.repo.save(candidateSummary);
      this.onSummary?.(saved);
      return saved;
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        const raceWinner = await this.repo.find(matchId, state.cycle, innings);
        if (raceWinner) return raceWinner;
      }
      throw err;
    }
  }
}
