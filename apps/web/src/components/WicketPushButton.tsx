import { Bell } from "lucide-react";
import { useState } from "react";

export function WicketPushButton() {
  const [status, setStatus] = useState<
    "idle" | "enabled" | "denied" | "unsupported"
  >(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return "unsupported";
    }
    if (Notification.permission === "denied") return "denied";
    if (Notification.permission === "granted") return "enabled";
    return "idle";
  });

  if (status === "unsupported") return null;

  const handleEnable = async () => {
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") setStatus("enabled");
      else if (result === "denied") setStatus("denied");
      else setStatus("idle");
    } catch {
      setStatus("denied");
    }
  };

  if (status === "denied") {
    return (
      <p className="kb-muted" role="status" style={{ margin: 0 }}>
        Wicket alerts blocked — enable notifications in browser settings.
      </p>
    );
  }

  return (
    <button
      type="button"
      className="kb-btn"
      disabled={status === "enabled"}
      aria-pressed={status === "enabled"}
      onClick={() => void handleEnable()}
    >
      <Bell size={16} aria-hidden />
      <span>{status === "enabled" ? "Wicket alerts on" : "Wicket alerts"}</span>
    </button>
  );
}
