import {
  BallsResponseSchema,
  MatchesResponseSchema,
  type BallMessage,
  type CommentaryMessage,
  type MatchSummary
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { BallFeed } from "@/components/BallFeed";
import { Scoreboard } from "@/components/Scoreboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { apiRequest, HttpError } from "@/lib/api-fetch";

interface LivePageProps {
  commentaryBySeq?: Record<number, CommentaryMessage>;
}

export function LivePage({ commentaryBySeq }: LivePageProps) {
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [balls, setBalls] = useState<BallMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatch = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      const current = matches[0] ?? null;
      setMatch(current);
      if (current) {
        const rawBalls = await apiRequest<unknown>(
          `/api/matches/${encodeURIComponent(current.id)}/balls?since=${current.cycleStartSeq}`,
          { signal }
        );
        const parsedBalls = BallsResponseSchema.parse(rawBalls);
        setBalls(parsedBalls.balls);
      } else {
        setBalls([]);
      }
    } catch (err) {
      if (signal?.aborted) return;
      setError(
        err instanceof HttpError ? err.message : "Could not load live match."
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadMatch(controller.signal);
    return () => controller.abort();
  }, [loadMatch]);

  return (
    <section aria-labelledby="live-heading" className="space-y-4">
      <div className="space-y-1">
        <h1 id="live-heading" className="text-xl font-bold tracking-tight">
          Live Match
        </h1>
        <p className="text-sm text-muted-foreground">
          Ball-by-ball scoreboard, live delivery feed, and grounded commentary.
        </p>
      </div>

      {loading && (
        <Card aria-label="Loading match">
          <CardContent className="space-y-3 p-4">
            <div className="h-4 w-40 animate-pulse rounded bg-muted" />
            <div className="h-9 w-28 animate-pulse rounded bg-muted" />
            <div className="h-4 w-full animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      )}

      {!loading && error && (
        <Card>
          <CardContent className="space-y-3 p-4" role="alert">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void loadMatch()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && !error && !match && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            No live match is available right now.
          </CardContent>
        </Card>
      )}

      {!loading && !error && match && (
        <>
          <Scoreboard
            matchName={match.name}
            score={match.score}
            cycle={match.cycle}
          />
          <BallFeed balls={balls} commentaryBySeq={commentaryBySeq} />
        </>
      )}
    </section>
  );
}
