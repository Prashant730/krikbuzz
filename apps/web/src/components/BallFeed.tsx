import type { BallMessage, CommentaryMessage } from "@krikbuzz/shared";
import { useMemo } from "react";
import { Virtuoso } from "react-virtuoso";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface BallFeedProps {
  balls: BallMessage[];
  commentaryBySeq?: Record<number, CommentaryMessage>;
  loading?: boolean;
}

export function formatBallLabel(ball: BallMessage): {
  label: string;
  variant: BadgeProps["variant"];
  summary: string;
} {
  if (ball.wicket) {
    return {
      label: "W",
      variant: "wicket",
      summary: `Wicket! ${ball.wicket.playerOut} (${ball.wicket.kind.replace("_", " ")})`
    };
  }
  if (ball.extraType === "wide") {
    return {
      label: "WD",
      variant: "default",
      summary: `Wide (+${ball.extraRuns})`
    };
  }
  if (ball.extraType === "noball") {
    return {
      label: "NB",
      variant: "default",
      summary: `No ball (+${ball.extraRuns}${ball.runsBat > 0 ? `, ${ball.runsBat} bat` : ""})`
    };
  }
  if (ball.extraType === "bye") {
    return {
      label: `${ball.extraRuns}B`,
      variant: "default",
      summary: `${ball.extraRuns} bye${ball.extraRuns === 1 ? "" : "s"}`
    };
  }
  if (ball.extraType === "legbye") {
    return {
      label: `${ball.extraRuns}LB`,
      variant: "default",
      summary: `${ball.extraRuns} leg bye${ball.extraRuns === 1 ? "" : "s"}`
    };
  }
  if (ball.runsBat === 6) {
    return { label: "6", variant: "six", summary: "Six runs" };
  }
  if (ball.runsBat === 4) {
    return { label: "4", variant: "four", summary: "Four runs" };
  }
  if (ball.runsBat === 0) {
    return { label: "0", variant: "outline", summary: "Dot ball" };
  }
  return {
    label: String(ball.runsBat),
    variant: "primary",
    summary: `${ball.runsBat} run${ball.runsBat === 1 ? "" : "s"}`
  };
}

export function buildAnnouncement(ball: BallMessage): string {
  const { summary } = formatBallLabel(ball);
  return `Over ${ball.over}.${ball.ball}: ${summary}, ${ball.bowler} to ${ball.striker}.`;
}

export function BallFeed({
  balls,
  commentaryBySeq = {},
  loading = false
}: BallFeedProps) {
  const ordered = useMemo(
    () => [...balls].sort((a, b) => b.seq - a.seq),
    [balls]
  );
  const latest = ordered[0] ?? null;

  return (
    <Card aria-label="Ball-by-ball feed">
      <CardHeader className="border-b-2 border-border bg-muted/60 pb-3">
        <CardTitle className="lowercase">Ball-by-ball</CardTitle>
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="break-words text-xs font-semibold text-muted-foreground"
          data-testid="ball-live-status"
        >
          {latest ? buildAnnouncement(latest) : "Waiting for the first delivery."}
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {loading ? (
          <div className="space-y-3 p-4" aria-label="Loading ball feed">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-12 animate-pulse rounded-md bg-muted"
              />
            ))}
          </div>
        ) : ordered.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">
            No deliveries bowled yet. The live feed will update automatically.
          </p>
        ) : (
          <div className="h-[420px] w-full">
            <Virtuoso
              style={{ height: "100%" }}
              data={ordered}
              computeItemKey={(_index, item) => item.seq}
              itemContent={(_index, ball) => {
                const { label, variant, summary } = formatBallLabel(ball);
                const commentary = commentaryBySeq[ball.seq];
                return (
                  <article className="flex items-start gap-3 border-t-2 border-border/15 px-4 py-3">
                    <div className="flex w-11 shrink-0 flex-col items-center gap-1">
                      <Badge variant={variant} className="min-w-9">
                        {label}
                      </Badge>
                      <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                        {ball.over}.{ball.ball}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="break-words text-sm font-medium text-foreground">
                        {ball.bowler} to {ball.striker} — {summary}
                      </p>
                      {commentary && (
                        <p className="break-words text-xs text-muted-foreground">
                          {commentary.text}
                        </p>
                      )}
                    </div>
                  </article>
                );
              }}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
