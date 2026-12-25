import {
  LeaderboardResponseSchema,
  MatchesResponseSchema,
  type LeaderboardEntry
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";

interface LeadersPageProps {
  connectionStatus?: ConnectionState;
}

export function LeadersPage({ connectionStatus }: LeadersPageProps) {
  const status = useOnlineStatus(connectionStatus);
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
    <section aria-labelledby="leaders-heading" className="space-y-4">
      <div className="space-y-1">
        <h1 id="leaders-heading" className="text-xl font-bold tracking-tight">
          Leaderboard
        </h1>
        <p className="text-sm text-muted-foreground">
          Cumulative prediction points across all match cycles.
        </p>
      </div>

      <ConnectionBanner status={status} />

      {loading && (
        <Card aria-label="Loading leaderboard">
          <CardContent className="space-y-3 p-4">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-9 animate-pulse rounded bg-muted"
              />
            ))}
          </CardContent>
        </Card>
      )}

      {!loading && error && (
        <Card>
          <CardContent className="space-y-3 p-4" role="alert">
            <p className="text-sm text-destructive">{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadLeaderboard()}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && !error && entries.length === 0 && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            No scored predictions yet. Be the first on the board!
          </CardContent>
        </Card>
      )}

      {!loading && !error && entries.length > 0 && (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Fan prediction leaderboard ranked by points
              </caption>
              <thead className="border-b border-border bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Fan
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    Exact
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    Adj
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right font-medium"
                  >
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {entries.map((entry) => (
                  <tr key={entry.userId}>
                    <td className="px-3 py-2.5 font-semibold tabular-nums">
                      {entry.rank}
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2.5 font-medium">
                      {entry.name}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {entry.exactHits}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {entry.adjacentHits}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-primary">
                      {entry.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
