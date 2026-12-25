import type { CommentaryMessage } from "@krikbuzz/shared";
import { BallFeed } from "@/components/BallFeed";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { Scoreboard } from "@/components/Scoreboard";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useLiveMatch } from "@/hooks/useLiveMatch";
import { useOnlineStatus } from "@/lib/use-online-status";

interface LivePageProps {
  commentaryBySeq?: Record<number, CommentaryMessage>;
  enableSocket?: boolean;
}

export function LivePage({
  commentaryBySeq: externalCommentary,
  enableSocket = true
}: LivePageProps) {
  const {
    match,
    balls,
    commentaryBySeq,
    latestSummary,
    connectionStatus,
    loading,
    error,
    retry
  } = useLiveMatch({
    enableSocket,
    externalCommentary
  });
  const effectiveStatus = useOnlineStatus(
    connectionStatus === "reconnecting" ? "reconnecting" : undefined
  );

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

      <ConnectionBanner status={effectiveStatus} />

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
            <Button variant="outline" size="sm" onClick={retry}>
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
          {latestSummary && (
            <Card aria-label="Innings summary">
              <CardContent className="space-y-2 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  Innings {latestSummary.innings} summary
                </p>
                <p className="text-sm text-foreground">{latestSummary.text}</p>
              </CardContent>
            </Card>
          )}
          <BallFeed balls={balls} commentaryBySeq={commentaryBySeq} />
        </>
      )}
    </section>
  );
}
