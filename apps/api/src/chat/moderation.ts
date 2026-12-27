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

const HOMOGLYPH_MAP: Record<string, string> = {
  "\u0430": "a", // Cyrillic a
  "\u0435": "e", // Cyrillic e
  "\u043E": "o", // Cyrillic o
  "\u0440": "p", // Cyrillic p
  "\u0441": "c", // Cyrillic c
  "\u0443": "y", // Cyrillic y
  "\u0445": "x", // Cyrillic x
  "\u0456": "i", // Cyrillic i
  "\u0455": "s", // Cyrillic s
  "\u03B1": "a", // Greek alpha
  "\u03B5": "e", // Greek epsilon
  "\u03BF": "o", // Greek omicron
  "\u03C1": "p", // Greek rho
  "\u03B9": "i"  // Greek iota
};

export function normalizeModerationText(input: string): string {
  const folded = input
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[\u0430\u0435\u043E\u0440\u0441\u0443\u0445\u0456\u0455\u03B1\u03B5\u03BF\u03C1\u03B9]/g, (ch) => HOMOGLYPH_MAP[ch] ?? ch)
    .replace(/!+(?=\s|$)/g, "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[@401!|3$57]/g, (ch) => LEET_MAP[ch] ?? ch)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Collapse 3+ repeated characters (e.g., "fuuuuuck" -> "fuck", "chuttttiya" -> "chutiya")
  return folded.replace(/([a-z])\1{2,}/g, "$1");
}

function collapseDoubleLetters(input: string): string {
  return input.replace(/([a-z])\1+/g, "$1");
}

const SEVERE_HARM_RE = /\b(go\s+die|kill\s+yourself|kys)\b/i;

export function checkLocalModeration(rawText: string): {
  blocked: boolean;
  reason?: string;
} {
  if (obscenityMatcher.hasMatch(rawText)) {
    return { blocked: true, reason: "obscenity" };
  }

  const normalized = normalizeModerationText(rawText);
  if (SEVERE_HARM_RE.test(normalized)) {
    return { blocked: true, reason: "self_harm_or_threat" };
  }
  if (obscenityMatcher.hasMatch(normalized)) {
    return { blocked: true, reason: "obscenity_normalized" };
  }

  // Match whole words; join only runs of single letters ("c h u t i y a", "m c"),
  // never neighbouring words, so "over and in" is not read as abuse.
  const tokens = normalized.split(" ").filter(Boolean);
  const spacedAll = (normalized.match(/\b[a-z](?: [a-z]\b)+/g) ?? []).map((run) =>
    run.replace(/ /g, "")
  );
  const spacedLong = spacedAll.filter((word) => word.length >= 3);
  if (spacedLong.some((word) => obscenityMatcher.hasMatch(word))) {
    return { blocked: true, reason: "obscenity_spaced" };
  }

  for (const word of [...tokens, ...spacedAll]) {
    for (const term of HINGLISH_BLOCKLIST) {
      const hit = TOKEN_ONLY_TERMS.has(term)
        ? word === term
        : term.length >= 6
          ? word.startsWith(term) ||
            collapseDoubleLetters(word) === collapseDoubleLetters(term)
          : word === term ||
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
  const client = new Groq({ apiKey: options.apiKey, maxRetries: 0 });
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
              'Classify whether a cricket fan chat message contains threats, wishes of death, self-harm encouragement, hate speech, slurs, harassment, or severe profanity. Idioms like "Kohli killed it" or normal sports banter are SAFE. Respond strictly as JSON: {"flagged": boolean}.'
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
