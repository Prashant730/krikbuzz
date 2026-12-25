import { useEffect, useState } from "react";

export type ConnectionState = "online" | "offline" | "reconnecting";

export function useOnlineStatus(override?: ConnectionState): ConnectionState {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === "undefined" ? true : navigator.onLine
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  if (override) return override;
  return isOnline ? "online" : "offline";
}
