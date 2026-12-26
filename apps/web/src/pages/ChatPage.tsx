import { zodResolver } from "@hookform/resolvers/zod";
import {
  ChatHistoryResponseSchema,
  ChatMessageSchema,
  CreateChatSchema,
  MatchesResponseSchema,
  type ChatMessage,
  type CreateChatRequest
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { ConnectionBanner } from "@/components/ConnectionBanner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import { mergeChatMessages } from "@/lib/chat-dedup";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";

interface ChatPageProps {
  connectionStatus?: ConnectionState;
}

export function ChatPage({ connectionStatus }: ChatPageProps) {
  const status = useOnlineStatus(connectionStatus);
  const { user, token, authNotice } = useAuth();
  const [matchId, setMatchId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting }
  } = useForm<CreateChatRequest>({
    resolver: zodResolver(CreateChatSchema),
    defaultValues: { text: "" }
  });

  const textValue = watch("text") ?? "";

  const loadChat = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      const current = matches[0];
      if (!current) {
        setMatchId(null);
        setMessages([]);
        return;
      }
      setMatchId(current.id);
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(current.id)}/chat`,
        { signal }
      );
      const parsed = ChatHistoryResponseSchema.parse(raw);
      setMessages(parsed.messages);
    } catch (err) {
      if (signal?.aborted) return;
      setError(formatHttpError(err, "Could not load chat history."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadChat(controller.signal);
    return () => controller.abort();
  }, [loadChat]);

  const onSubmit = handleSubmit(async (values) => {
    if (!matchId || !token || status === "offline") return;
    setSendError(null);
    try {
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        {
          method: "POST",
          token,
          body: values
        }
      );
      const created = ChatMessageSchema.parse(raw);
      setMessages((prev) => mergeChatMessages(prev, [created]));
      reset();
    } catch (err) {
      setSendError(formatHttpError(err, "Could not send message."));
    }
  });

  return (
    <section aria-labelledby="chat-heading" className="space-y-4">
      <div className="space-y-1">
        <h1 id="chat-heading" className="text-2xl font-black lowercase tracking-tight sm:text-3xl">
          Match Chat
        </h1>
        <p className="text-sm text-muted-foreground">
          Moderated real-time fan chat. Messages render strictly as plain text.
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

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="space-y-3 p-4" aria-label="Loading chat">
              {[1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="h-10 animate-pulse rounded bg-muted"
                />
              ))}
            </div>
          ) : error ? (
            <div className="space-y-3 p-4" role="alert">
              <p className="text-sm text-destructive">{error}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void loadChat()}
              >
                Retry
              </Button>
            </div>
          ) : messages.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              No messages yet. Start the conversation!
            </p>
          ) : (
            <ul
              aria-label="Chat messages"
              className="max-h-[380px] divide-y divide-border overflow-y-auto"
            >
              {messages.map((msg) => (
                <li key={msg.id} className="space-y-0.5 px-4 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">
                      {msg.name}
                    </span>
                    <time
                      dateTime={msg.createdAt}
                      className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
                    >
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit"
                      })}
                    </time>
                  </div>
                  <p className="break-words text-sm text-foreground">
                    {msg.text}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4">
          {!user ? (
            <p className="text-sm text-muted-foreground">
              <Link to="/login" className="font-bold text-foreground underline decoration-primary decoration-2 underline-offset-2">
                Sign in
              </Link>{" "}
              to join the live match chat.
            </p>
          ) : (
            <form
              onSubmit={(e) => void onSubmit(e)}
              noValidate
              className="space-y-3"
            >
              {sendError && (
                <div
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                >
                  {sendError}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="chat-text">Message</Label>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {textValue.length}/300
                  </span>
                </div>
                <div className="flex gap-2">
                  <Input
                    id="chat-text"
                    type="text"
                    placeholder="Say something about the match…"
                    maxLength={300}
                    disabled={isSubmitting || status === "offline" || !matchId}
                    aria-invalid={Boolean(errors.text)}
                    aria-describedby={
                      errors.text ? "chat-text-error" : undefined
                    }
                    {...register("text")}
                  />
                  <Button
                    type="submit"
                    disabled={isSubmitting || status === "offline" || !matchId}
                  >
                    {isSubmitting ? "Sending…" : "Send"}
                  </Button>
                </div>
                {errors.text && (
                  <p id="chat-text-error" className="text-xs text-destructive">
                    {errors.text.message}
                  </p>
                )}
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
