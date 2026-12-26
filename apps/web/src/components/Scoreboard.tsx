import type { BallMessage, ScoreSummary } from "@krikbuzz/shared";

interface ScoreboardProps {
  matchName: string;
  score: ScoreSummary;
  cycle: number;
  recentBalls?: BallMessage[];
}

const STATUS_LABELS: Record<ScoreSummary["status"], string> = {
  live: "Live",
  innings_break: "Innings break",
  completed: "Completed"
};

function shortBallChip(b: BallMessage): string {
  if (b.wicket) return "W";
  if (b.extraType === "wide") return "WD";
  if (b.extraType === "noball") return "NB";
  if (b.extraType === "bye") return `${b.extraRuns}B`;
  if (b.extraType === "legbye") return `${b.extraRuns}LB`;
  return String(b.runsBat);
}

export function Scoreboard({
  matchName,
  score,
  cycle,
  recentBalls = []
}: ScoreboardProps) {
  const maxBalls = 120;
  const ballsLeft = Math.max(0, maxBalls - score.legalBalls);
  const runsNeeded =
    score.target !== null ? Math.max(0, score.target - score.runs) : null;
  const progressPct =
    score.target && score.target > 0
      ? Math.min(100, Math.round((score.runs / score.target) * 100))
      : Math.min(100, Math.round((score.legalBalls / maxBalls) * 100));

  const currentOverNumber = Math.floor(score.legalBalls / 6) + 1;
  const thisOverBalls = [...recentBalls]
    .filter(
      (b) =>
        b.cycle === cycle &&
        b.innings === score.innings &&
        b.over === currentOverNumber
    )
    .sort((a, b) => a.seq - b.seq);
  const legalInOver = thisOverBalls.filter((b) => b.isLegal).length;
  const emptySlots = Math.max(0, 6 - legalInOver);

  return (
    <section
      aria-label="Match scoreboard"
      className="rounded-2xl bg-[#0b1f3a] p-4 text-white shadow-sm sm:p-6 dark:border dark:border-[#20344e]"
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium text-slate-300">
              {score.target !== null
                ? `${score.battingTeam}, chasing ${score.bowlingTeam}`
                : `${score.battingTeam} vs ${score.bowlingTeam}`}
            </p>
            <p className="sr-only">
              {matchName} · Cycle {cycle}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[#f5b700]">
            <span
              className="inline-block h-2 w-2 rounded-full bg-[#f5b700]"
              aria-hidden="true"
            />
            {STATUS_LABELS[score.status]}
          </span>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p
            className="text-5xl font-extrabold leading-none tracking-tight tabular-nums text-white sm:text-6xl"
            data-testid="score-total"
          >
            {score.runs}/{score.wickets}
          </p>
          <p className="text-base font-semibold tabular-nums text-slate-200 sm:text-lg">
            ({score.overs} ov)
          </p>
        </div>

        {runsNeeded !== null && score.status === "live" && (
          <p className="text-sm font-semibold text-white">
            Need {runsNeeded} run{runsNeeded === 1 ? "" : "s"} from {ballsLeft}{" "}
            ball{ballsLeft === 1 ? "" : "s"}
          </p>
        )}

        <div className="h-2 w-full overflow-hidden rounded-full bg-[#2b405e]">
          <div
            className="h-full rounded-full bg-[#f5b700] transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <dl className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-200 sm:text-sm">
          {score.target !== null && (
            <div>
              <dt className="inline text-slate-300">Target </dt>
              <dd className="inline font-semibold tabular-nums text-white">
                {score.target}
              </dd>
            </div>
          )}
          <div>
            <dt className="inline text-slate-300">Run rate </dt>
            <dd className="inline font-semibold tabular-nums text-white">
              {score.runRate.toFixed(2)}
            </dd>
          </div>
          {score.requiredRunRate !== null && (
            <div>
              <dt className="inline text-slate-300">Required </dt>
              <dd className="inline font-semibold tabular-nums text-white">
                {score.requiredRunRate.toFixed(2)}
              </dd>
            </div>
          )}
        </dl>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="mr-1 text-xs font-medium text-slate-300">
            This over
          </span>
          {thisOverBalls.map((b) => (
            <span
              key={b.seq}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-xs font-bold tabular-nums text-[#0b1f3a]"
            >
              {shortBallChip(b)}
            </span>
          ))}
          {Array.from({ length: emptySlots }).map((_, idx) => (
            <span
              key={`empty-${idx}`}
              aria-hidden="true"
              className="inline-flex h-8 w-8 rounded-full border border-dashed border-[#536a87]"
            />
          ))}
        </div>

        {score.result && (
          <p className="rounded-lg bg-[#163052] px-3 py-2 text-xs font-semibold text-[#f5b700]">
            {score.result}
          </p>
        )}
      </div>
    </section>
  );
}
