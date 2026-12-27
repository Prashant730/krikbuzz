import {
  LeaderboardResponseSchema,
  MatchesResponseSchema,
  type LeaderboardEntry
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";
import { Leaders, Notice } from "@/ui/KrikbuzzUI";
import { connectionMessage } from "@/ui/mappers";

interface LeadersPageProps {
  connectionStatus?: ConnectionState;
}

export function LeadersPage({ connectionStatus }: LeadersPageProps) {
  const status = useOnlineStatus(connectionStatus);
  const connText = connectionMessage(status);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      const current = matches[0];
      if (!current) {
        setEntries([]);
        return;
      }
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(current.id)}/leaderboard`,
        { signal }
      );
      const parsed = LeaderboardResponseSchema.parse(raw);
      setEntries(parsed.entries);
    } catch (err) {
      if (signal?.aborted) return;
      setError(formatHttpError(err, "Could not load leaderboard."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadLeaderboard(controller.signal);
    return () => controller.abort();
  }, [loadLeaderboard]);

  return (
    <div className="kb-col kb-narrow">
      {connText && <Notice text={connText} />}

      {loading && (
        <>
          <h1>Leaderboard</h1>
          <Notice text="Loading leaderboard…" />
        </>
      )}

      {!loading && error && (
        <>
          <h1>Leaderboard</h1>
          <Notice text={error} role="alert" onRetry={() => void loadLeaderboard()} />
        </>
      )}

      {!loading && !error && (
        <Leaders
          rows={entries.map((entry) => ({
            name: entry.name,
            points: entry.points
          }))}
        />
      )}
    </div>
  );
}
