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
import { cn } from "@/lib/utils";

interface LeadersPageProps {
  connectionStatus?: ConnectionState;
}

const PODIUM_SURFACES = [
  "bg-[var(--lime)] text-[#16121f]",
  "bg-[var(--soft-pink)] text-[#16121f]",
  "bg-[var(--lilac)] text-[#16121f]"
] as const;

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

  const topThree = entries.slice(0, 3);
  const rest = entries.slice(3);

  return (
    <section aria-labelledby="leaders-heading" className="space-y-5">
      <div className="space-y-1">
        <h1
          id="leaders-heading"
          className="text-2xl font-black lowercase tracking-tight sm:text-3xl"
        >
          Leaderboard
        </h1>
        <p className="text-sm font-medium text-muted-foreground">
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
                className="h-10 animate-pulse rounded-full bg-muted"
              />
            ))}
          </CardContent>
        </Card>
      )}

      {!loading && error && (
        <Card>
          <CardContent className="space-y-3 p-4" role="alert">
            <p className="text-sm font-bold text-foreground">{error}</p>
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
        <Card className="bg-[var(--lilac-surface)]">
          <CardContent className="p-6 text-center text-sm font-bold text-foreground">
            No scored predictions yet. Be the first on the board!
          </CardContent>
        </Card>
      )}

      {!loading && !error && topThree.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {topThree.map((entry, idx) => (
            <article
              key={entry.userId}
              className={cn(
                "flex flex-col justify-between gap-4 rounded-2xl border-2 border-[#16121f] p-4 neo-card",
                PODIUM_SURFACES[idx] ?? "bg-[var(--butter)] text-[#16121f]"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#16121f] bg-[#fffdf5] text-sm font-black text-[#16121f]">
                  {entry.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="rounded-full border-2 border-[#16121f] bg-[#16121f] px-3 py-0.5 text-xs font-black tabular-nums text-[#d4ff4f]">
                  #{entry.rank}
                </span>
              </div>

              <div className="space-y-1">
                <h2 className="truncate text-lg font-black tracking-tight">
                  {entry.name}
                </h2>
                <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-bold">
                  <span className="rounded-full border-2 border-[#16121f] bg-[#fffdf5] px-2.5 py-0.5 tabular-nums">
                    exact {entry.exactHits}
                  </span>
                  <span className="rounded-full border-2 border-[#16121f] bg-[#fffdf5] px-2.5 py-0.5 tabular-nums">
                    adj {entry.adjacentHits}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-full border-2 border-[#16121f] bg-[var(--pink)] px-4 py-1.5 text-xs font-black text-[#16121f]">
                <span className="lowercase">total pts</span>
                <span className="text-base tabular-nums">{entry.points}</span>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && !error && rest.length > 0 && (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Additional fan prediction rankings
              </caption>
              <thead className="border-b-2 border-border bg-muted text-xs font-extrabold uppercase text-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2.5">
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5">
                    Fan
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    Exact
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    Adj
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right">
                    Pts
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y-2 divide-border/20">
                {rest.map((entry) => (
                  <tr key={entry.userId}>
                    <td className="px-3 py-2.5 font-black tabular-nums">
                      {entry.rank}
                    </td>
                    <td className="max-w-[160px] truncate px-3 py-2.5 font-bold">
                      {entry.name}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {entry.exactHits}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground">
                      {entry.adjacentHits}
                    </td>
                    <td className="px-3 py-2.5 text-right font-black tabular-nums">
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
