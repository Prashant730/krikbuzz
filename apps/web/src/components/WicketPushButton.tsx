import { Bell } from "lucide-react";
import { useEffect, useState } from "react";
import { getApiBaseUrl } from "@/lib/api-fetch";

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
  const base = getApiBaseUrl();
  const res = await fetch(`${base}/api/push/key`);
  const { publicKey } = (await res.json()) as { publicKey: string | null };
  if (!publicKey) throw new Error("Wicket alerts are not configured on this server.");
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey)
  });
  const saved = await fetch(`${base}/api/push/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription)
  });
  if (!saved.ok) throw new Error("Could not save wicket alert subscription.");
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
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("Notification" in window) ||
      Notification.permission !== "granted" ||
      !("serviceWorker" in navigator)
    ) {
      return;
    }
    let cancelled = false;
    void navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!cancelled && sub) setStatus("enabled");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (status === "unsupported") return null;

  const handleEnable = async () => {
    setNotice(null);
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        await subscribe();
        setStatus("enabled");
      } else if (result === "denied") {
        setStatus("denied");
      } else {
        setStatus("idle");
      }
    } catch (err) {
      setStatus("idle");
      setNotice(
        err instanceof Error
          ? err.message
          : "Could not enable wicket alerts right now."
      );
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
    <div className="kb-col" style={{ gap: 6 }}>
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
      {notice && (
        <p className="kb-muted" role="status" style={{ margin: 0, fontSize: 13 }}>
          {notice}
        </p>
      )}
    </div>
  );
}
