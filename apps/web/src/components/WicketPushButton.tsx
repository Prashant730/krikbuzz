import { Bell } from "lucide-react";
import { useState } from "react";

export function urlBase64ToUint8Array(
  base64String: string
): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

async function subscribe() {
  if (!("serviceWorker" in navigator)) return;
  const res = await fetch("/api/push/key");
  const { publicKey } = (await res.json()) as { publicKey: string | null };
  if (!publicKey) throw new Error("Push is not configured");
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey)
  });
  const saved = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription)
  });
  if (!saved.ok) throw new Error("Subscription failed");
}

export function WicketPushButton() {
  const [status, setStatus] = useState<
    "idle" | "enabled" | "denied" | "unsupported"
  >(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      return "unsupported";
    }
    if (Notification.permission === "denied") return "denied";
    return "idle";
  });

  if (status === "unsupported") return null;

  const handleEnable = async () => {
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        await subscribe();
        setStatus("enabled");
      } else if (result === "denied") setStatus("denied");
      else setStatus("idle");
    } catch {
      setStatus("idle");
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
