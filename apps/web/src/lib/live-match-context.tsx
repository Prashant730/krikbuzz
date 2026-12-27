import type { ChatMessage, LeaderboardEntry } from "@krikbuzz/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  type ReactNode
} from "react";
import { useLiveMatch, type UseLiveMatchResult } from "@/hooks/useLiveMatch";

type ChatListener = (msg: ChatMessage) => void;
type LeaderboardListener = (entries: LeaderboardEntry[]) => void;

export interface LiveMatchContextValue {
  live: UseLiveMatchResult;
  subscribeChat: (listener: ChatListener) => () => void;
  subscribeLeaderboard: (listener: LeaderboardListener) => () => void;
}

const LiveMatchContext = createContext<LiveMatchContextValue | null>(null);

export function LiveMatchProvider({ children }: { children: ReactNode }) {
  const chatListenersRef = useRef(new Set<ChatListener>());
  const leaderboardListenersRef = useRef(new Set<LeaderboardListener>());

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
    enableSocket: true,
    onChat,
    onLeaderboard
  });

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
      value={{ live, subscribeChat, subscribeLeaderboard }}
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
