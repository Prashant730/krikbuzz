import type { BallMessage, BatterStats, BowlerStats } from "@krikbuzz/shared";
import { formatOvers } from "@krikbuzz/shared";
import { useEffect, useState, type ReactNode } from "react";
import {
  BallFeed,
  formatBallBadge,
  Scoreboard,
  type Ball,
  type CreaseStats,
  type Score
} from "./KrikbuzzUI";
import { describeBall } from "./mappers";

export interface ScorecardViewData {
  battingTeam: string;
  bowlingTeam: string;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  extrasTotal: number;
  extrasDetail: string;
  totalRuns: number;
  wickets: number;
  overs: string;
}

const SEEN_KEY = "kb-last-seen-seq";
const LENGTHS = [
  ["Yorker", 82],
  ["Full", 112],
  ["Good length", 146],
  ["Short", 205]
] as const;

const overLabel = (b: BallMessage) => `${b.over - 1}.${b.ball}`;
const totalRuns = (b: BallMessage) => b.runsBat + b.extraRuns;

function barHeight(b: BallMessage): number {
  if (b.wicket) return 56;
  const r = totalRuns(b);
  if (r <= 0) return 8;
  if (r === 1) return 20;
  if (r === 2) return 32;
  if (r === 3) return 44;
  if (r === 4) return 56;
  if (r === 5) return 68;
  return 80;
}

function barColor(b: BallMessage): string {
  if (b.wicket) return "var(--wicket-bar)";
  if (b.extraType) return "var(--amber)";
  if (b.runsBat === 6) return "#5B45D6";
  if (b.runsBat === 4) return "#C4370F";
  if (totalRuns(b) === 0) return "var(--dot-bar)";
  return "var(--wheel-single)";
}

/** The feed has no shot coordinates, so positions are deterministically derived from seq. */
function shot(seq: number) {
  const n = Math.imul(seq, 2654435761) >>> 0;
  const angle = ((n % 360) * Math.PI) / 180;
  const x = 86 + ((n >>> 13) % 68);
  const length = LENGTHS[(n >>> 9) % 4]!;
  const line = x < 106 ? "outside off" : x > 134 ? "down leg" : "on the stumps";
  return { length, line, x, dx: Math.cos(angle), dy: Math.sin(angle) };
}

function readSeen(cycle: number): number {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed === "number") return parsed;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "cycle" in parsed &&
      "seq" in parsed &&
      parsed.cycle === cycle &&
      typeof parsed.seq === "number"
    ) {
      return parsed.seq;
    }
    return 0;
  } catch {
    return 0;
  }
}

function CatchUp({
  balls,
  onShow
}: {
  balls: BallMessage[];
  onShow: (after: number) => void;
}) {
  const latest = balls.at(-1);
  const currentCycle = latest?.cycle ?? 1;
  const last = latest?.seq ?? 0;
  const [seen, setSeen] = useState(() => readSeen(currentCycle));
  const [end] = useState(() => last);

  useEffect(() => {
    try {
      localStorage.setItem(
        SEEN_KEY,
        JSON.stringify({ cycle: currentCycle, seq: last })
      );
    } catch {
      /* storage blocked */
    }
  }, [currentCycle, last]);

  const missed = seen
    ? balls.filter((b) => b.cycle === currentCycle && b.seq > seen && b.seq <= end)
    : [];
  if (!missed.length) return null;

  const runsMissed = missed.reduce((sum, b) => sum + totalRuns(b), 0);
  const foursMissed = missed.filter((b) => b.runsBat === 4).length;
  const wicketsMissed = missed.filter((b) => b.wicket).length;
  const parts = [
    `${runsMissed} run${runsMissed === 1 ? "" : "s"}`,
    ...(foursMissed > 0
      ? [`${foursMissed} four${foursMissed === 1 ? "" : "s"}`]
      : []),
    `${wicketsMissed} wicket${wicketsMissed === 1 ? "" : "s"}`
  ];

  return (
    <section className="kb-catch" aria-label="Catch up">
      <div>
        <div className="kb-catch-title">
          You missed {missed.length} ball{missed.length === 1 ? "" : "s"}
        </div>
        <div>{parts.join(", ")}.</div>
      </div>
      <div className="kb-row">
        <button
          type="button"
          className="kb-catch-btn-solid"
          onClick={() => {
            onShow(seen);
            setSeen(0);
          }}
        >
          ▶ Replay them
        </button>
        <button
          type="button"
          className="kb-catch-btn-ghost"
          onClick={() => setSeen(0)}
        >
          Skip to live
        </button>
      </div>
    </section>
  );
}

function Heartbeat({ balls }: { balls: BallMessage[] }) {
  const overs = [...new Set(balls.map((b) => b.over))].slice(-7);
  if (!overs.length) return null;

  const summary = overs
    .map((o) => {
      const total = balls
        .filter((b) => b.over === o)
        .reduce((sum, b) => sum + totalRuns(b), 0);
      return `over ${o}: ${total}`;
    })
    .join(", ");

  return (
    <section className="kb-card kb-m-order-4">
      <h2 style={{ marginBottom: 2 }}>Match heartbeat</h2>
      <div className="kb-muted" style={{ marginBottom: 8 }}>
        Every bar is one ball. Red is four, purple is six.
      </div>
      <div className="kb-beat" role="img" aria-label={`Runs, ${summary}`}>
        {overs.map((o) => {
          const set = balls.filter((b) => b.over === o);
          const total = set.reduce((sum, b) => sum + totalRuns(b), 0);
          const legalCount = set.filter((b) => b.isLegal).length;
          const emptySlots = Math.max(6 - legalCount, 0);
          return (
            <div key={o} className="kb-beat-over">
              <div className="kb-beat-bars">
                {set.map((b) => (
                  <span
                    key={b.seq}
                    className="kb-beat-bar"
                    style={{
                      height: barHeight(b),
                      background: barColor(b)
                    }}
                  />
                ))}
                {Array.from({ length: emptySlots }, (_, idx) => (
                  <span key={`slot-${o}-${idx}`} className="kb-beat-slot" />
                ))}
              </div>
              <div className="kb-beat-foot">
                <strong>{total}</strong>
                <small>ov {o}</small>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function WagonWheel({ balls }: { balls: BallMessage[] }) {
  const scoring = balls.filter((b) => b.runsBat > 0).slice(-24);
  return (
    <section className="kb-card kb-m-order-6">
      <h2>Wagon wheel</h2>
      <svg
        viewBox="0 0 200 200"
        style={{ width: "100%", display: "block" }}
        role="img"
        aria-label={`Last ${scoring.length} scoring shots: fours, sixes and runs`}
      >
        <circle cx="100" cy="100" r="96" fill="var(--wheel-bg)" />
        <circle
          cx="100"
          cy="100"
          r="54"
          fill="none"
          stroke="var(--wheel-ring)"
          strokeDasharray="4 5"
        />
        <rect
          x="93"
          y="80"
          width="14"
          height="40"
          rx="3"
          fill="var(--wheel-pitch)"
        />
        {scoring.map((b) => {
          const s = shot(b.seq);
          const r =
            b.runsBat === 6 ? 88 : b.runsBat === 4 ? 82 : 28 + b.runsBat * 14;
          const x2 = 100 + s.dx * r;
          const y2 = 100 + s.dy * r;
          const stroke =
            b.runsBat === 4
              ? "var(--red)"
              : b.runsBat === 6
                ? "var(--wheel-six)"
                : "var(--wheel-single)";
          return (
            <g key={b.seq}>
              <path
                d={`M100 100L${x2.toFixed(1)} ${y2.toFixed(1)}`}
                stroke={stroke}
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx={x2.toFixed(1)} cy={y2.toFixed(1)} r="4" fill={stroke} />
            </g>
          );
        })}
      </svg>
      <div className="kb-legend">
        <span className="kb-legend-four">● Four</span>
        <span className="kb-legend-six">● Six</span>
        <span className="kb-legend-run">● 1 to 3</span>
      </div>
      <small className="kb-note-small">Simulated shot directions</small>
    </section>
  );
}

function PitchMap({
  ball,
  previousBall
}: {
  ball: BallMessage;
  previousBall?: BallMessage;
}) {
  const s = shot(ball.seq);
  const [lengthName, y] = s.length;
  const prevShot = previousBall ? shot(previousBall.seq) : null;
  const prevY = prevShot ? prevShot.length[1] : 0;
  const shotEndX = Math.max(18, Math.min(182, 112 + s.dx * 82));
  const shotEndY = Math.max(38, Math.min(78, 70 - Math.abs(s.dy) * 28));
  const shotLabelX = shotEndX > 130 ? shotEndX - 8 : shotEndX + 8;
  const shotLabelAnchor = shotEndX > 130 ? "end" : "start";
  const runsText = ball.wicket
    ? "Wicket"
    : `${totalRuns(ball)} run${totalRuns(ball) === 1 ? "" : "s"}`;

  return (
    <section className="kb-card kb-m-order-7">
      <h2>Pitch map</h2>
      <svg
        viewBox="0 0 240 340"
        style={{
          width: "100%",
          display: "block",
          font: "600 10px Figtree, sans-serif"
        }}
        role="img"
        aria-label={`Pitch map from behind the bowler. Ball ${overLabel(ball)}: ${lengthName.toLowerCase()}, ${s.line}. ${describeBall(ball)}.`}
      >
        <rect width="240" height="340" rx="14" fill="#2F7D4F" />
        <path
          d="M0 60H240V110H0ZM0 160H240V210H0ZM0 260H240V310H0Z"
          fill="#378A59"
        />
        <path d="M80 46H160L204 326H36Z" fill="#D9BE86" />
        <path d="M98 70H142L148 122H92Z" fill="#C6A56C" />
        <path d="M84 240H156L164 300H76Z" fill="#CBAB72" opacity=".7" />
        <path
          d="M76 74H164M80 52H160M92 52L88 74M148 52L152 74M52 278H188M42 306H198M68 278L60 326M172 278L180 326"
          stroke="#fff"
          strokeWidth="2"
          fill="none"
        />
        <path
          d="M75 96H165M72 126H168M65 180H175"
          stroke="#8A6B38"
          strokeDasharray="3 4"
          fill="none"
        />
        <g fill="#fff">
          <text x="230" y="88" textAnchor="end">
            Yorker
          </text>
          <text x="230" y="116" textAnchor="end">
            Full
          </text>
          <text x="230" y="154" textAnchor="end">
            Good
          </text>
          <text x="230" y="212" textAnchor="end">
            Short
          </text>
          <text x="12" y="30">
            Off side
          </text>
          <text x="228" y="30" textAnchor="end">
            Leg side
          </text>
        </g>
        <path
          d="M114 56v-24M120 56v-24M126 56v-24"
          stroke="#7A4A1E"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path d="M113 32h14" stroke="#C4370F" strokeWidth="2.5" />
        <path
          d={`M140 270Q128 ${Math.round((270 + y) / 2 - 20)} ${s.x} ${y}`}
          stroke="#fff"
          strokeWidth="7"
          fill="none"
          opacity=".45"
          strokeLinecap="round"
        />
        <path
          d={`M140 270Q128 ${Math.round((270 + y) / 2 - 20)} ${s.x} ${y}`}
          stroke="#C4370F"
          strokeWidth="3.5"
          fill="none"
          strokeLinecap="round"
        />
        <path
          d={`M${s.x} ${y}Q${Math.round((s.x + 112) / 2)} ${Math.round((y + 70) / 2 - 10)} 112 70`}
          stroke="#C4370F"
          strokeWidth="3.5"
          fill="none"
          strokeLinecap="round"
        />
        {prevShot && (
          <g>
            <ellipse
              cx={Math.max(82, Math.min(158, prevShot.x - 16))}
              cy={Math.min(220, prevY + 22)}
              rx="9"
              ry="5"
              fill="#122019"
              opacity=".25"
            />
            <circle
              cx={prevShot.x}
              cy={prevY}
              r="8"
              fill="#fff"
              stroke="#122019"
            />
            <text
              x={prevShot.x}
              y={prevY + 3.5}
              textAnchor="middle"
              fill="#122019"
            >
              1
            </text>
          </g>
        )}
        {ball.runsBat > 0 && (
          <g>
            <path
              d={`M112 70Q${Math.round((112 + shotEndX) / 2)} ${Math.max(24, shotEndY - 12)} ${shotEndX.toFixed(0)} ${shotEndY.toFixed(0)}`}
              stroke="#FFC83D"
              strokeWidth="3.5"
              strokeDasharray="7 5"
              fill="none"
              strokeLinecap="round"
            />
            <circle
              cx={shotEndX.toFixed(0)}
              cy={shotEndY.toFixed(0)}
              r="6"
              fill="#FFC83D"
            />
            <text
              x={shotLabelX}
              y={Math.min(96, shotEndY + 18)}
              textAnchor={shotLabelAnchor}
              fill="#FFC83D"
            >
              {runsText}
            </text>
          </g>
        )}
        <ellipse
          cx={s.x}
          cy={y}
          rx="15"
          ry="8"
          fill="none"
          stroke="#fff"
          strokeWidth="2"
        />
        <circle
          cx={s.x}
          cy={y}
          r="7"
          fill="#C4370F"
          stroke="#fff"
        />
        <circle cx="140" cy="270" r="6" fill="#C4370F" stroke="#fff" />
        <text x="148" y="262" fill="#122019">
          Release
        </text>
        <path
          d="M111 310v-34M120 310v-34M129 310v-34"
          stroke="#7A4A1E"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path d="M110 276h20" stroke="#C4370F" strokeWidth="2.5" />
      </svg>
      <div style={{ marginTop: 10, fontWeight: 600 }}>
        {overLabel(ball)}: {lengthName.toLowerCase()}, {s.line}
      </div>
      <div className="kb-muted">
        {describeBall(ball)}.
        {previousBall ? " White marker 1 is the ball before." : ""}
      </div>
      <small className="kb-note-small">Simulated position</small>
    </section>
  );
}

function ScorecardCard({ scorecard }: { scorecard: ScorecardViewData }) {
  return (
    <section className="kb-card kb-col kb-m-order-3" aria-label="Scorecard">
      <h2>
        {scorecard.battingTeam} — {scorecard.totalRuns}/{scorecard.wickets} (
        {scorecard.overs} ov)
      </h2>
      <div className="kb-table-wrap">
        <table className="kb-table">
          <thead>
            <tr>
              <th>Batter</th>
              <th>Status</th>
              <th className="num">R</th>
              <th className="num">B</th>
              <th className="num">4s</th>
              <th className="num">6s</th>
            </tr>
          </thead>
          <tbody>
            {scorecard.batters.map((b) => (
              <tr key={b.name}>
                <td>
                  <strong>{b.name}</strong>
                </td>
                <td className="kb-muted">
                  {b.isOut ? (b.dismissal?.replace("_", " ") ?? "out") : "not out"}
                </td>
                <td className="num">
                  <strong>{b.runs}</strong>
                </td>
                <td className="num">{b.ballsFaced}</td>
                <td className="num">{b.fours}</td>
                <td className="num">{b.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="kb-muted" style={{ fontSize: 14 }}>
        Extras: {scorecard.extrasTotal} ({scorecard.extrasDetail})
      </div>
      <h2 style={{ marginTop: 8, marginBottom: 0 }}>
        Bowling — {scorecard.bowlingTeam}
      </h2>
      <div className="kb-table-wrap">
        <table className="kb-table">
          <thead>
            <tr>
              <th>Bowler</th>
              <th className="num">O</th>
              <th className="num">R</th>
              <th className="num">W</th>
            </tr>
          </thead>
          <tbody>
            {scorecard.bowlers.map((bw) => (
              <tr key={bw.name}>
                <td>
                  <strong>{bw.name}</strong>
                </td>
                <td className="num">{formatOvers(bw.legalBalls)}</td>
                <td className="num">{bw.runsConceded}</td>
                <td className="num">
                  <strong>{bw.wickets}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const FILTERS = {
  All: () => true,
  Wickets: (b: Ball) => Boolean(b.wicket),
  Boundaries: (b: Ball) => b.runsBat === 4 || b.runsBat === 6
};

export function PitchsideLive({
  score,
  raw,
  feed,
  thisOver,
  crease,
  scorecard,
  previousInnings,
  side
}: {
  score: Score;
  raw: BallMessage[];
  feed: Ball[];
  thisOver: Ball[];
  crease?: CreaseStats | null;
  scorecard?: ScorecardViewData | null;
  previousInnings?: ScorecardViewData | null;
  side?: ReactNode;
}) {
  const [filter, setFilter] = useState<keyof typeof FILTERS>("All");
  const [view, setView] = useState<"commentary" | "scorecard">("commentary");
  const [after, setAfter] = useState(0);

  const sorted = [...raw].sort((a, b) => a.seq - b.seq);
  const latest = sorted.at(-1);
  const previous = sorted.length >= 2 ? sorted.at(-2) : undefined;
  const inningsBalls = sorted.filter(
    (b) => b.innings === latest?.innings && b.cycle === latest.cycle
  );
  const shown = feed.filter((b) => b.seq > after && FILTERS[filter](b));
  const latestFeed = latest ? feed.find((b) => b.seq === latest.seq) : undefined;
  const latestBadge = latest ? formatBallBadge(latest) : null;

  const filterControls = (
    <div className="kb-row" style={{ marginBottom: 8 }}>
      {(Object.keys(FILTERS) as (keyof typeof FILTERS)[]).map((f) => (
        <button
          key={f}
          type="button"
          className="kb-btn filter"
          aria-pressed={filter === f}
          onClick={() => setFilter(f)}
        >
          {f}
        </button>
      ))}
      {after > 0 && (
        <button type="button" className="kb-btn" onClick={() => setAfter(0)}>
          Show all balls
        </button>
      )}
    </div>
  );

  return (
    <div className="kb-col">
      {latest && (
        <CatchUp
          balls={sorted}
          onShow={(seq) => {
            setFilter("All");
            setView("commentary");
            setAfter(seq);
          }}
        />
      )}
      <Scoreboard s={score} thisOver={thisOver} crease={crease} />
      <div className="kb-three">
        <div className="kb-area-left">
          <WagonWheel balls={inningsBalls} />
        </div>
        <div className="kb-area-centre">
          {scorecard && (
            <div className="kb-subnav kb-m-order-1" role="group" aria-label="Live view">
              <button
                type="button"
                className="kb-btn ink"
                aria-pressed={view === "commentary"}
                onClick={() => setView("commentary")}
              >
                Commentary
              </button>
              <button
                type="button"
                className="kb-btn ink"
                aria-pressed={view === "scorecard"}
                onClick={() => setView("scorecard")}
              >
                Scorecard
              </button>
            </div>
          )}
          {latest && latestBadge && (
            <section className="kb-latest kb-m-order-2" aria-label="Latest ball">
              <b>{latestBadge.text}</b>
              <div>
                <div className="kb-latest-title">
                  {describeBall(latest)}, {latest.striker} off {latest.bowler}
                </div>
                <div className="kb-latest-sub">
                  {latestFeed?.commentary ??
                    `Over ${overLabel(latest)} · ${latest.bowler} to ${latest.striker}.`}
                </div>
              </div>
            </section>
          )}
          {view === "scorecard" && scorecard ? (
            <div className="kb-col kb-m-order-3">
              <ScorecardCard scorecard={scorecard} />
              {previousInnings && <ScorecardCard scorecard={previousInnings} />}
            </div>
          ) : (
            <>
              <Heartbeat balls={inningsBalls} />
              <div className="kb-m-order-3">
                <BallFeed
                  balls={shown}
                  controls={feed.length > 0 ? filterControls : undefined}
                  emptyText={
                    feed.length
                      ? "No balls match this filter."
                      : "Waiting for the first ball."
                  }
                />
              </div>
            </>
          )}
        </div>
        <aside className="kb-area-right">
          {latest && <PitchMap ball={latest} previousBall={previous} />}
          <div className="kb-col kb-m-order-5">{side}</div>
        </aside>
      </div>
    </div>
  );
}
