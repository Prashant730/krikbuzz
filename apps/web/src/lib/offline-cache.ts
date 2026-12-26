import type { MatchSummary } from "@krikbuzz/shared";

const STORAGE_KEY = "krikbuzz-offline-scorecard";

export interface CachedScorecard {
  match: MatchSummary;
  savedAt: string;
}

export function saveScorecardSnapshot(match: MatchSummary): void {
  try {
    const payload: CachedScorecard = {
      match,
      savedAt: new Date().toISOString()
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function loadScorecardSnapshot(): CachedScorecard | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedScorecard>;
    if (!parsed.match || typeof parsed.savedAt !== "string") return null;
    return { match: parsed.match, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}
