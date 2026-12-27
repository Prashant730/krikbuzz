import type { BallMessage, User } from "@krikbuzz/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useEffect } from "react";
import { MemoryRouter } from "react-router";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi
} from "vitest";
import { AppRoutes } from "@/App";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import { useAuthStore } from "@/lib/auth-store";
import { ThemeProvider } from "@/lib/theme";
import { MOCK_BALLS, MOCK_USER } from "@/mocks/fixtures";
import { server } from "@/mocks/server";
import { AdminPage } from "./AdminPage";

const ADMIN_USER: User = {
  id: "admin-1",
  email: "admin@krikbuzz.local",
  name: "Match Admin",
  role: "ADMIN"
};

const OVERVIEW = {
  matchId: "demo",
  simulatorEnabled: true,
  redisConfigured: false,
  ai: {
    groqConfigured: true,
    groqModel: "openai/gpt-oss-20b",
    geminiConfigured: true,
    geminiModel: "gemini-3.5-flash-lite"
  },
  realtime: {
    wsClients: 7,
    pushSubscriptions: 2
  },
  totals: {
    users: 11,
    balls: 162,
    predictions: 30,
    chatMessages: 14,
    summaries: 2
  }
};

beforeAll(() => {
  vi.stubGlobal("WebSocket", undefined);
  server.listen({ onUnhandledFrame: "bypass" });
});

afterEach(() => {
  server.resetHandlers();
  useAuthStore.getState().clearSession();
  cleanup();
  window.localStorage.clear();
});

afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

function SeedUser({
  user,
  children
}: {
  user: User;
  children: React.ReactNode;
}) {
  const { setSession } = useAuth();
  useEffect(() => {
    setSession("tok-test", user);
  }, [setSession, user]);
  return <>{children}</>;
}

function renderAdmin(user?: User) {
  return render(
    <AuthProvider>
      <MemoryRouter>
        {user ? (
          <SeedUser user={user}>
            <AdminPage />
          </SeedUser>
        ) : (
          <AdminPage />
        )}
      </MemoryRouter>
    </AuthProvider>
  );
}

describe("AdminPage and Admin nav tab", () => {
  it("prompts signed-out users to sign in and hides Admin tab", () => {
    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={["/admin"]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Admin panel" })
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).getByRole("link", { name: "Sign in" })
    ).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).queryByRole("link", { name: "Admin" })).toBeNull();
  });

  it("shows 403 access denied notice for FAN users and hides Admin tab", () => {
    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={["/admin"]}>
            <SeedUser user={MOCK_USER}>
              <AppRoutes />
            </SeedUser>
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );

    expect(
      screen.getByText(/Admin access required \(403\)/)
    ).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).queryByRole("link", { name: "Admin" })).toBeNull();
  });

  it("shows Admin tab for ADMIN users and loads live overview telemetry", async () => {
    server.use(
      http.get("/api/admin/overview", () => HttpResponse.json(OVERVIEW))
    );

    render(
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={["/admin"]}>
            <SeedUser user={ADMIN_USER}>
              <AppRoutes />
            </SeedUser>
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    );

    const nav = await screen.findByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Admin" })).toBeInTheDocument();
    expect(await screen.findByText("openai/gpt-oss-20b")).toBeInTheDocument();
    expect(screen.getByText("gemini-3.5-flash-lite")).toBeInTheDocument();
    expect(screen.getByText("162")).toBeInTheDocument();
    expect(screen.getByText("Single-instance")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
  });

  it("triggers random and forced simulate calls and shows last ball seq", async () => {
    const receivedBodies: unknown[] = [];
    const baseBall = MOCK_BALLS[0]!;
    let nextSeq = 500;
    const matchIdSeen: string[] = [];

    server.use(
      http.get("/api/admin/overview", () => HttpResponse.json(OVERVIEW)),
      http.post("/api/matches/:id/simulate", async ({ params, request }) => {
        matchIdSeen.push(String(params.id));
        const body = (await request.json()) as { outcome?: string };
        receivedBodies.push(body);
        nextSeq += 1;
        const ball: BallMessage = {
          ...baseBall,
          seq: nextSeq,
          runsBat: body.outcome === "four" ? 4 : 1,
          extraType: null,
          extraRuns: 0,
          isLegal: true,
          wicket: null
        };
        return HttpResponse.json({ ball }, { status: 201 });
      })
    );

    const user = userEvent.setup();
    renderAdmin(ADMIN_USER);

    await screen.findByText("openai/gpt-oss-20b");
    await user.click(
      screen.getByRole("button", { name: "Next ball (random)" })
    );
    expect(await screen.findByText(/Seq 501/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Four" }));
    expect(await screen.findByText(/Seq 502.*Four runs/)).toBeInTheDocument();

    expect(receivedBodies).toEqual([{}, { outcome: "four" }]);
    expect(matchIdSeen[0]).toBeTruthy();
  });

  it("shows 409 INVALID_FOR_FREE_HIT error alert and handles health check", async () => {
    server.use(
      http.get("/api/admin/overview", () => HttpResponse.json(OVERVIEW)),
      http.post("/api/matches/:id/simulate", () =>
        HttpResponse.json(
          {
            error: {
              code: "INVALID_FOR_FREE_HIT",
              message: "Only run out is allowed on a free hit."
            }
          },
          { status: 409 }
        )
      )
    );

    const user = userEvent.setup();
    renderAdmin(ADMIN_USER);

    await screen.findByText("openai/gpt-oss-20b");
    await user.click(screen.getByRole("button", { name: "Bowled" }));
    expect(
      await screen.findByText("Only run out is allowed on a free hit.")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Check health" }));
    expect(await screen.findByText("API healthy (ok).")).toBeInTheDocument();
  });
});
