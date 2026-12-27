import {
  AdminOverviewSchema,
  HealthResponseSchema,
  MatchesResponseSchema,
  SimulateResponseSchema,
  type AdminOverview,
  type BallMessage,
  type MatchSummary,
  type SimulateOutcome
} from "@krikbuzz/shared";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import { useOptionalLiveMatchContext } from "@/lib/live-match-context";
import { useOnlineStatus, type ConnectionState } from "@/lib/use-online-status";
import { Notice } from "@/ui/KrikbuzzUI";
import { connectionMessage, describeBall, mapScore } from "@/ui/mappers";

const OUTCOME_GROUPS: {
  title: string;
  tone?: "extra" | "wicket";
  items: { value: SimulateOutcome; label: string }[];
}[] = [
  {
    title: "Runs",
    items: [
      { value: "dot", label: "Dot" },
      { value: "single", label: "Single" },
      { value: "two", label: "Two" },
      { value: "three", label: "Three" },
      { value: "four", label: "Four" },
      { value: "six", label: "Six" }
    ]
  },
  {
    title: "Extras",
    tone: "extra",
    items: [
      { value: "wide", label: "Wide" },
      { value: "noball", label: "No ball" },
      { value: "bye", label: "Bye" },
      { value: "legbye", label: "Leg bye" }
    ]
  },
  {
    title: "Wickets",
    tone: "wicket",
    items: [
      { value: "caught", label: "Caught" },
      { value: "bowled", label: "Bowled" },
      { value: "lbw", label: "LBW" },
      { value: "run_out", label: "Run out" },
      { value: "stumped", label: "Stumped" }
    ]
  }
];

interface AdminPageProps {
  connectionStatus?: ConnectionState;
}

export function AdminPage({ connectionStatus }: AdminPageProps) {
  const { user, token, authNotice } = useAuth();
  const ctx = useOptionalLiveMatchContext();
  const status = useOnlineStatus(
    connectionStatus ??
      (ctx?.live.connectionStatus === "reconnecting"
        ? "reconnecting"
        : undefined)
  );
  const connText = connectionMessage(status);

  const [fallbackMatch, setFallbackMatch] = useState<MatchSummary | null>(null);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [simulating, setSimulating] = useState<string | null>(null);
  const [lastBall, setLastBall] = useState<BallMessage | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const isAdmin = Boolean(user && token && user.role === "ADMIN");
  const match = ctx?.live.match ?? fallbackMatch;
  const matchId = match?.id ?? overview?.matchId ?? "demo";

  const loadFallbackMatch = useCallback(async (signal?: AbortSignal) => {
    setMatchError(null);
    try {
      const raw = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(raw);
      setFallbackMatch(matches[0] ?? null);
    } catch (err) {
      if (signal?.aborted) return;
      setMatchError(formatHttpError(err, "Could not load match state."));
    }
  }, []);

  const loadOverview = useCallback(
    async (signal?: AbortSignal) => {
      if (!token) return;
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const raw = await apiRequest<unknown>("/api/admin/overview", {
          token,
          signal
        });
        setOverview(AdminOverviewSchema.parse(raw));
      } catch (err) {
        if (signal?.aborted) return;
        setOverviewError(
          formatHttpError(err, "Could not load system overview.")
        );
      } finally {
        if (!signal?.aborted) setOverviewLoading(false);
      }
    },
    [token]
  );

  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    void loadOverview(controller.signal);
    if (!ctx) {
      void loadFallbackMatch(controller.signal);
    }
    return () => controller.abort();
  }, [ctx, isAdmin, loadFallbackMatch, loadOverview]);

  const handleSimulate = async (outcome?: SimulateOutcome) => {
    if (!token || simulating !== null || status === "offline") return;
    setSimulating(outcome ?? "random");
    setSimError(null);
    try {
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(matchId)}/simulate`,
        {
          method: "POST",
          token,
          body: outcome ? { outcome } : {}
        }
      );
      const { ball } = SimulateResponseSchema.parse(raw);
      setLastBall(ball);
      void loadOverview();
      if (!ctx) {
        void loadFallbackMatch();
      }
    } catch (err) {
      setSimError(formatHttpError(err, "Could not simulate next ball."));
    } finally {
      setSimulating(null);
    }
  };

  const handleCheckHealth = async () => {
    if (healthBusy) return;
    setHealthBusy(true);
    setHealthStatus(null);
    try {
      const raw = await apiRequest<unknown>("/api/health");
      const data = HealthResponseSchema.parse(raw);
      setHealthStatus(`API healthy (${data.status}).`);
    } catch (err) {
      setHealthStatus(formatHttpError(err, "Health check failed."));
    } finally {
      setHealthBusy(false);
    }
  };

  const handleCopyMatchId = async () => {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(matchId);
      setCopyStatus(`Copied "${matchId}".`);
    } catch {
      setCopyStatus(`Match ID: ${matchId}`);
    }
  };

  if (!user || !token) {
    return (
      <section className="kb-col kb-narrow">
        <header className="kb-hero">
          <h1>Admin panel</h1>
          <div>Sign in with an admin account to manage the live match.</div>
        </header>
        {authNotice && (
          <p role="alert" className="kb-alert">
            {authNotice}
          </p>
        )}
        <div className="kb-card kb-col">
          <p style={{ margin: 0 }}>
            Admin access is restricted to authorized match operators.
          </p>
          <div>
            <Link to="/login" className="kb-btn primary">
              Sign in
            </Link>
          </div>
        </div>
      </section>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <section className="kb-col kb-narrow">
        <header className="kb-hero">
          <h1>Admin panel</h1>
          <div>Match controls and live telemetry.</div>
        </header>
        <Notice
          role="alert"
          text="Admin access required (403). Your account does not have permission to view this page."
        />
        <div>
          <Link to="/live" className="kb-btn">
            Back to live match
          </Link>
        </div>
      </section>
    );
  }

  const mappedScore = match ? mapScore(match) : null;

  return (
    <div className="kb-col">
      <header className="kb-hero">
        <h1>Admin panel</h1>
        <div>
          Match <strong>{matchId}</strong>
          {match
            ? ` · ${match.score.status.replace("_", " ")} · Cycle ${match.cycle} · Seq ${match.lastSeq}`
            : ""}
        </div>
      </header>

      {connText && <Notice text={connText} />}

      <div className="kb-admin-grid">
        <div className="kb-col">
          <section className="kb-card kb-col" aria-labelledby="admin-match-heading">
            <div className="kb-card-head">
              <h2 id="admin-match-heading">Live match</h2>
              <Link to="/live" className="kb-btn">
                Open live view
              </Link>
            </div>

            {matchError && <Notice role="alert" text={matchError} />}

            {match && mappedScore ? (
              <>
                <div className="kb-stat-grid">
                  <div className="kb-stat">
                    <b>
                      {mappedScore.runs}/{mappedScore.wickets}
                    </b>
                    <span>{mappedScore.overs} overs</span>
                  </div>
                  <div className="kb-stat">
                    <b>{mappedScore.runRate.toFixed(2)}</b>
                    <span>Run rate</span>
                  </div>
                  <div className="kb-stat">
                    <b>{match.cycle}</b>
                    <span>Cycle</span>
                  </div>
                  <div className="kb-stat">
                    <b>{match.lastSeq}</b>
                    <span>Last seq</span>
                  </div>
                  <div className="kb-stat">
                    <b>{match.cycleStartSeq}</b>
                    <span>Cycle start seq</span>
                  </div>
                  <div className="kb-stat">
                    <b>
                      {mappedScore.target !== undefined
                        ? mappedScore.target
                        : mappedScore.nextTarget ?? "—"}
                    </b>
                    <span>Target</span>
                  </div>
                </div>
                <p className="kb-muted" style={{ margin: 0 }}>
                  {mappedScore.batting} vs {mappedScore.bowling}
                  {mappedScore.requiredRate !== undefined
                    ? ` · Required ${mappedScore.requiredRate.toFixed(2)}`
                    : ""}
                  {mappedScore.result ? ` · ${mappedScore.result}` : ""}
                </p>
              </>
            ) : (
              !matchError && <p className="kb-muted" style={{ margin: 0 }}>Loading match state…</p>
            )}

            <div className="kb-row">
              <button
                type="button"
                className="kb-btn"
                onClick={() => void handleCopyMatchId()}
              >
                Copy match ID
              </button>
              <button
                type="button"
                className="kb-btn"
                disabled={healthBusy}
                onClick={() => void handleCheckHealth()}
              >
                {healthBusy ? "Checking…" : "Check health"}
              </button>
            </div>
            {(copyStatus || healthStatus) && (
              <p role="status" className="kb-muted" style={{ margin: 0 }}>
                {[copyStatus, healthStatus].filter(Boolean).join(" · ")}
              </p>
            )}
          </section>

          <section
            className="kb-card kb-col"
            aria-labelledby="admin-overview-heading"
          >
            <div className="kb-card-head">
              <h2 id="admin-overview-heading">System overview</h2>
              <button
                type="button"
                className="kb-btn"
                disabled={overviewLoading}
                onClick={() => void loadOverview()}
              >
                <RefreshCw size={15} aria-hidden />
                {overviewLoading ? "Refreshing…" : "Refresh"}
              </button>
            </div>

            {overviewError && (
              <Notice
                role="alert"
                text={overviewError}
                onRetry={() => void loadOverview()}
              />
            )}

            {!overview && overviewLoading && (
              <p className="kb-muted" style={{ margin: 0 }}>
                Loading system overview…
              </p>
            )}

            {overview && (
              <>
                <div className="kb-stat-grid">
                  <div className="kb-stat">
                    <b>{overview.realtime.wsClients}</b>
                    <span>WS clients</span>
                  </div>
                  <div className="kb-stat">
                    <b>{overview.realtime.pushSubscriptions}</b>
                    <span>Push subs</span>
                  </div>
                  <div className="kb-stat">
                    <b>{overview.totals.users}</b>
                    <span>Users</span>
                  </div>
                  <div className="kb-stat">
                    <b>{overview.totals.balls}</b>
                    <span>Balls stored</span>
                  </div>
                  <div className="kb-stat">
                    <b>{overview.totals.predictions}</b>
                    <span>Predictions</span>
                  </div>
                  <div className="kb-stat">
                    <b>{overview.totals.chatMessages}</b>
                    <span>Chat msgs</span>
                  </div>
                  <div className="kb-stat">
                    <b>{overview.totals.summaries}</b>
                    <span>Summaries</span>
                  </div>
                </div>

                <div className="kb-service-list">
                  <div className="kb-service-row">
                    <span>Simulator</span>
                    <span
                      className={`kb-pill-status ${overview.simulatorEnabled ? "ok" : "warn"}`}
                    >
                      {overview.simulatorEnabled ? "Running" : "Off"}
                    </span>
                  </div>
                  <div className="kb-service-row">
                    <span>Redis pub/sub</span>
                    <span
                      className={`kb-pill-status ${overview.redisConfigured ? "ok" : "warn"}`}
                    >
                      {overview.redisConfigured
                        ? "Configured"
                        : "Single-instance"}
                    </span>
                  </div>
                  <div className="kb-service-row">
                    <span>Groq AI</span>
                    <span
                      className={`kb-pill-status ${overview.ai.groqConfigured ? "ok" : "warn"}`}
                    >
                      {overview.ai.groqConfigured
                        ? (overview.ai.groqModel ?? "Configured")
                        : "Not set"}
                    </span>
                  </div>
                  <div className="kb-service-row">
                    <span>Gemini AI</span>
                    <span
                      className={`kb-pill-status ${overview.ai.geminiConfigured ? "ok" : "warn"}`}
                    >
                      {overview.ai.geminiConfigured
                        ? (overview.ai.geminiModel ?? "Configured")
                        : "Not set"}
                    </span>
                  </div>
                </div>

                {overview.matches && overview.matches.length > 0 && (
                  <div className="kb-table-wrap" style={{ marginTop: 14 }}>
                    <table className="kb-table" aria-label="Per-match totals">
                      <thead>
                        <tr>
                          <th>Match</th>
                          <th className="num">Balls</th>
                          <th className="num">Preds</th>
                          <th className="num">Chat</th>
                        </tr>
                      </thead>
                      <tbody>
                        {overview.matches.map((m) => (
                          <tr key={m.matchId}>
                            <td>
                              <strong>{m.matchId}</strong>
                            </td>
                            <td className="num">{m.balls}</td>
                            <td className="num">{m.predictions}</td>
                            <td className="num">{m.chatMessages}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        <div className="kb-col">
          <section className="kb-card" aria-labelledby="admin-sim-heading">
            <h2 id="admin-sim-heading">Ball simulator</h2>
            <p className="kb-muted" style={{ margin: "0 0 14px" }}>
              Trigger one delivery immediately through the live queue (
              <code>POST /api/matches/{matchId}/simulate</code>).
            </p>

            <button
              type="button"
              className="kb-btn primary"
              style={{ width: "100%" }}
              disabled={simulating !== null || status === "offline"}
              onClick={() => void handleSimulate()}
            >
              {simulating === "random"
                ? "Simulating…"
                : "Next ball (random)"}
            </button>

            {OUTCOME_GROUPS.map((group) => (
              <div key={group.title} className="kb-outcome-group">
                <h3>{group.title}</h3>
                <div className="kb-outcome-grid">
                  {group.items.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      className={`kb-btn${group.tone === "wicket" ? " is-wicket" : group.tone === "extra" ? " is-extra" : ""}`}
                      disabled={simulating !== null || status === "offline"}
                      onClick={() => void handleSimulate(item.value)}
                    >
                      {simulating === item.value ? "Sending…" : item.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

            {lastBall && (
              <div
                role="status"
                className="kb-answer"
                style={{ marginTop: 14 }}
              >
                Seq {lastBall.seq} · {lastBall.over - 1}.{lastBall.ball}:{" "}
                {describeBall(lastBall)} ({lastBall.bowler} to {lastBall.striker}
                )
              </div>
            )}

            {simError && (
              <p role="alert" className="kb-alert" style={{ marginTop: 14 }}>
                {simError}
              </p>
            )}
          </section>

          <section className="kb-card kb-col" aria-labelledby="admin-links-heading">
            <h2 id="admin-links-heading">Quick links</h2>
            <div className="kb-row">
              <Link to="/live" className="kb-btn">
                Live
              </Link>
              <Link to="/predict" className="kb-btn">
                Predict
              </Link>
              <Link to="/chat" className="kb-btn">
                Chat
              </Link>
              <Link to="/ask" className="kb-btn">
                Ask
              </Link>
              <Link to="/leaders" className="kb-btn">
                Leaders
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
