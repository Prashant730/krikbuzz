import { ApiErrorSchema } from "@krikbuzz/shared";
import { useAuthStore } from "@/lib/auth-store";

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export async function parseErrorResponse(res: Response): Promise<HttpError> {
  try {
    const json: unknown = await res.json();
    const parsed = ApiErrorSchema.safeParse(json);
    if (parsed.success) {
      return new HttpError(
        res.status,
        parsed.data.error.code,
        parsed.data.error.message
      );
    }
  } catch {
    // ignore non-JSON body
  }
  return new HttpError(
    res.status,
    `HTTP_${res.status}`,
    res.statusText || "Request failed"
  );
}

export function formatHttpError(err: unknown, fallback: string): string {
  if (!(err instanceof HttpError)) return fallback;
  switch (err.status) {
    case 401:
      return err.message || "Please sign in to continue.";
    case 409:
      return err.message || "Predictions for this over are already locked.";
    case 422:
      return err.message || "Your message was blocked by moderation.";
    case 429:
      return (
        err.message || "Too many requests. Please wait a moment and try again."
      );
    default:
      return err.message || fallback;
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return configured ? configured.replace(/\/+$/, "") : "";
}

export function getWsBaseUrl(): string {
  const configured = import.meta.env.VITE_WS_BASE_URL as string | undefined;
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window === "undefined") return "ws://localhost:3000";
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}`;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const effectiveToken =
    options.token !== undefined ? options.token : useAuthStore.getState().token;
  if (effectiveToken) {
    headers.Authorization = `Bearer ${effectiveToken}`;
  }

  const url = /^https?:\/\//.test(path) ? path : `${getApiBaseUrl()}${path}`;
  const res = await fetch(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal
  });

  if (!res.ok) {
    const err = await parseErrorResponse(res);
    if (res.status === 401 && effectiveToken) {
      useAuthStore.getState().clearSession(err.message || "Please sign in again.");
    }
    throw err;
  }
  return (await res.json()) as T;
}
