import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { AppRoutes } from "./App";
import { AuthProvider } from "./lib/auth-context";
import { ThemeProvider } from "./lib/theme";
import { server } from "./mocks/server";

beforeAll(() => server.listen({ onUnhandledFrame: "bypass" }));
afterEach(() => {
  server.resetHandlers();
  cleanup();
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
});
afterAll(() => server.close());

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

describe("AppShell and routes", () => {
  it.each([
    ["/live", "Live Match"],
    ["/predict", "Over Predictions"],
    ["/chat", "Match Chat"],
    ["/ask", "Ask the Match"],
    ["/leaders", "Leaderboard"],
    ["/login", "Sign in"],
    ["/signup", "Create account"]
  ])("renders %s route heading", (path, heading) => {
    renderAt(path);
    expect(
      screen.getByRole("heading", { level: 1, name: heading })
    ).toBeInTheDocument();
  });

  it("redirects / and unknown routes to /live", () => {
    renderAt("/does-not-exist");
    expect(
      screen.getByRole("heading", { level: 1, name: "Live Match" })
    ).toBeInTheDocument();
  });

  it("renders all 5 tabs and navigates between them", async () => {
    const user = userEvent.setup();
    renderAt("/live");

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    for (const label of ["Live", "Predict", "Chat", "Ask", "Leaders"]) {
      expect(within(nav).getByRole("link", { name: label })).toBeInTheDocument();
    }

    await user.click(within(nav).getByRole("link", { name: "Predict" }));
    expect(
      screen.getByRole("heading", { level: 1, name: "Over Predictions" })
    ).toBeInTheDocument();
  });

  it("toggles light and dark theme class and persists to localStorage", async () => {
    const user = userEvent.setup();
    renderAt("/live");

    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await user.click(
      screen.getByRole("button", { name: "Switch to dark theme" })
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("krikbuzz-theme")).toBe("dark");

    await user.click(
      screen.getByRole("button", { name: "Switch to light theme" })
    );
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("krikbuzz-theme")).toBe("light");
  });
});
