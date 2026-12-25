import type { ScoreSummary } from "@krikbuzz/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

interface ScoreboardProps {
  matchName: string;
  score: ScoreSummary;
  cycle: number;
}

const STATUS_LABELS: Record<ScoreSummary["status"], string> = {
  live: "LIVE",
  innings_break: "INNINGS BREAK",
  completed: "COMPLETED"
};

export function Scoreboard({ matchName, score, cycle }: ScoreboardProps) {
  return (
    <Card aria-label="Match scoreboard">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="break-words text-xs font-medium text-muted-foreground">
              {matchName} · Cycle {cycle}
            </p>
            <p className="mt-0.5 break-words text-base font-bold text-foreground">
              {score.battingTeam}
            </p>
            <p className="break-words text-xs text-muted-foreground">
              vs {score.bowlingTeam} · Innings {score.innings}
            </p>
          </div>
          <Badge variant={score.status === "live" ? "primary" : "outline"}>
            {STATUS_LABELS[score.status]}
          </Badge>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p
            className="text-3xl font-extrabold tracking-tight tabular-nums text-foreground sm:text-4xl"
            data-testid="score-total"
          >
            {score.runs}/{score.wickets}
          </p>
          <p className="text-sm font-medium tabular-nums text-muted-foreground">
            ({score.overs} ov)
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-muted-foreground">Run rate</dt>
            <dd className="font-semibold tabular-nums text-foreground">
              {score.runRate.toFixed(2)}
            </dd>
          </div>
          {score.target !== null && (
            <div className="min-w-0">
              <dt className="text-muted-foreground">Target</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {score.target}
              </dd>
            </div>
          )}
          {score.requiredRunRate !== null && (
            <div className="min-w-0">
              <dt className="text-muted-foreground">Req. rate</dt>
              <dd className="font-semibold tabular-nums text-foreground">
                {score.requiredRunRate.toFixed(2)}
              </dd>
            </div>
          )}
        </dl>

        {score.result && (
          <p className="rounded-md bg-muted px-3 py-2 text-xs font-medium text-foreground">
            {score.result}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
