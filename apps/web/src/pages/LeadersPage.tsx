import {
  LeaderboardResponseSchema,
  MatchesResponseSchema,
  type LeaderboardEntry
} from "@krikbuzz/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveMatch } from "@/hooks/useLiveMatch";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";
import { Leaders, Notice } from "@/ui/KrikbuzzUI";
import { connectionMessage } from "@/ui/mappers";

interface LeadersPageProps {
  connectionStatus?: ConnectionState;
  enableSocket?: boolean;
}

export function LeadersPage({
  connectionStatus,
  enableSocket = true
}: LeadersPageProps) {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const wsUpdatedRef = useRef(false);

  const handleLeaderboard = useCallback((next: LeaderboardEntry[]) => {
    wsUpdatedRef.current = true;
    setEntries(next);
  }, []);

  const { connectionStatus: liveStatus } = useLiveMatch({
    enableSocket,
    onLeaderboard: handleLeaderboard
  });

  const status = useOnlineStatus(
    connectionStatus ?? (liveStatus === "reconnecting" ? "reconnecting" : undefined)
  );
  const connText = connectionMessage(status);

  const loadLeaderboard = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    wsUpdatedRef.current = false;
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      const current = matches[0];
      if (!current) {
        if (!wsUpdatedRef.current) setEntries([]);
        return;
      }
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(current.id)}/leaderboard`,
        { signal }
      );
      const parsed = LeaderboardResponseSchema.parse(raw);
      if (!wsUpdatedRef.current) {
        setEntries(parsed.entries);
      }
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
