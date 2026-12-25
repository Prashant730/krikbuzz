import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { useEffect } from "react";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
    expect(screen.getByLabelText("Loading predictions")).toBeInTheDocument();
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
      screen.getByText("Offline — showing last known data.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Lock prediction" })
    ).toBeDisabled();

    rerender(
      <AuthProvider>
        <MemoryRouter>
          <SeedAuth>
            <PredictPage connectionStatus="reconnecting" />
          </SeedAuth>
        </MemoryRouter>
      </AuthProvider>
    );
    expect(
      screen.getByText("Reconnecting to live match…")
    ).toBeInTheDocument();
  });

  it("shows locked prediction after submit and handles 409/401 errors", async () => {
    const user = userEvent.setup();
    renderWithAuth(<PredictPage />);

    expect(
      await screen.findByRole("heading", { name: "Innings 2 · Over 14" })
    ).toBeInTheDocument();
    await user.click(screen.getByText("11+ runs"));
    await user.click(screen.getByRole("button", { name: "Lock prediction" }));

    expect(await screen.findByText("Locked")).toBeInTheDocument();
    expect(
      screen.getByText("Prediction locked: 11+ runs.")
    ).toBeInTheDocument();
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

    await screen.findByRole("button", { name: "Lock prediction" });
    await user.click(screen.getByRole("button", { name: "Lock prediction" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Over already started"
    );
    expect(screen.getByText("Locked")).toBeInTheDocument();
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
  it("handles loading, data, empty, and error states", async () => {
    server.use(
      http.get("/api/matches/:id/leaderboard", async () => {
        await delay(40);
        return HttpResponse.json({ entries: [] });
      })
    );
    renderWithAuth(<LeadersPage />, false);
    expect(screen.getByLabelText("Loading leaderboard")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "No scored predictions yet. Be the first on the board!"
      )
    ).toBeInTheDocument();
  });

  it("renders ranked entries and handles server error", async () => {
    renderWithAuth(<LeadersPage />, false);
    expect(await screen.findByText("Riya Sharma")).toBeInTheDocument();
    expect(screen.getByText("23")).toBeInTheDocument();

    cleanup();
    server.use(
      http.get("/api/matches/:id/leaderboard", () =>
        HttpResponse.json(
          { error: { code: "SERVER_ERROR", message: "Leaderboard unavailable" } },
          { status: 500 }
        )
      )
    );
    renderWithAuth(<LeadersPage />, false);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Leaderboard unavailable"
    );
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
              matchId: "demo-match",
              userId: "u9",
              name: "Mallory",
              text: xssPayload,
              createdAt: "2026-12-26T12:00:00.000Z"
            }
          ]
        })
      )
    );

    const { container } = renderWithAuth(<ChatPage />, false);
    expect(await screen.findByText(xssPayload)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  it("shows empty, 422 moderation, and 429 rate-limit messages", async () => {
    server.use(
      http.get("/api/matches/:id/chat", () => HttpResponse.json({ messages: [] })),
      http.post("/api/matches/:id/chat", () =>
        HttpResponse.json(
          { error: { code: "MODERATION_BLOCKED", message: "Message blocked by moderation" } },
          { status: 422 }
        )
      )
    );
    const user = userEvent.setup();
    renderWithAuth(<ChatPage />);

    expect(
      await screen.findByText("No messages yet. Start the conversation!")
    ).toBeInTheDocument();

    const input = screen.getByLabelText("Message");
    await user.type(input, "bad message{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Message blocked by moderation"
    );

    server.use(
      http.post("/api/matches/:id/chat", () =>
        HttpResponse.json(
          { error: { code: "RATE_LIMITED", message: "Too many messages. Slow down." } },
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
    await user.type(screen.getByLabelText("Your question"), "Top scorer?");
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
