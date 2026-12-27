import {
  BallsResponseSchema,
  createInitialMatchState,
  getMatchTeams,
  MatchesResponseSchema,
  replayBalls,
  toScoreSummary,
  WsMessageSchema,
  type BallMessage,
  type ChatMessage,
  type CommentaryMessage,
  type LeaderboardEntry,
  type MatchSummary,
  type SummaryWsMessage
} from "@krikbuzz/shared";
import ReconnectingWebSocket from "partysocket/ws";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiRequest, formatHttpError, getWsBaseUrl } from "@/lib/api-fetch";
import { buildWsUrl, mergeBalls, type BallBufferState } from "@/lib/match-state";
import type { ConnectionState } from "@/lib/use-online-status";

const POLL_INTERVAL_MS = 2000;
const FAILURES_BEFORE_POLL = 2;

export interface UseLiveMatchOptions {
  matchId?: string;
  wsBaseUrl?: string;
  enableSocket?: boolean;
  onChat?: (msg: ChatMessage) => void;
  onLeaderboard?: (entries: LeaderboardEntry[]) => void;
  onSummary?: (msg: SummaryWsMessage) => void;
  externalCommentary?: Record<number, CommentaryMessage>;
}

export interface UseLiveMatchResult {
  matches: MatchSummary[];
  match: MatchSummary | null;
  balls: BallMessage[];
  commentaryBySeq: Record<number, CommentaryMessage>;
  latestSummary: SummaryWsMessage | null;
  connectionStatus: ConnectionState;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export function useLiveMatch(
  options: UseLiveMatchOptions = {}
): UseLiveMatchResult {
  const {
    matchId: requestedMatchId,
    wsBaseUrl,
    enableSocket = true,
    onChat,
    onLeaderboard,
    onSummary,
    externalCommentary
  } = options;

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [match, setMatch] = useState<MatchSummary | null>(null);
  const [buffer, setBuffer] = useState<BallBufferState>({
    cycle: 1,
    lastSeq: 0,
    balls: []
  });
  const [commentaryBySeq, setCommentaryBySeq] = useState<
    Record<number, CommentaryMessage>
  >(externalCommentary ?? {});
  const [latestSummary, setLatestSummary] = useState<SummaryWsMessage | null>(
    null
  );
  const [connectionStatus, setConnectionStatus] =
    useState<ConnectionState>("online");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const bufferRef = useRef<BallBufferState>(buffer);
  const matchIdRef = useRef<string | null>(null);
  const onChatRef = useRef(onChat);
  const onLeaderboardRef = useRef(onLeaderboard);
  const onSummaryRef = useRef(onSummary);
  onChatRef.current = onChat;
  onLeaderboardRef.current = onLeaderboard;
  onSummaryRef.current = onSummary;

  const applyIncomingBalls = useCallback(
    (incoming: BallMessage[], matchId: string, signal?: AbortSignal) => {
      const merged = mergeBalls(bufferRef.current, incoming);
      bufferRef.current = merged.next;
      setBuffer(merged.next);

      if (merged.reset) {
        setCommentaryBySeq({});
        setLatestSummary(null);
      }

      if (merged.gapFromSeq !== null) {
        const sinceSeq = merged.gapFromSeq;
        void apiRequest<unknown>(
          `/api/matches/${encodeURIComponent(matchId)}/balls?since=${sinceSeq}`,
          { signal }
        )
          .then((raw) => {
            if (signal?.aborted) return;
            const parsed = BallsResponseSchema.parse(raw);
            if (parsed.balls.length > 0) {
              const filled = mergeBalls(bufferRef.current, parsed.balls);
              bufferRef.current = filled.next;
              setBuffer(filled.next);
            }
          })
          .catch(() => {
            // Next WS message or poll will retry filling any remaining gap
          });
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let socket: ReconnectingWebSocket | null = null;
    let failures = 0;

    const stopPolling = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPolling = (matchId: string) => {
      if (pollTimer !== null) return;
      pollTimer = setInterval(() => {
        void apiRequest<unknown>(
          `/api/matches/${encodeURIComponent(matchId)}/balls?since=${bufferRef.current.lastSeq}`,
          { signal: controller.signal }
        )
          .then((raw) => {
            if (controller.signal.aborted) return;
            const parsed = BallsResponseSchema.parse(raw);
            if (parsed.balls.length > 0) {
              applyIncomingBalls(parsed.balls, matchId, controller.signal);
            }
          })
          .catch(() => {
            // Keep polling silently while socket is down
          });
      }, POLL_INTERVAL_MS);
    };

    const init = async () => {
      setLoading(true);
      setError(null);
      setCommentaryBySeq({});
      setLatestSummary(null);
      try {
        const rawMatches = await apiRequest<unknown>("/api/matches", {
          signal: controller.signal
        });
        const { matches: fetchedMatches } = MatchesResponseSchema.parse(rawMatches);
        const current =
          (requestedMatchId
            ? fetchedMatches.find((m) => m.id === requestedMatchId)
            : undefined) ??
          fetchedMatches[0] ??
          null;
        if (controller.signal.aborted) return;

        setMatches(fetchedMatches);
        setMatch(current);
        if (!current) {
          matchIdRef.current = null;
          bufferRef.current = { cycle: 1, lastSeq: 0, balls: [] };
          setBuffer(bufferRef.current);
          return;
        }

        matchIdRef.current = current.id;
        const rawBalls = await apiRequest<unknown>(
          `/api/matches/${encodeURIComponent(current.id)}/balls?since=${current.cycleStartSeq}`,
          { signal: controller.signal }
        );
        const parsedBalls = BallsResponseSchema.parse(rawBalls);
        if (controller.signal.aborted) return;

        const initialBuffer: BallBufferState = {
          cycle: current.cycle,
          lastSeq: Math.max(
            current.cycleStartSeq,
            ...parsedBalls.balls.map((b) => b.seq)
          ),
          balls: [...parsedBalls.balls].sort((a, b) => a.seq - b.seq)
        };
        bufferRef.current = initialBuffer;
        setBuffer(initialBuffer);

        if (enableSocket && typeof WebSocket !== "undefined") {
          const base = wsBaseUrl ?? getWsBaseUrl();
          socket = new ReconnectingWebSocket(
            () => buildWsUrl(base, current.id, bufferRef.current.lastSeq),
            undefined,
            {
              minReconnectionDelay: 500,
              maxReconnectionDelay: 4000,
              reconnectionDelayGrowFactor: 1.5
            }
          );

          socket.addEventListener("open", () => {
            if (controller.signal.aborted) return;
            failures = 0;
            stopPolling();
            setConnectionStatus("online");
          });

          const onDisconnect = () => {
            if (controller.signal.aborted) return;
            failures += 1;
            setConnectionStatus("reconnecting");
            if (failures >= FAILURES_BEFORE_POLL) {
              startPolling(current.id);
            }
          };

          socket.addEventListener("error", onDisconnect);
          socket.addEventListener("close", onDisconnect);

          socket.addEventListener("message", (event: MessageEvent<unknown>) => {
            if (controller.signal.aborted) return;
            if (typeof event.data !== "string") return;
            let rawJson: unknown;
            try {
              rawJson = JSON.parse(event.data);
            } catch {
              return;
            }
            const parsed = WsMessageSchema.safeParse(rawJson);
            if (!parsed.success) return;

            const msg = parsed.data;
            switch (msg.type) {
              case "ball":
                applyIncomingBalls([msg], current.id, controller.signal);
                break;
              case "commentary":
                setCommentaryBySeq((prev) => ({ ...prev, [msg.seq]: msg }));
                break;
              case "chat":
                onChatRef.current?.(msg);
                break;
              case "leaderboard":
                onLeaderboardRef.current?.(msg.entries);
                break;
              case "summary":
                setLatestSummary(msg);
                onSummaryRef.current?.(msg);
                break;
            }
          });
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(formatHttpError(err, "Could not load live match."));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void init();

    return () => {
      controller.abort();
      stopPolling();
      socket?.close();
    };
  }, [applyIncomingBalls, attempt, enableSocket, requestedMatchId, wsBaseUrl]);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  const liveMatch = useMemo<MatchSummary | null>(() => {
    if (!match) return null;
    if (buffer.balls.length === 0) return match;
    try {
      const { teamA, teamB } = getMatchTeams(match.id);
      const base = createInitialMatchState({
        teamA,
        teamB,
        cycle: buffer.cycle,
        oversPerInnings: match.oversPerInnings,
        lastSeq: match.cycleStartSeq
      });
      const replayed = replayBalls(base, buffer.balls);
      return {
        ...match,
        cycle: buffer.cycle,
        lastSeq: buffer.lastSeq,
        status: replayed.status,
        score: toScoreSummary(replayed)
      };
    } catch {
      return match;
    }
  }, [match, buffer]);

  const mergedMatches = useMemo<MatchSummary[]>(() => {
    if (!liveMatch) return matches;
    return matches.map((m) => (m.id === liveMatch.id ? liveMatch : m));
  }, [liveMatch, matches]);

  return {
    matches: mergedMatches,
    match: liveMatch,
    balls: buffer.balls,
    commentaryBySeq: externalCommentary
      ? { ...externalCommentary, ...commentaryBySeq }
      : commentaryBySeq,
    latestSummary,
    connectionStatus,
    loading,
    error,
    retry
  };
}
