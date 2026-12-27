import {
  AskRequestSchema,
  AskResponseSchema,
  MatchesResponseSchema
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { VoiceAskButton } from "@/components/VoiceAskButton";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import { useOptionalLiveMatchContext } from "@/lib/live-match-context";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";
import { Ask, Notice } from "@/ui/KrikbuzzUI";
import { connectionMessage } from "@/ui/mappers";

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
  const connText = connectionMessage(status);
  const { user, token, authNotice } = useAuth();
  const ctx = useOptionalLiveMatchContext();
  const selectedMatchId = ctx?.selectedMatchId;
  const [matchId, setMatchId] = useState<string | null>(null);
  const [loadingMatch, setLoadingMatch] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<QaEntry[]>([]);

  const loadMatch = useCallback(async (signal?: AbortSignal) => {
    setLoadingMatch(true);
    setLoadError(null);
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      const current =
        (selectedMatchId
          ? matches.find((m) => m.id === selectedMatchId)
          : undefined) ?? matches[0];
      setMatchId(current?.id ?? null);
      setHistory([]);
      setAskError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(formatHttpError(err, "Could not load match context."));
    } finally {
      if (!signal?.aborted) setLoadingMatch(false);
    }
  }, [selectedMatchId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadMatch(controller.signal);
    return () => controller.abort();
  }, [loadMatch]);

  const handleAsk = async (q: string) => {
    if (!matchId || !token || status === "offline") {
      throw new Error("Unavailable");
    }
    const parsedInput = AskRequestSchema.safeParse({ question: q });
    if (!parsedInput.success) {
      const message =
        parsedInput.error.issues[0]?.message ?? "Enter a valid question.";
      setAskError(message);
      throw new Error(message);
    }
    setAskError(null);
    setBusy(true);
    try {
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(matchId)}/ask`,
        {
          method: "POST",
          token,
          body: parsedInput.data
        }
      );
      const parsed = AskResponseSchema.parse(raw);
      setHistory((prev) => [
        {
          id: Date.now() + prev.length,
          question: parsedInput.data.question,
          answer: parsed.answer
        },
        ...prev
      ]);
    } catch (err) {
      setAskError(formatHttpError(err, "Could not answer that question."));
      throw err;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kb-col kb-narrow">
      {connText && <Notice text={connText} />}
      {!user && authNotice && askError !== authNotice && (
        <p role="alert" className="kb-alert">
          {authNotice}
        </p>
      )}

      {loadingMatch && (
        <>
          <h1>Ask the match</h1>
          <Notice text="Loading match context…" />
        </>
      )}

      {!loadingMatch && loadError && (
        <>
          <h1>Ask the match</h1>
          <Notice text={loadError} role="alert" onRetry={() => void loadMatch()} />
        </>
      )}

      {!loadingMatch && !loadError && (
        <>
          <Ask
            answer={history[0]?.answer}
            busy={busy}
            error={askError ?? undefined}
            disabled={status === "offline" || !matchId}
            question={question}
            onQuestionChange={setQuestion}
            side={
              <VoiceAskButton
                disabled={busy || status === "offline" || !matchId}
                onTranscript={setQuestion}
              />
            }
            actions={
              !user ? (
                <p className="kb-muted" style={{ margin: 0 }}>
                  <Link to="/login" className="kb-link">
                    Sign in
                  </Link>{" "}
                  to ask questions about the live match.
                </p>
              ) : undefined
            }
            onAsk={handleAsk}
          />

          {user && (
            <div className="kb-row">
              {SUGGESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="kb-btn"
                  disabled={busy || status === "offline" || !matchId}
                  onClick={() => setQuestion(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {history.length > 1 && (
            <section className="kb-card kb-col">
              <h2>Previous answers</h2>
              <div>
                {history.slice(1).map((item) => (
                  <div key={item.id} className="kb-item">
                    <div>
                      <strong>{item.question}</strong>
                      <div className="kb-muted">{item.answer}</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {user && history.length === 0 && (
            <Notice text="No questions asked yet. Try a quick prompt above." />
          )}
        </>
      )}
    </div>
  );
}
