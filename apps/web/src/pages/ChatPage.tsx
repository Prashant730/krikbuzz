import {
  ChatHistoryResponseSchema,
  ChatMessageSchema,
  CreateChatSchema,
  MatchesResponseSchema,
  type ChatMessage
} from "@krikbuzz/shared";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useLiveMatch } from "@/hooks/useLiveMatch";
import { apiRequest, formatHttpError } from "@/lib/api-fetch";
import { useAuth } from "@/lib/auth-context";
import { mergeChatMessages } from "@/lib/chat-dedup";
import {
  useLiveChatSubscription,
  useOptionalLiveMatchContext
} from "@/lib/live-match-context";
import {
  useOnlineStatus,
  type ConnectionState
} from "@/lib/use-online-status";
import { Chat, Notice } from "@/ui/KrikbuzzUI";
import { connectionMessage } from "@/ui/mappers";

interface ChatPageProps {
  connectionStatus?: ConnectionState;
  enableSocket?: boolean;
}

export function ChatPage({
  connectionStatus,
  enableSocket = true
}: ChatPageProps) {
  const ctx = useOptionalLiveMatchContext();
  if (ctx && enableSocket) {
    return (
      <SharedChatPage
        connectionStatus={connectionStatus}
        liveStatus={ctx.live.connectionStatus}
        selectedMatchId={ctx.selectedMatchId}
      />
    );
  }
  return (
    <StandaloneChatPage
      connectionStatus={connectionStatus}
      enableSocket={enableSocket}
    />
  );
}

function SharedChatPage({
  connectionStatus,
  liveStatus,
  selectedMatchId
}: {
  connectionStatus?: ConnectionState;
  liveStatus: ConnectionState;
  selectedMatchId: string;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const handleIncomingChat = useCallback((msg: ChatMessage) => {
    if (msg.matchId !== selectedMatchId) return;
    setMessages((prev) => mergeChatMessages(prev, [msg]));
  }, [selectedMatchId]);
  useLiveChatSubscription(handleIncomingChat, true);
  return (
    <ChatView
      connectionStatus={connectionStatus}
      liveStatus={liveStatus}
      selectedMatchId={selectedMatchId}
      messages={messages}
      setMessages={setMessages}
    />
  );
}

function StandaloneChatPage({
  connectionStatus,
  enableSocket
}: {
  connectionStatus?: ConnectionState;
  enableSocket: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const handleIncomingChat = useCallback((msg: ChatMessage) => {
    setMessages((prev) => mergeChatMessages(prev, [msg]));
  }, []);
  const { connectionStatus: liveStatus } = useLiveMatch({
    enableSocket,
    onChat: handleIncomingChat
  });
  return (
    <ChatView
      connectionStatus={connectionStatus}
      liveStatus={liveStatus}
      messages={messages}
      setMessages={setMessages}
    />
  );
}

function ChatView({
  connectionStatus,
  liveStatus,
  selectedMatchId,
  messages,
  setMessages
}: {
  connectionStatus?: ConnectionState;
  liveStatus: ConnectionState;
  selectedMatchId?: string;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
}) {
  const { user, token, authNotice } = useAuth();
  const [matchId, setMatchId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  const status = useOnlineStatus(
    connectionStatus ?? (liveStatus === "reconnecting" ? "reconnecting" : undefined)
  );
  const connText = connectionMessage(status);

  const loadChat = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    setSendError(null);
    setMessages([]);
    try {
      const rawMatches = await apiRequest<unknown>("/api/matches", { signal });
      const { matches } = MatchesResponseSchema.parse(rawMatches);
      const current =
        (selectedMatchId
          ? matches.find((m) => m.id === selectedMatchId)
          : undefined) ?? matches[0];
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
      setMessages((prev) => mergeChatMessages(prev, parsed.messages));
    } catch (err) {
      if (signal?.aborted) return;
      setError(formatHttpError(err, "Could not load chat history."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [selectedMatchId, setMessages]);

  useEffect(() => {
    const controller = new AbortController();
    void loadChat(controller.signal);
    return () => controller.abort();
  }, [loadChat]);

  const handleSend = async (text: string) => {
    if (!matchId || !token || status === "offline") {
      throw new Error("Unavailable");
    }
    const parsedInput = CreateChatSchema.safeParse({ text });
    if (!parsedInput.success) {
      const message =
        parsedInput.error.issues[0]?.message ?? "Message must be 1–300 characters.";
      setSendError(message);
      throw new Error(message);
    }
    setSendError(null);
    try {
      const raw = await apiRequest<unknown>(
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        {
          method: "POST",
          token,
          body: parsedInput.data
        }
      );
      const created = ChatMessageSchema.parse(raw);
      setMessages((prev) => mergeChatMessages(prev, [created]));
    } catch (err) {
      setSendError(formatHttpError(err, "Could not send message."));
      throw err;
    }
  };

  return (
    <div className="kb-col kb-narrow">
      {connText && <Notice text={connText} />}
      {!user && authNotice && sendError !== authNotice && (
        <p role="alert" className="kb-alert">
          {authNotice}
        </p>
      )}

      {loading && (
        <>
          <h1>Fan chat</h1>
          <Notice text="Loading chat…" />
        </>
      )}

      {!loading && error && (
        <>
          <h1>Fan chat</h1>
          <Notice text={error} role="alert" onRetry={() => void loadChat()} />
        </>
      )}

      {!loading && !error && (
        <>
          <Chat
            messages={messages.map((m) => ({
              id: m.id,
              name: m.name,
              text: m.text
            }))}
            error={sendError ?? undefined}
            disabled={status === "offline" || !matchId}
            actions={
              !user ? (
                <p className="kb-muted" style={{ margin: 0 }}>
                  <Link to="/login" className="kb-link">
                    Sign in
                  </Link>{" "}
                  to join the live match chat.
                </p>
              ) : undefined
            }
            onSend={handleSend}
          />
          {matchId && (
            <div className="kb-row">
              <button
                type="button"
                className="kb-btn"
                onClick={() => {
                  const shareUrl = `${window.location.origin}/chat?match=${encodeURIComponent(matchId)}`;
                  void (navigator.clipboard?.writeText(shareUrl) ?? Promise.reject(new Error("no clipboard")))
                    .then(() => setShareNote("Invite link copied."))
                    .catch(() => setShareNote(`Share: ${shareUrl}`));
                }}
              >
                Copy invite link
              </button>
              {shareNote && (
                <span role="status" className="kb-muted">
                  {shareNote}
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
