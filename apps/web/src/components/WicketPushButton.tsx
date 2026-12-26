import { Bell } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";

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
      <p className="text-xs text-muted-foreground" role="status">
        Wicket alerts blocked — enable notifications in browser settings.
      </p>
    );
  }

  return (
    <Button
      variant={status === "enabled" ? "secondary" : "outline"}
      size="sm"
      disabled={status === "enabled"}
      onClick={() => void handleEnable()}
    >
      <Bell className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{status === "enabled" ? "Wicket alerts on" : "Wicket alerts"}</span>
    </Button>
  );
}
