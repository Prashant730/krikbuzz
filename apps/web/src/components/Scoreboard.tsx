import type { ScoreSummary } from "@krikbuzz/shared";
import { Badge } from "@/components/ui/badge";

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
  const oversPct = Math.min(100, Math.round((score.legalBalls / 120) * 100));
  const wicketsLeftPct = Math.max(0, Math.round(((10 - score.wickets) / 10) * 100));
  const chasePct =
    score.target && score.target > 0
      ? Math.min(100, Math.round((score.runs / score.target) * 100))
      : Math.min(100, Math.round((score.runRate / 12) * 100));

  return (
    <section
      aria-label="Match scoreboard"
      className="rounded-2xl border-2 border-border bg-[var(--lilac-surface)] p-4 text-foreground neo-card-lg sm:p-6"
    >
      <div className="grid grid-cols-1 gap-5 md:grid-cols-[1.2fr_1fr] md:items-center">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={score.status === "live" ? "six" : "outline"}
              className="uppercase tracking-wide"
            >
              {STATUS_LABELS[score.status]}
            </Badge>
            <span className="rounded-full border-2 border-border bg-card px-2.5 py-0.5 text-[11px] font-bold text-foreground">
              Innings {score.innings} · Cycle {cycle}
            </span>
          </div>

          <div className="min-w-0">
            <p className="break-words text-xs font-bold text-muted-foreground">
              {matchName}
            </p>
            <p className="mt-0.5 break-words text-2xl font-black leading-tight tracking-tight text-foreground sm:text-3xl">
              {score.battingTeam}
            </p>
            <p className="break-words text-xs font-semibold text-muted-foreground">
              vs {score.bowlingTeam}
            </p>
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p
              className="text-5xl font-black leading-none tracking-tight tabular-nums text-foreground sm:text-6xl"
              data-testid="score-total"
            >
              {score.runs}/{score.wickets}
            </p>
            <p className="text-base font-extrabold tabular-nums text-foreground/90">
              ({score.overs} ov)
            </p>
          </div>

          <dl className="flex flex-wrap gap-2 pt-1 text-xs">
            <div className="min-w-0 rounded-full border-2 border-border bg-card px-3 py-1">
              <dt className="inline font-semibold text-muted-foreground">
                Run rate{" "}
              </dt>
              <dd className="inline font-black tabular-nums text-foreground">
                {score.runRate.toFixed(2)}
              </dd>
            </div>
            {score.target !== null && (
              <div className="min-w-0 rounded-full border-2 border-border bg-[var(--butter)] px-3 py-1 text-[#16121f]">
                <dt className="inline font-semibold">Target </dt>
                <dd className="inline font-black tabular-nums">{score.target}</dd>
              </div>
            )}
            {score.requiredRunRate !== null && (
              <div className="min-w-0 rounded-full border-2 border-border bg-[var(--soft-pink)] px-3 py-1 text-[#16121f]">
                <dt className="inline font-semibold">Req. rate </dt>
                <dd className="inline font-black tabular-nums">
                  {score.requiredRunRate.toFixed(2)}
                </dd>
              </div>
            )}
          </dl>

          {score.result && (
            <p className="rounded-xl border-2 border-border bg-[var(--lime)] px-3 py-2 text-xs font-black text-[#16121f]">
              {score.result}
            </p>
          )}
        </div>

        <div className="rounded-2xl border-2 border-border bg-card p-4 text-card-foreground neo-card md:rotate-[1.2deg]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-black lowercase tracking-tight text-foreground">
              match pulse
            </span>
            <span className="rounded-full border-2 border-border bg-[var(--lime)] px-2.5 py-0.5 text-[11px] font-black tabular-nums text-[#16121f]">
              {score.runRate.toFixed(2)} rr
            </span>
          </div>

          <div className="space-y-3 text-[11px] font-bold lowercase">
            <div className="space-y-1">
              <div className="flex justify-between">
                <span>overs bowled</span>
                <span className="tabular-nums">{oversPct}%</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full border-2 border-border bg-muted">
                <div
                  className="h-full bg-[var(--lilac)] transition-all"
                  style={{ width: `${oversPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <span>wickets in hand</span>
                <span className="tabular-nums">{10 - score.wickets}/10</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full border-2 border-border bg-muted">
                <div
                  className="h-full bg-[var(--lime)] transition-all"
                  style={{ width: `${wicketsLeftPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between">
                <span>{score.target !== null ? "chase progress" : "tempo index"}</span>
                <span className="tabular-nums">{chasePct}%</span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full border-2 border-border bg-muted">
                <div
                  className="h-full bg-[var(--pink)] transition-all"
                  style={{ width: `${chasePct}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
