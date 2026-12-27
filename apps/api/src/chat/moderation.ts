import Groq from "groq-sdk";
import { LRUCache } from "lru-cache";
import {
  englishDataset,
  englishRecommendedTransformers,
  RegExpMatcher
} from "obscenity";

const obscenityMatcher = new RegExpMatcher({
  ...englishDataset.build(),
  ...englishRecommendedTransformers
});

// Focused Hinglish abuse stems (checked on normalised tokens and collapsed spacing)
const HINGLISH_BLOCKLIST: readonly string[] = [
  "madarchod",
  "behenchod",
  "bhenchod",
  "bhosdike",
  "bhosdi",
  "chutiya",
  "chutiye",
  "gandu",
  "harami",
  "haramkhor",
  "kamina",
  "kamine",
  "randi",
  "saala",
  "kutte",
  "kutta",
  "suar",
  "mc",
  "bc",
  "bkl"
];

// Single-word short abbreviations must match as standalone tokens to avoid false positives
const TOKEN_ONLY_TERMS = new Set(["mc", "bc", "bkl"]);

const LEET_MAP: Record<string, string> = {
  "@": "a",
  "4": "a",
  "0": "o",
  "1": "i",
  "!": "i",
  "|": "i",
  "3": "e",
  "$": "s",
  "5": "s",
  "7": "t"
};

export function normalizeModerationText(input: string): string {
  const lowered = input
    .toLowerCase()
    .replace(/!+(?=\s|$)/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[@401!|3$57]/g, (ch) => LEET_MAP[ch] ?? ch)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Collapse 3+ repeated characters (e.g., "fuuuuuck" -> "fuck", "chuttttiya" -> "chutiya")
  return lowered.replace(/([a-z])\1{2,}/g, "$1");
}

function collapseDoubleLetters(input: string): string {
  return input.replace(/([a-z])\1+/g, "$1");
}

export function checkLocalModeration(rawText: string): {
  blocked: boolean;
  reason?: string;
} {
  if (obscenityMatcher.hasMatch(rawText)) {
    return { blocked: true, reason: "obscenity" };
  }

  const normalized = normalizeModerationText(rawText);
  if (obscenityMatcher.hasMatch(normalized)) {
    return { blocked: true, reason: "obscenity_normalized" };
  }

  // Match whole words; join only runs of single letters ("c h u t i y a"),
  // never neighbouring words, so "over and in" is not read as abuse.
  const tokens = normalized.split(" ").filter(Boolean);
  const spaced = (normalized.match(/\b[a-z](?: [a-z]\b){2,}/g) ?? []).map((run) =>
    run.replace(/ /g, "")
  );
  if (spaced.some((word) => obscenityMatcher.hasMatch(word))) {
    return { blocked: true, reason: "obscenity_spaced" };
  }

  for (const word of [...tokens, ...spaced]) {
    for (const term of HINGLISH_BLOCKLIST) {
      const hit = TOKEN_ONLY_TERMS.has(term)
        ? word === term
        : word.startsWith(term) ||
          collapseDoubleLetters(word) === collapseDoubleLetters(term);
      if (hit) return { blocked: true, reason: `hinglish:${term}` };
    }
  }

  return { blocked: false };
}

export type AiModerationClassifier = (
  text: string,
  signal: AbortSignal
) => Promise<boolean>;

export function createGroqModerationClassifier(options: {
  apiKey: string;
  model: string;
}): AiModerationClassifier {
  const client = new Groq({ apiKey: options.apiKey });
  return async (text, signal) => {
    const completion = await client.chat.completions.create(
      {
        model: options.model,
        temperature: 0,
        max_tokens: 512,
        ...(options.model.includes("gpt-oss") ? { reasoning_effort: "low" as const } : {}),
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Classify whether a cricket fan chat message contains hate speech, slurs, harassment, or severe profanity. Idioms like "Kohli killed it" or sports banter are SAFE. Respond strictly as JSON: {"flagged": boolean}.'
          },
          { role: "user", content: text }
        ]
      },
      { signal }
    );
    const content = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(content) as { flagged?: unknown };
    return parsed.flagged === true;
  };
}

export class ChatModerator {
  private readonly cache = new LRUCache<string, boolean>({
    max: 5000,
    ttl: 1000 * 60 * 30
  });
  private readonly aiClassifier?: AiModerationClassifier;
  private readonly timeoutMs: number;

  constructor(options: {
    aiClassifier?: AiModerationClassifier;
    timeoutMs?: number;
  } = {}) {
    this.aiClassifier = options.aiClassifier;
    this.timeoutMs = options.timeoutMs ?? 3000;
  }

  async moderate(rawText: string): Promise<{ allowed: boolean; source: "local" | "cache" | "ai" | "local_fallback" }> {
    // 1. Local normalisation + obscenity + Hinglish check
    const local = checkLocalModeration(rawText);
    if (local.blocked) {
      return { allowed: false, source: "local" };
    }

    const key = normalizeModerationText(rawText);

    // 2. Cache check
    const cached = this.cache.get(key);
    if (cached !== undefined) {
      return { allowed: !cached, source: "cache" };
    }

    // 3. Optional Groq AI check with strict timeout; fallback to local decision on failure
    if (!this.aiClassifier) {
      this.cache.set(key, false);
      return { allowed: true, source: "local" };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const flagged = await this.aiClassifier(rawText, controller.signal);
      this.cache.set(key, flagged);
      return { allowed: !flagged, source: "ai" };
    } catch {
      // AI down or timed out -> local filter already passed, so allow
      return { allowed: true, source: "local_fallback" };
    } finally {
      clearTimeout(timer);
    }
  }
}
