import { RefreshCw, WifiOff } from "lucide-react";
import type { ConnectionState } from "@/lib/use-online-status";

interface ConnectionBannerProps {
  status: ConnectionState;
}

export function ConnectionBanner({ status }: ConnectionBannerProps) {
  if (status === "online") return null;

  const isOffline = status === "offline";
  return (
    <div
      role="status"
      aria-live="polite"
      className={
        isOffline
          ? "flex items-center gap-2 rounded-full border-2 border-border bg-[var(--coral)] px-4 py-2 text-xs font-bold text-[#16121f]"
          : "flex items-center gap-2 rounded-full border-2 border-border bg-[var(--butter)] px-4 py-2 text-xs font-bold text-[#16121f]"
      }
    >
      {isOffline ? (
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <RefreshCw
          className="h-3.5 w-3.5 shrink-0 animate-spin"
          aria-hidden="true"
        />
      )}
      <span>
        {isOffline
          ? "Offline — showing last known data."
          : "Reconnecting to live match…"}
      </span>
    </div>
  );
}
