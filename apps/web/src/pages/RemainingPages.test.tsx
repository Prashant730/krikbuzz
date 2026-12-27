import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { useEffect } from "react";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { useAuthStore } from "@/lib/auth-store";
import { MOCK_USER } from "@/mocks/fixtures";
import { server } from "@/mocks/server";
import { AskPage } from "./AskPage";
import { ChatPage } from "./ChatPage";
import { LeadersPage } from "./LeadersPage";
import { PredictPage } from "./PredictPage";

beforeAll(() => server.listen({ onUnhandledFrame: "bypass" }));
afterEach(() => {
  server.resetHandlers();
  useAuthStore.getState().clearSession();
  vi.unstubAllGlobals();
  cleanup();
});
afterAll(() => server.close());

function SeedAuth({ children }: { children: React.ReactNode }) {
  const { setSession } = useAuth();
  useEffect(() => {
    setSession("tok-123", MOCK_USER);
  }, [setSession]);
  return <>{children}</>;
}

function renderWithAuth(ui: React.ReactElement, signedIn = true) {
  return render(
    <AuthProvider>
      <MemoryRouter>
        {signedIn ? <SeedAuth>{ui}</SeedAuth> : ui}
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("PredictPage", () => {
  it("renders loading, empty predictions, and offline/reconnecting banners", async () => {
    server.use(
      http.get("/api/matches/:id/predictions/me", async () => {
        await delay(40);
        return HttpResponse.json({ predictions: [] });
      })
    );

    const { rerender } = renderWithAuth(<PredictPage />);
    expect(screen.getByText("Loading predictions…")).toBeInTheDocument();
    expect(
      await screen.findByText("You have not submitted any predictions yet.")
    ).toBeInTheDocument();

    rerender(
      <AuthProvider>
        <MemoryRouter>
          <SeedAuth>
            <PredictPage connectionStatus="offline" />
          </SeedAuth>
        </MemoryRouter>
      </AuthProvider>
    );
    expect(
      screen.getByText("You are offline. Live updates will resume when reconnected.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^6-10/ })).toBeDisabled();

    rerender(
      <AuthProvider>
        <MemoryRouter>
          <SeedAuth>
            <PredictPage connectionStatus="reconnecting" />
          </SeedAuth>
        </MemoryRouter>
      </AuthProvider>
    );
    expect(screen.getByText("Reconnecting to live feed…")).toBeInTheDocument();
  });

  it("shows locked prediction after submit", async () => {
    const user = userEvent.setup();
    renderWithAuth(<PredictPage />);

    expect(
      await screen.findByRole("heading", { level: 1, name: "Predict over 14" })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^11\+/ }));

    expect(
      await screen.findByText("Locked. This over has started.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Prediction locked: 11+ runs.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^11\+/ })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: /^11\+/ })).toBeDisabled();
  });

  it("displays 409 message and locks UI when server rejects late prediction", async () => {
    server.use(
      http.post("/api/matches/:id/predictions", () =>
        HttpResponse.json(
          { error: { code: "OVER_LOCKED", message: "Over already started" } },
          { status: 409 }
        )
      )
    );
    const user = userEvent.setup();
    renderWithAuth(<PredictPage />);

    await screen.findByRole("button", { name: /^6-10/ });
    await user.click(screen.getByRole("button", { name: /^6-10/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Over already started"
    );
    expect(
      screen.getByText("Locked. This over has started.")
    ).toBeInTheDocument();
  });

  it("displays 401 error message when predictions/me returns 401", async () => {
    server.use(
      http.get("/api/matches/:id/predictions/me", () =>
        HttpResponse.json(
          { error: { code: "UNAUTHORIZED", message: "Session expired" } },
          { status: 401 }
        )
      )
    );
    renderWithAuth(<PredictPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Session expired"
    );
  });
});

describe("LeadersPage", () => {
  it("handles loading, empty, and error states", async () => {
    server.use(
      http.get("/api/matches/:id/leaderboard", async () => {
        await delay(40);
        return HttpResponse.json({ entries: [] });
      })
    );
    renderWithAuth(<LeadersPage enableSocket={false} />, false);
    expect(screen.getByText("Loading leaderboard…")).toBeInTheDocument();
    expect(
      await screen.findByText("No points yet. Make a prediction to join.")
    ).toBeInTheDocument();
  });

  it("renders ranked entries and handles server error", async () => {
    renderWithAuth(<LeadersPage enableSocket={false} />, false);
    expect(await screen.findByText("Riya Sharma")).toBeInTheDocument();
    expect(screen.getByText("23 points")).toBeInTheDocument();

    cleanup();
    server.use(
      http.get("/api/matches/:id/leaderboard", () =>
        HttpResponse.json(
          { error: { code: "SERVER_ERROR", message: "Leaderboard unavailable" } },
          { status: 500 }
        )
      )
    );
    renderWithAuth(<LeadersPage enableSocket={false} />, false);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Leaderboard unavailable"
    );
  });

  it("updates leaderboard live over WebSocket without refreshing", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: ((e: Event) => void) | null = null;
      onmessage: ((e: MessageEvent<string>) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onclose: ((e: CloseEvent) => void) | null = null;
      private listeners = new Map<string, Array<(e: unknown) => void>>();
      constructor(_url: string) {
        sockets.push(this);
        queueMicrotask(() => this.emit("open", new Event("open")));
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      removeEventListener() {}
      close() {}
      send() {}
      emit(type: string, event: unknown) {
        if (type === "open") this.onopen?.(event as Event);
        if (type === "message") this.onmessage?.(event as MessageEvent<string>);
        for (const fn of this.listeners.get(type) ?? []) fn(event);
      }
    }
    vi.stubGlobal("WebSocket", FakeSocket);

    renderWithAuth(<LeadersPage />, false);
    expect(await screen.findByText("Riya Sharma")).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(sockets.length).toBeGreaterThan(0);
    });

    act(() => {
      sockets[0]?.emit(
        "message",
        new MessageEvent("message", {
          data: JSON.stringify({
            type: "leaderboard",
            matchId: "demo",
            entries: [
              {
                rank: 1,
                userId: "u-live",
                name: "Live Leader",
                points: 99,
                exactHits: 9,
                adjacentHits: 3,
                totalScored: 12
              }
            ]
          })
        })
      );
    });

    expect(await screen.findByText("Live Leader")).toBeInTheDocument();
    expect(screen.getByText("99 points")).toBeInTheDocument();
  });
});

describe("ChatPage", () => {
  it("renders HTML/script payloads strictly as plain text", async () => {
    const xssPayload = "<img src=x onerror=alert(1)><script>evil()</script>";
    server.use(
      http.get("/api/matches/:id/chat", () =>
        HttpResponse.json({
          messages: [
            {
              type: "chat",
              id: "xss-1",
              matchId: "demo",
              userId: "u9",
              name: "Mallory",
              text: xssPayload,
              createdAt: "2026-12-26T12:00:00.000Z"
            }
          ]
        })
      )
    );

    const { container } = renderWithAuth(<ChatPage enableSocket={false} />, false);
    expect(await screen.findByText(xssPayload)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  it("receives other fans' chat messages live over WebSocket without duplicates", async () => {
    const sockets: FakeSocket[] = [];
    class FakeSocket {
      static OPEN = 1;
      readyState = 1;
      onopen: ((e: Event) => void) | null = null;
      onmessage: ((e: MessageEvent<string>) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      onclose: ((e: CloseEvent) => void) | null = null;
      private listeners = new Map<string, Array<(e: unknown) => void>>();
      constructor(_url: string) {
        sockets.push(this);
        queueMicrotask(() => this.emit("open", new Event("open")));
      }
      addEventListener(type: string, fn: (e: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      removeEventListener() {}
      close() {}
      send() {}
      emit(type: string, event: unknown) {
        if (type === "open") this.onopen?.(event as Event);
        if (type === "message") this.onmessage?.(event as MessageEvent<string>);
        for (const fn of this.listeners.get(type) ?? []) fn(event);
      }
    }
    vi.stubGlobal("WebSocket", FakeSocket);

    renderWithAuth(<ChatPage />, false);
    expect(await screen.findByText("What a six over long-on!")).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(sockets.length).toBeGreaterThan(0);
    });

    act(() => {
      const payload = JSON.stringify({
        type: "chat",
        id: "chat-live-1",
        matchId: "demo",
        userId: "u-other",
        name: "Other Fan",
        text: "Coming in live!",
        createdAt: "2026-12-26T12:01:00.000Z"
      });
      sockets[0]?.emit("message", new MessageEvent("message", { data: payload }));
      sockets[0]?.emit("message", new MessageEvent("message", { data: payload }));
    });

    expect(await screen.findAllByText("Coming in live!")).toHaveLength(1);
    expect(screen.getByText("Other Fan")).toBeInTheDocument();
  });

  it("shows empty, 422 moderation, and 429 rate-limit messages", async () => {
    server.use(
      http.get("/api/matches/:id/chat", () => HttpResponse.json({ messages: [] })),
      http.post("/api/matches/:id/chat", () =>
        HttpResponse.json(
          {
            error: {
              code: "MODERATION_BLOCKED",
              message: "Message blocked by moderation"
            }
          },
          { status: 422 }
        )
      )
    );
    const user = userEvent.setup();
    renderWithAuth(<ChatPage enableSocket={false} />);

    expect(
      await screen.findByText("No messages yet. Start the chat.")
    ).toBeInTheDocument();

    const input = screen.getByLabelText("Write a message");
    await user.type(input, "bad message{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Message blocked by moderation"
    );

    server.use(
      http.post("/api/matches/:id/chat", () =>
        HttpResponse.json(
          {
            error: {
              code: "RATE_LIMITED",
              message: "Too many messages. Slow down."
            }
          },
          { status: 429 }
        )
      )
    );
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many messages. Slow down."
    );
  });
});

describe("AskPage", () => {
  it("submits suggestion chips and shows empty, 401, and 429 states", async () => {
    const user = userEvent.setup();
    renderWithAuth(<AskPage />);

    expect(
      await screen.findByText("No questions asked yet. Try a quick prompt above.")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "What is the score?" }));
    await user.click(screen.getByRole("button", { name: "Ask" }));

    expect(
      await screen.findByText("Bengaluru Bolts are 112/3 in 12.4 overs.")
    ).toBeInTheDocument();

    server.use(
      http.post("/api/matches/:id/ask", () =>
        HttpResponse.json(
          { error: { code: "RATE_LIMITED", message: "Ask limit reached" } },
          { status: 429 }
        )
      )
    );
    await user.type(screen.getByLabelText("Who is the top scorer?"), "Top scorer?");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ask limit reached");

    server.use(
      http.post("/api/matches/:id/ask", () =>
        HttpResponse.json(
          { error: { code: "UNAUTHORIZED", message: "Please sign in" } },
          { status: 401 }
        )
      )
    );
    await user.click(screen.getByRole("button", { name: "Ask" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Please sign in");
  });
});
