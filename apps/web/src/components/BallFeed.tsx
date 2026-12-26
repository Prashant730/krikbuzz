import type { BallMessage, CommentaryMessage } from "@krikbuzz/shared";
import { useMemo } from "react";
import { Virtuoso } from "react-virtuoso";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface BallFeedProps {
  balls: BallMessage[];
  commentaryBySeq?: Record<number, CommentaryMessage>;
  loading?: boolean;
}

export function formatOverBall(ball: Pick<BallMessage, "over" | "ball">): string {
  return `${Math.max(0, ball.over - 1)}.${ball.ball}`;
}

export function formatBallLabel(ball: BallMessage): {
  label: string;
  chipClass: string;
  summary: string;
} {
  if (ball.wicket) {
    return {
      label: "W",
      chipClass: "bg-[#c8102e] text-white",
      summary: `Wicket! ${ball.wicket.playerOut} (${ball.wicket.kind.replace("_", " ")})`
    };
  }
  if (ball.extraType === "wide") {
    return {
      label: "WD",
      chipClass: "bg-[#f5b700] text-[#0b1f3a]",
      summary: `Wide (+${ball.extraRuns})`
    };
  }
  if (ball.extraType === "noball") {
    return {
      label: "NB",
      chipClass: "bg-[#f5b700] text-[#0b1f3a]",
      summary: `No ball (+${ball.extraRuns}${ball.runsBat > 0 ? `, ${ball.runsBat} bat` : ""})`
    };
  }
  if (ball.extraType === "bye") {
    return {
      label: `${ball.extraRuns}B`,
      chipClass: "bg-[#f5b700] text-[#0b1f3a]",
      summary: `${ball.extraRuns} bye${ball.extraRuns === 1 ? "" : "s"}`
    };
  }
  if (ball.extraType === "legbye") {
    return {
      label: `${ball.extraRuns}LB`,
      chipClass: "bg-[#f5b700] text-[#0b1f3a]",
      summary: `${ball.extraRuns} leg bye${ball.extraRuns === 1 ? "" : "s"}`
    };
  }
  if (ball.runsBat === 6) {
    return {
      label: "6",
      chipClass: "bg-[#057a55] text-white",
      summary: "Six runs"
    };
  }
  if (ball.runsBat === 4) {
    return {
      label: "4",
      chipClass: "bg-[#1d4ed8] text-white",
      summary: "Four runs"
    };
  }
  if (ball.runsBat === 3) {
    return {
      label: "3",
      chipClass: "bg-[#057a55] text-white",
      summary: "3 runs"
    };
  }
  if (ball.runsBat === 0) {
    return {
      label: "0",
      chipClass: "bg-[#eef2f6] text-[#0b1f3a] dark:bg-[#1e324d] dark:text-slate-100",
      summary: "Dot ball"
    };
  }
  return {
    label: String(ball.runsBat),
    chipClass: "bg-[#eef2f6] text-[#0b1f3a] dark:bg-[#1e324d] dark:text-slate-100",
    summary: `${ball.runsBat} run${ball.runsBat === 1 ? "" : "s"}`
  };
}

export function buildAnnouncement(ball: BallMessage): string {
  const { summary } = formatBallLabel(ball);
  return `Over ${formatOverBall(ball)}: ${summary}, ${ball.bowler} to ${ball.striker}.`;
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
      <CardHeader className="pb-2">
        <CardTitle>Ball by ball</CardTitle>
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="break-words text-xs text-muted-foreground"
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
                className="h-12 animate-pulse rounded-lg bg-muted"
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
                const { label, chipClass, summary } = formatBallLabel(ball);
                const commentary = commentaryBySeq[ball.seq];
                return (
                  <article className="flex items-start gap-3 border-t border-border px-4 py-3">
                    <span
                      className={cn(
                        "mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums",
                        chipClass
                      )}
                    >
                      {label}
                    </span>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="break-words text-sm font-semibold text-foreground">
                        {ball.bowler} to {ball.striker}
                      </p>
                      <p className="text-xs text-muted-foreground">{summary}</p>
                      {commentary && (
                        <p className="break-words pt-0.5 text-xs text-muted-foreground">
                          {commentary.text}
                        </p>
                      )}
                    </div>

                    <span className="shrink-0 pt-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                      {formatOverBall(ball)}
                    </span>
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
