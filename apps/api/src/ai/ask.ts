import {
  ALL_CATALOG_PLAYERS,
  calculateRequiredRunRate,
  calculateRunRate,
  formatOvers,
  type MatchState
} from "@krikbuzz/shared";
import Groq from "groq-sdk";
import { z } from "zod";

export const AskIntentSchema = z.enum([
  "score",
  "run_rate",
  "target",
  "required_rate",
  "top_scorer",
  "top_wicket_taker",
  "batter",
  "bowler",
  "fours",
  "sixes",
  "extras",
  "last_over",
  "last_wicket",
  "partnership",
  "unsupported"
]);
export type AskIntent = z.infer<typeof AskIntentSchema>;

export const AskClassificationSchema = z.object({
  intent: AskIntentSchema,
  player: z.string().nullable().optional()
});
export type AskClassification = z.infer<typeof AskClassificationSchema>;

export type AskLlmClassifier = (
  question: string,
  signal: AbortSignal
) => Promise<unknown>;

const REFUSAL_ANSWER =
  "I can only answer factual questions about the current match state.";

const PROMPT_INJECTION_RE =
  /\b(ignore\s+(all\s+|previous\s+|above\s+)?instructions|system\s+prompt|jailbreak|reveal\s+prompt|act\s+as|developer\s+mode|forget\s+everything)\b/i;

const PREDICTION_OR_OPINION_RE =
  /\b(who\s+will\s+win|going\s+to\s+win|predict|bet|odds|fantasy|should\s+i|why\s+did\s+he|who\s+is\s+better)\b/i;

const ALL_PLAYERS: readonly string[] = ALL_CATALOG_PLAYERS;

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function findMentionedPlayer(
  question: string,
  players: readonly string[] = ALL_PLAYERS
): string | null {
  const lower = question.toLowerCase();
  for (const full of players) {
    if (lower.includes(full.toLowerCase())) return full;
  }
  const tokenHits = new Map<string, string[]>();
  for (const full of players) {
    for (const part of full.toLowerCase().split(/\s+/)) {
      if (part.length < 3) continue;
      const list = tokenHits.get(part) ?? [];
      list.push(full);
      tokenHits.set(part, list);
    }
  }
  for (const [token, matches] of tokenHits.entries()) {
    if (
      matches.length === 1 &&
      new RegExp(`\\b${escapeRegex(token)}\\b`, "i").test(lower)
    ) {
      return matches[0]!;
    }
  }
  return null;
}

function formatNameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

export function classifyByKeywords(
  question: string,
  players: readonly string[] = ALL_PLAYERS
): AskClassification | null {
  const q = question.toLowerCase();

  if (PROMPT_INJECTION_RE.test(q) || PREDICTION_OR_OPINION_RE.test(q)) {
    return { intent: "unsupported", player: null };
  }

  const player = findMentionedPlayer(q, players);

  if (/\b(required|rrr|req\.?\s*rate|need\s+per\s+over)\b/.test(q)) {
    return { intent: "required_rate", player: null };
  }
  if (/\b(run\s*rate|crr|scoring\s*rate)\b/.test(q)) {
    return { intent: "run_rate", player: null };
  }
  if (/\btarget\b/.test(q)) {
    return { intent: "target", player: null };
  }
  if (
    /\b(top\s+scorer|top\s+run|highest\s+scorer|highest\s+runs?|scored\s+the\s+highest|scored\s+the\s+most|leading\s+run|most\s+runs?)\b/.test(
      q
    )
  ) {
    return { intent: "top_scorer", player: null };
  }
  if (
    /\b(top\s+wicket|most\s+wickets?|most\s+wkts?|highest\s+wicket|taken\s+the\s+most\s+wickets?|leading\s+wicket|best\s+bowler)\b/.test(
      q
    )
  ) {
    return { intent: "top_wicket_taker", player: null };
  }
  if (/\b(last\s+wicket|recent\s+wicket|who\s+got\s+out)\b/.test(q)) {
    return { intent: "last_wicket", player: null };
  }
  if (/\b(last\s+over|previous\s+over)\b/.test(q)) {
    return { intent: "last_over", player: null };
  }
  if (/\bpartnership\b/.test(q)) {
    return { intent: "partnership", player: null };
  }
  if (/\b(extras?|wides?|no[\s-]?balls?|leg\s*byes?|byes?)\b/.test(q)) {
    return { intent: "extras", player: null };
  }
  if (/\b(sixes|sixs|6s|maximums?)\b/.test(q)) {
    return player ? { intent: "batter", player } : { intent: "sixes", player: null };
  }
  if (/\b(fours|4s|boundaries)\b/.test(q)) {
    return player ? { intent: "batter", player } : { intent: "fours", player: null };
  }

  if (player) {
    if (/\b(bowl|bowling|wickets?|economy|conceded|overs?)\b/.test(q)) {
      return { intent: "bowler", player };
    }
    return { intent: "batter", player };
  }

  if (/\b(who\s+is\s+batting|at\s+the\s+crease|on\s+strike)\b/.test(q)) {
    return { intent: "batter", player: null };
  }
  if (/\b(batter|batsman|batting)\b/.test(q)) {
    return { intent: "batter", player: null };
  }
  if (/\b(who\s+is\s+bowling|bowler|bowling)\b/.test(q)) {
    return { intent: "bowler", player: null };
  }
  if (/\b(score|runs?|wickets?|overs?|balls?\s+left|balls?\s+remaining)\b/.test(q)) {
    return { intent: "score", player: null };
  }

  return null;
}

export function createGroqAskClassifier(options: {
  apiKey: string;
  model: string;
}): AskLlmClassifier {
  const client = new Groq({ apiKey: options.apiKey, maxRetries: 0 });
  return async (question, signal) => {
    const resp = await client.chat.completions.create(
      {
        model: options.model,
        temperature: 0,
        max_tokens: 600,
        ...(options.model.includes("gpt-oss") ? { reasoning_effort: "low" as const } : {}),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Classify the cricket question strictly into JSON {"intent": one of ["score","run_rate","target","required_rate","top_scorer","top_wicket_taker","batter","bowler","fours","sixes","extras","last_over","last_wicket","partnership","unsupported"], "player": string|null}. Do NOT answer the question or compute stats.'
          },
          { role: "user", content: question }
        ]
      },
      { signal }
    );
    return JSON.parse(resp.choices[0]?.message?.content ?? "{}") as unknown;
  };
}

function getAllBatterStats(state: MatchState) {
  return Object.values(state.batters);
}

function getAllBowlerStats(state: MatchState) {
  return Object.values(state.bowlers);
}

export function computeAskAnswer(
  state: MatchState | null,
  classification: AskClassification
): { answer: string; intent: AskIntent } {
  if (classification.intent === "unsupported") {
    return { answer: REFUSAL_ANSWER, intent: "unsupported" };
  }
  if (!state || state.lastSeq === 0) {
    return {
      answer: "No match data is available yet for the current cycle.",
      intent: classification.intent
    };
  }

  const maxBalls = state.oversPerInnings * 6;
  const overs = formatOvers(state.legalBalls);

  switch (classification.intent) {
    case "score":
      return {
        intent: "score",
        answer: `${state.battingTeam.name} are ${state.runs}/${state.wickets} in ${overs} overs.`
      };

    case "run_rate": {
      const rr = calculateRunRate(state.runs, state.legalBalls);
      return {
        intent: "run_rate",
        answer: `Current run rate is ${rr.toFixed(2)} runs per over.`
      };
    }

    case "target":
      return {
        intent: "target",
        answer:
          state.target !== null
            ? `The target is ${state.target} runs.`
            : "No target has been set yet in the first innings."
      };

    case "required_rate": {
      const rrr = calculateRequiredRunRate(
        state.target,
        state.runs,
        state.legalBalls,
        maxBalls
      );
      return {
        intent: "required_rate",
        answer:
          rrr !== null
            ? `Required run rate is ${rrr.toFixed(2)} runs per over.`
            : "Required run rate is not available in the first innings."
      };
    }

    case "top_scorer": {
      const batters = getAllBatterStats(state);
      if (batters.length === 0) {
        return { intent: "top_scorer", answer: "No batting data yet." };
      }
      const maxRuns = Math.max(...batters.map((b) => b.runs));
      if (maxRuns === 0) {
        return { intent: "top_scorer", answer: "No runs scored yet." };
      }
      const leaders = batters
        .filter((b) => b.runs === maxRuns)
        .sort((a, b) => a.name.localeCompare(b.name));
      if (leaders.length > 1) {
        return {
          intent: "top_scorer",
          answer: `Top scorer is tied between ${formatNameList(leaders.map((l) => l.name))} with ${maxRuns} run${maxRuns === 1 ? "" : "s"} each.`
        };
      }
      const top = leaders[0]!;
      return {
        intent: "top_scorer",
        answer: `Top scorer is ${top.name} with ${top.runs} run${top.runs === 1 ? "" : "s"} (${top.ballsFaced} balls).`
      };
    }

    case "top_wicket_taker": {
      const bowlers = getAllBowlerStats(state);
      if (bowlers.length === 0) {
        return { intent: "top_wicket_taker", answer: "No bowling data yet." };
      }
      const maxWickets = Math.max(...bowlers.map((b) => b.wickets));
      if (maxWickets === 0) {
        return {
          intent: "top_wicket_taker",
          answer: "No wickets taken yet in this innings."
        };
      }
      const leaders = bowlers
        .filter((b) => b.wickets === maxWickets)
        .sort((a, b) => a.name.localeCompare(b.name));
      if (leaders.length > 1) {
        return {
          intent: "top_wicket_taker",
          answer: `Top wicket taker is tied between ${formatNameList(leaders.map((l) => l.name))} with ${maxWickets} wicket${maxWickets === 1 ? "" : "s"} each.`
        };
      }
      const top = leaders[0]!;
      return {
        intent: "top_wicket_taker",
        answer: `Top wicket taker is ${top.name} with ${top.wickets} wicket${top.wickets === 1 ? "" : "s"} for ${top.runsConceded} runs.`
      };
    }

    case "batter": {
      const requested = classification.player?.trim() || null;
      if (!requested) {
        return {
          intent: "batter",
          answer: "Please specify a batter name from the current match."
        };
      }
      const entry = Object.values(state.batters).find((b) =>
        b.name.toLowerCase().includes(requested.toLowerCase())
      );
      if (!entry) {
        return {
          intent: "batter",
          answer: `No batting data found for ${requested} in this innings.`
        };
      }
      return {
        intent: "batter",
        answer: `${entry.name}: ${entry.runs} runs off ${entry.ballsFaced} balls (${entry.fours} fours, ${entry.sixes} sixes, ${entry.isOut ? `out ${entry.dismissal ?? ""}`.trim() : "not out"}).`
      };
    }

    case "bowler": {
      const requested = classification.player?.trim() || null;
      if (!requested) {
        return {
          intent: "bowler",
          answer: "Please specify a bowler name from the current match."
        };
      }
      const entry = Object.values(state.bowlers).find((b) =>
        b.name.toLowerCase().includes(requested.toLowerCase())
      );
      if (!entry) {
        return {
          intent: "bowler",
          answer: `No bowling data found for ${requested} in this innings.`
        };
      }
      return {
        intent: "bowler",
        answer: `${entry.name}: ${entry.wickets}/${entry.runsConceded} in ${formatOvers(entry.legalBalls)} overs (${entry.wides} wides, ${entry.noBalls} no-balls).`
      };
    }

    case "fours":
      return {
        intent: "fours",
        answer: `${state.battingTeam.name} have hit ${state.fours} four${state.fours === 1 ? "" : "s"} in this innings.`
      };

    case "sixes":
      return {
        intent: "sixes",
        answer: `${state.battingTeam.name} have hit ${state.sixes} six${state.sixes === 1 ? "" : "es"} in this innings.`
      };

    case "extras": {
      const total =
        state.extras.wide +
        state.extras.noball +
        state.extras.bye +
        state.extras.legbye;
      return {
        intent: "extras",
        answer: `Extras total ${total} (wides: ${state.extras.wide}, no-balls: ${state.extras.noball}, byes: ${state.extras.bye}, leg byes: ${state.extras.legbye}).`
      };
    }

    case "last_over": {
      const completed = [...state.overRecords]
        .filter((r) => r.legalBalls >= 6)
        .sort((a, b) => b.over - a.over);
      const last = completed[0];
      if (!last) {
        return {
          intent: "last_over",
          answer: "No over has been completed yet in this innings."
        };
      }
      return {
        intent: "last_over",
        answer: `Last completed over (over ${last.over}) bowled by ${last.bowler}: ${last.runs} run${last.runs === 1 ? "" : "s"}, ${last.wickets} wicket${last.wickets === 1 ? "" : "s"}.`
      };
    }

    case "last_wicket": {
      const lw = state.lastWicket;
      if (!lw) {
        return {
          intent: "last_wicket",
          answer: "No wickets have fallen yet in this innings."
        };
      }
      return {
        intent: "last_wicket",
        answer: `Last wicket: ${lw.playerOut} (${lw.kind.replace("_", " ")}) off ${lw.bowler} at ${lw.runs}/${lw.wickets} (${lw.over - 1}.${lw.ball}).`
      };
    }

    case "partnership": {
      const [b1, b2] = state.partnership.batters;
      return {
        intent: "partnership",
        answer: `Current partnership between ${b1} and ${b2}: ${state.partnership.runs} run${state.partnership.runs === 1 ? "" : "s"} off ${state.partnership.balls} ball${state.partnership.balls === 1 ? "" : "s"}.`
      };
    }
  }
}

export class AskService {
  private readonly llmClassifier?: AskLlmClassifier;
  private readonly timeoutMs: number;

  constructor(options: {
    llmClassifier?: AskLlmClassifier;
    timeoutMs?: number;
  } = {}) {
    this.llmClassifier = options.llmClassifier;
    this.timeoutMs = options.timeoutMs ?? 3000;
  }

  async answer(
    state: MatchState | null,
    question: string
  ): Promise<{ answer: string; intent: AskIntent }> {
    const players = state
      ? [...state.teamA.players, ...state.teamB.players]
      : ALL_PLAYERS;
    const keywordMatch = classifyByKeywords(question, players);
    if (keywordMatch) {
      return computeAskAnswer(state, keywordMatch);
    }

    if (!this.llmClassifier) {
      return { answer: REFUSAL_ANSWER, intent: "unsupported" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const raw = await this.llmClassifier(question, controller.signal);
      const parsed = AskClassificationSchema.safeParse(raw);
      if (!parsed.success) {
        return { answer: REFUSAL_ANSWER, intent: "unsupported" };
      }
      return computeAskAnswer(state, parsed.data);
    } catch {
      return { answer: REFUSAL_ANSWER, intent: "unsupported" };
    } finally {
      clearTimeout(timer);
    }
  }
}
