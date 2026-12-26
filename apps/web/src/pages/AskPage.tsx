import { zodResolver } from "@hookform/resolvers/zod";
import {
  AskRequestSchema,
  AskResponseSchema,
  MatchesResponseSchema,
  type AskRequest
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { VoiceAskButton } from "@/components/VoiceAskButton";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";

interface QaEntry {
  id: number;
  question: string;
  answer: string;
}

const SUGGESTIONS = [
  "What is the score?",
  "Who is the top scorer?",
  "What is the required rate?",
  "How many sixes?"
] as const;

interface AskPageProps {
  connectionStatus?: ConnectionState;
}

export function AskPage({ connectionStatus }: AskPageProps) {
  const status = useOnlineStatus(connectionStatus);
  const { user, token, authNotice } = useAuth();
  const [matchId, setMatchId] = useState<string | null>(null);
  const [loadingMatch, setLoadingMatch] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [history, setHistory] = useState<QaEntry[]>([]);

  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors, isSubmitting }
  } = useForm<AskRequest>({
    resolver: zodResolver(AskRequestSchema),
    defaultValues: { question: "" }
  });

  const loadMatch = useCallback(async (signal?: AbortSignal) => {
    setLoadingMatch(true);
    setLoadError(null);
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      setMatchId(matches[0]?.id ?? null);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(formatHttpError(err, "Could not load match context."));
    } finally {
      if (!signal?.aborted) setLoadingMatch(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadMatch(controller.signal);
    return () => controller.abort();
  }, [loadMatch]);

  const onSubmit = handleSubmit(async (values) => {
    if (!matchId || !token || status === "offline") return;
    setAskError(null);
    try {
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        {
          method: "POST",
          token,
          body: values
        }
      );
      const parsed = AskResponseSchema.parse(raw);
      setHistory((prev) => [
        { id: Date.now() + prev.length, question: values.question, answer: parsed.answer },
        ...prev
      ]);
      reset();
    } catch (err) {
      setAskError(formatHttpError(err, "Could not answer that question."));
    }
  });

  return (
    <section aria-labelledby="ask-heading" className="space-y-4">
      <div className="space-y-1">
        <h1 id="ask-heading" className="text-2xl font-black lowercase tracking-tight sm:text-3xl">
          Ask the Match
        </h1>
        <p className="text-sm text-muted-foreground">
          Answers are computed strictly from the current cycle’s match data.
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

      {loadingMatch && (
        <Card aria-label="Loading Ask the Match">
          <CardContent className="p-4">
            <div className="h-10 animate-pulse rounded bg-muted" />
          </CardContent>
        </Card>
      )}

      {!loadingMatch && loadError && (
        <Card>
          <CardContent className="space-y-3 p-4" role="alert">
            <p className="text-sm text-destructive">{loadError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void loadMatch()}
            >
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {!loadingMatch && !loadError && (
        <>
          <Card>
            <CardContent className="space-y-3 p-4">
              {!user ? (
                <p className="text-sm text-muted-foreground">
                  <Link
                    to="/login"
                    className="font-bold text-foreground underline decoration-primary decoration-2 underline-offset-2"
                  >
                    Sign in
                  </Link>{" "}
                  to ask questions about the live match.
                </p>
              ) : (
                <>
                  <form
                    onSubmit={(e) => void onSubmit(e)}
                    noValidate
                    className="space-y-3"
                  >
                    {askError && (
                      <div
                        role="alert"
                        className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                      >
                        {askError}
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label htmlFor="ask-question">Your question</Label>
                      <div className="flex gap-2">
                        <Input
                          id="ask-question"
                          type="text"
                          placeholder="Ask about score, run rate, wickets…"
                          disabled={
                            isSubmitting || status === "offline" || !matchId
                          }
                          aria-invalid={Boolean(errors.question)}
                          aria-describedby={
                            errors.question ? "ask-question-error" : undefined
                          }
                          {...register("question")}
                        />
                        <VoiceAskButton
                          disabled={isSubmitting || status === "offline" || !matchId}
                          onTranscript={(text) =>
                            setValue("question", text, { shouldValidate: true })
                          }
                        />
                        <Button
                          type="submit"
                          disabled={
                            isSubmitting || status === "offline" || !matchId
                          }
                        >
                          {isSubmitting ? "Asking…" : "Ask"}
                        </Button>
                      </div>
                      {errors.question && (
                        <p
                          id="ask-question-error"
                          className="text-xs text-destructive"
                        >
                          {errors.question.message}
                        </p>
                      )}
                    </div>
                  </form>

                  <div className="flex flex-wrap gap-1.5">
                    {SUGGESTIONS.map((q) => (
                      <Button
                        key={q}
                        variant="outline"
                        size="sm"
                        disabled={status === "offline"}
                        onClick={() =>
                          setValue("question", q, { shouldValidate: true })
                        }
                      >
                        {q}
                      </Button>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              {history.length === 0 ? (
                <p className="text-center text-sm text-muted-foreground">
                  No questions asked yet. Try a quick prompt above.
                </p>
              ) : (
                <ul className="space-y-3">
                  {history.map((item) => (
                    <li
                      key={item.id}
                      className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm"
                    >
                      <p className="font-medium text-foreground">
                        {item.question}
                      </p>
                      <p className="text-muted-foreground">{item.answer}</p>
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
