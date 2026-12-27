import {
  DEMO_MATCH_ID,
  MatchesResponseSchema,
  type ChatMessage,
  type LeaderboardEntry,
  type MatchSummary
} from "@krikbuzz/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from "react";
import { useLiveMatch, type UseLiveMatchResult } from "@/hooks/useLiveMatch";
import { apiRequest } from "@/lib/api-fetch";

type ChatListener = (msg: ChatMessage) => void;
type LeaderboardListener = (entries: LeaderboardEntry[]) => void;

const MATCH_STORAGE_KEY = "krikbuzz-match-id";

function readInitialMatchId(): string {
  if (typeof window === "undefined") return DEMO_MATCH_ID;
  try {
    const param = new URLSearchParams(window.location.search).get("match")?.trim();
    if (param) return param;
    const saved = window.localStorage.getItem(MATCH_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore storage errors
  }
  return DEMO_MATCH_ID;
}

export interface LiveMatchContextValue {
  live: UseLiveMatchResult;
  matches: MatchSummary[];
  selectedMatchId: string;
  setSelectedMatchId: (matchId: string) => void;
  subscribeChat: (listener: ChatListener) => () => void;
  subscribeLeaderboard: (listener: LeaderboardListener) => () => void;
}

const LiveMatchContext = createContext<LiveMatchContextValue | null>(null);

export function LiveMatchProvider({ children }: { children: ReactNode }) {
  const [selectedMatchId, setSelectedMatchIdState] = useState<string>(
    readInitialMatchId
  );
  const [polledMatches, setPolledMatches] = useState<MatchSummary[]>([]);
  const chatListenersRef = useRef(new Set<ChatListener>());
  const leaderboardListenersRef = useRef(new Set<LeaderboardListener>());

  const setSelectedMatchId = useCallback((nextId: string) => {
    setSelectedMatchIdState(nextId);
    try {
      window.localStorage.setItem(MATCH_STORAGE_KEY, nextId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const onChat = useCallback((msg: ChatMessage) => {
    for (const listener of chatListenersRef.current) {
      listener(msg);
    }
  }, []);

  const onLeaderboard = useCallback((entries: LeaderboardEntry[]) => {
    for (const listener of leaderboardListenersRef.current) {
      listener(entries);
    }
  }, []);

  const live = useLiveMatch({
    matchId: selectedMatchId,
    enableSocket: true,
    onChat,
    onLeaderboard
  });

  // Refresh other matches' scores periodically when multiple matches are live
  useEffect(() => {
    if (live.matches.length <= 1) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      void apiRequest<unknown>("/api/matches", { signal: controller.signal })
        .then((raw) => {
          if (controller.signal.aborted) return;
          const parsed = MatchesResponseSchema.parse(raw);
          setPolledMatches(parsed.matches);
        })
        .catch(() => {
          // ignore transient poll errors
        });
    }, 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [live.matches.length]);

  const baseMatches = polledMatches.length > 0 ? polledMatches : live.matches;
  const matches = live.match
    ? baseMatches.map((m) => (m.id === live.match!.id ? live.match! : m))
    : baseMatches;

  const subscribeChat = useCallback((listener: ChatListener) => {
    chatListenersRef.current.add(listener);
    return () => {
      chatListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeLeaderboard = useCallback((listener: LeaderboardListener) => {
    leaderboardListenersRef.current.add(listener);
    return () => {
      leaderboardListenersRef.current.delete(listener);
    };
  }, []);

  return (
    <LiveMatchContext.Provider
      value={{
        live,
        matches,
        selectedMatchId: live.match?.id ?? selectedMatchId,
        setSelectedMatchId,
        subscribeChat,
        subscribeLeaderboard
      }}
    >
      {children}
    </LiveMatchContext.Provider>
  );
}

export function useOptionalLiveMatchContext(): LiveMatchContextValue | null {
  return useContext(LiveMatchContext);
}

export function useLiveChatSubscription(
  listener: ChatListener,
  enabled: boolean
): void {
  const ctx = useOptionalLiveMatchContext();
  useEffect(() => {
    if (!ctx || !enabled) return;
    return ctx.subscribeChat(listener);
  }, [ctx, enabled, listener]);
}

export function useLiveLeaderboardSubscription(
  listener: LeaderboardListener,
  enabled: boolean
): void {
  const ctx = useOptionalLiveMatchContext();
  useEffect(() => {
    if (!ctx || !enabled) return;
    return ctx.subscribeLeaderboard(listener);
  }, [ctx, enabled, listener]);
}
