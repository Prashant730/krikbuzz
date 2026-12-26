import {
  MatchesResponseSchema,
  PredictionSchema,
  PredictionsMeResponseSchema,
  type MatchSummary,
  type Prediction,
  type PredictionBucket
} from "@krikbuzz/shared";
import { Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";
import { cn } from "@/lib/utils";

const BUCKETS: readonly { value: PredictionBucket; label: string }[] = [
  { value: "0-5", label: "0–5 runs" },
  { value: "6-10", label: "6–10 runs" },
  { value: "11+", label: "11+ runs" }
];

function getNextTargetOver(match: MatchSummary): {
  innings: number;
  over: number;
} {
  if (match.score.status === "completed") {
    return { innings: 1, over: 1 };
  }
  if (match.score.status === "innings_break") {
    return { innings: 2, over: 1 };
  }
  const completedOvers = Math.floor(match.score.legalBalls / 6);
  const currentOver = Math.min(match.oversPerInnings, completedOvers + 1);
  if (currentOver < match.oversPerInnings) {
    return { innings: match.score.innings, over: currentOver + 1 };
  }
  return {
    innings: match.score.innings === 1 ? 2 : 1,
    over: 1
  };
}

interface PredictPageProps {
  connectionStatus?: ConnectionState;
}

export function PredictPage({ connectionStatus }: PredictPageProps) {
  const status = useOnlineStatus(connectionStatus);
  const { user, token, authNotice } = useAuth();
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [bucket, setBucket] = useState<PredictionBucket>("6-10");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lockedByServer, setLockedByServer] = useState(false);

  const loadData = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
        const { matches } = MatchesResponseSchema.parse(rawMatches);
        const current = matches[0] ?? null;
        setMatch(current);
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
    [token]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const target = match ? getNextTargetOver(match) : null;
  const existingForTarget =
    match && target
      ? predictions.find(
          (p) =>
            p.cycle === match.cycle &&
            p.innings === target.innings &&
            p.over === target.over
        )
      : undefined;
  const isLocked = Boolean(existingForTarget) || lockedByServer;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!match || !target || !token || isLocked || status === "offline") return;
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
        err.status === 409
      ) {
        setLockedByServer(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="predict-heading" className="space-y-4">
      <div className="space-y-1">
        <h1 id="predict-heading" className="text-2xl font-black lowercase tracking-tight sm:text-3xl">
          Over Predictions
        </h1>
        <p className="text-sm text-muted-foreground">
          10 pts exact, 3 pts adjacent bucket. Over runs include extras.
        </p>
      </div>

      <ConnectionBanner status={status} />

      {!user && authNotice && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {authNotice}
        </div>
      )}

      {loading && (
        <Card aria-label="Loading predictions">
          <CardContent className="space-y-3 p-4">
            <div className="h-5 w-44 animate-pulse rounded bg-muted" />
            <div className="h-10 w-full animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      )}

      {!loading && error && (
        <Card>
          <CardContent className="space-y-3 p-4" role="alert">
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void loadData()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && !error && !match && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            No live match available for predictions right now.
          </CardContent>
        </Card>
      )}

      {!loading && !error && match && target && (
        <>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>
                Innings {target.innings} · Over {target.over}
              </CardTitle>
              {isLocked && (
                <Badge variant="outline" className="gap-1">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  Locked
                </Badge>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {!user ? (
                <p className="text-sm text-muted-foreground">
                  <Link to="/login" className="font-bold text-foreground underline decoration-primary decoration-2 underline-offset-2">
                    Sign in
                  </Link>{" "}
                  to lock in your prediction for over {target.over}.
                </p>
              ) : (
                <form
                  onSubmit={(e) => void handleSubmit(e)}
                  className="space-y-4"
                >
                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {submitError}
                    </div>
                  )}

                  <fieldset
                    disabled={isLocked || submitting || status === "offline"}
                    className="space-y-2"
                  >
                    <legend className="text-xs font-medium text-muted-foreground">
                      Select expected runs
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      {BUCKETS.map((option) => {
                        const selected = bucket === option.value;
                        return (
                          <label
                            key={option.value}
                            className={cn(
                              "flex cursor-pointer items-center justify-center rounded-full border-2 px-2 py-2.5 text-center text-xs font-black transition-all has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
                              selected
                                ? "border-border bg-[var(--lime)] text-[#16121f] shadow-[2px_2px_0_0_var(--shadow-color)]"
                                : "border-border bg-card text-foreground hover:bg-[var(--lilac-surface)]",
                              (isLocked || status === "offline") &&
                                "cursor-not-allowed opacity-60"
                            )}
                          >
                            <input
                              type="radio"
                              name="bucket"
                              value={option.value}
                              checked={selected}
                              onChange={() => setBucket(option.value)}
                              className="sr-only"
                            />
                            {option.label}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  {isLocked ? (
                    <p className="text-xs text-muted-foreground">
                      {existingForTarget
                        ? `Prediction locked: ${existingForTarget.bucket} runs.`
                        : "This over is already locked."}
                    </p>
                  ) : (
                    <Button
                      type="submit"
                      className="w-full"
                      disabled={submitting || status === "offline"}
                    >
                      {submitting ? "Submitting…" : "Lock prediction"}
                    </Button>
                  )}
                </form>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your predictions</CardTitle>
            </CardHeader>
            <CardContent>
              {predictions.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  You have not submitted any predictions yet.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {predictions.map((pred) => (
                    <li
                      key={pred.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium tabular-nums">
                          C{pred.cycle} · Inn {pred.innings} · Over {pred.over}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Pick: {pred.bucket}
                          {pred.actualRuns !== null
                            ? ` · Actual: ${pred.actualRuns}`
                            : ""}
                        </p>
                      </div>
                      <Badge
                        variant={
                          pred.status === "scored"
                            ? "primary"
                            : pred.status === "void"
                              ? "outline"
                              : "default"
                        }
                      >
                        {pred.status === "scored"
                          ? `${pred.points ?? 0} pts`
                          : pred.status === "void"
                            ? "Void"
                            : "Pending"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
