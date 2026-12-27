import {
  MatchesResponseSchema,
  PredictionSchema,
  PredictionsMeResponseSchema,
  type MatchSummary,
  type Prediction,
  type PredictionBucket
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import { useOptionalLiveMatchContext } from "@/lib/live-match-context";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";
import { Notice, Predict } from "@/ui/KrikbuzzUI";
import { connectionMessage } from "@/ui/mappers";

function getNextTargetOver(match: MatchSummary): {
  cycle: number;
  innings: number;
  over: number;
} {
  if (match.score.status === "completed") {
    return { cycle: match.cycle + 1, innings: 1, over: 1 };
  }
  if (match.score.status === "innings_break") {
    return { cycle: match.cycle, innings: 2, over: 1 };
  }
  const completedOvers = Math.floor(match.score.legalBalls / 6);
  const currentOver = Math.min(match.oversPerInnings, completedOvers + 1);
  if (currentOver < match.oversPerInnings) {
    return { cycle: match.cycle, innings: match.score.innings, over: currentOver + 1 };
  }
  if (match.score.innings === 1) {
    return { cycle: match.cycle, innings: 2, over: 1 };
  }
  return { cycle: match.cycle + 1, innings: 1, over: 1 };
}

interface PredictPageProps {
  connectionStatus?: ConnectionState;
}

export function PredictPage({ connectionStatus }: PredictPageProps) {
  const status = useOnlineStatus(connectionStatus);
  const connText = connectionMessage(status);
  const { user, token, authNotice } = useAuth();
  const ctx = useOptionalLiveMatchContext();
  const selectedMatchId = ctx?.selectedMatchId;
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lockedTargetKey, setLockedTargetKey] = useState<string | null>(null);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
        const { matches } = MatchesResponseSchema.parse(rawMatches);
        const current =
          (selectedMatchId
            ? matches.find((m) => m.id === selectedMatchId)
            : undefined) ??
          matches[0] ??
          null;
        setMatch(current);
        setSubmitError(null);
        setLockedTargetKey(null);
        if (current && token) {
          const rawPreds = await apiRequest<unknown>(
            `/api/matches/${encodeURIComponent(current.id)}/predictions/me`,
            { token, signal }
          );
          const parsed = PredictionsMeResponseSchema.parse(rawPreds);
          setPredictions(parsed.predictions);
        } else {
          setPredictions([]);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setError(formatHttpError(err, "Could not load predictions."));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [selectedMatchId, token]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const target = match ? getNextTargetOver(match) : null;
  const targetKey = target
    ? `${target.cycle}:${target.innings}:${target.over}`
    : null;
  const existingForTarget =
    match && target
      ? predictions.find(
          (p) =>
            p.cycle === target.cycle &&
            p.innings === target.innings &&
            p.over === target.over
        )
      : undefined;
  const isLocked =
    Boolean(existingForTarget) ||
    (targetKey !== null && lockedTargetKey === targetKey);

  const handlePick = async (value: string) => {
    if (!match || !target || !token || isLocked || status === "offline" || submitting) {
      return;
    }
    const bucket = value as PredictionBucket;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(match.id)}/predictions`,
        {
          method: "POST",
          token,
          body: { innings: target.innings, over: target.over, bucket }
        }
      );
      const created = PredictionSchema.parse(raw);
      setPredictions((prev) => [created, ...prev]);
    } catch (err) {
      const message = formatHttpError(err, "Could not submit prediction.");
      setSubmitError(message);
      if (
        typeof err === "object" &&
        err !== null &&
        "status" in err &&
        err.status === 409 &&
        targetKey !== null
      ) {
        setLockedTargetKey(targetKey);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const statusMessage = existingForTarget
    ? `Prediction locked: ${existingForTarget.bucket} runs.`
    : submitting
      ? "Submitting prediction…"
      : match && target
        ? `Innings ${target.innings}`
        : undefined;

  return (
    <div className="kb-col kb-narrow">
      {connText && <Notice text={connText} />}
      {!user && authNotice && error !== authNotice && (
        <p role="alert" className="kb-alert">
          {authNotice}
        </p>
      )}

      {loading && (
        <>
          <h1>Predict</h1>
          <Notice text="Loading predictions…" />
        </>
      )}

      {!loading && error && (
        <>
          <h1>Predict</h1>
          <Notice text={error} role="alert" onRetry={() => void loadData()} />
        </>
      )}

      {!loading && !error && !match && (
        <>
          <h1>Predict</h1>
          <Notice text="No live match available for predictions right now." />
        </>
      )}

      {!loading && !error && match && target && (
        <>
          {submitError && (
            <p role="alert" className="kb-alert">
              {submitError}
            </p>
          )}
          <Predict
            over={target.over}
            picked={existingForTarget?.bucket}
            locked={isLocked}
            message={statusMessage}
            messageTone={existingForTarget ? "highlight" : "info"}
            disabled={!user || submitting || status === "offline"}
            onPick={(bucket) => void handlePick(bucket)}
          />

          {!user && (
            <div className="kb-card">
              <p className="kb-muted" style={{ margin: 0 }}>
                <Link to="/login" className="kb-link">
                  Sign in
                </Link>{" "}
                to lock in your prediction for over {target.over}.
              </p>
            </div>
          )}

          <section className="kb-card kb-col">
            <h2>Your predictions</h2>
            {predictions.length === 0 ? (
              <p className="kb-muted" style={{ margin: 0 }}>
                You have not submitted any predictions yet.
              </p>
            ) : (
              <div>
                {predictions.map((pred) => (
                  <div
                    key={pred.id}
                    className="kb-item"
                    style={{ justifyContent: "space-between", alignItems: "center" }}
                  >
                    <div>
                      <strong>
                        C{pred.cycle} · Inn {pred.innings} · Over {pred.over}
                      </strong>
                      <div className="kb-muted">
                        Pick: {pred.bucket}
                        {pred.actualRuns !== null
                          ? ` · Actual: ${pred.actualRuns}`
                          : ""}
                      </div>
                    </div>
                    <strong>
                      {pred.status === "scored"
                        ? `${pred.points ?? 0} pts`
                        : pred.status === "void"
                          ? "Void"
                          : "Pending"}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
