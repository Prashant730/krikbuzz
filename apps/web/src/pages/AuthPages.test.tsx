import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AppRoutes } from "@/App";
import { AuthProvider } from "@/lib/auth-context";
import { useAuthStore } from "@/lib/auth-store";
import { ThemeProvider } from "@/lib/theme";
import { server } from "@/mocks/server";

beforeAll(() => {
  vi.stubGlobal("WebSocket", undefined);
  server.listen({ onUnhandledFrame: "bypass" });
});
afterEach(() => {
  server.resetHandlers();
  useAuthStore.getState().clearSession();
  cleanup();
});
afterAll(() => {
  server.close();
  vi.unstubAllGlobals();
});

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

describe("AuthPages", () => {
  it("shows validation errors on empty login submit", async () => {
    const user = userEvent.setup();
    renderAt("/login");

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
  });

  it("shows loading state and navigates on successful login", async () => {
    server.use(
      http.post("/api/auth/login", async () => {
        await delay(80);
        return HttpResponse.json({
          token: "tok",
          user: {
            id: "u1",
            email: "fan@krikbuzz.local",
            name: "Riya Sharma",
            role: "FAN"
          }
        });
      })
    );

    const user = userEvent.setup();
    renderAt("/login");

    await user.type(screen.getByLabelText("Email"), "fan@krikbuzz.local");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    expect(await screen.findByTestId("score-total")).toHaveTextContent("112/3");
    expect(screen.getByText("Riya Sharma")).toBeInTheDocument();
  });

  it("displays 401 server error on wrong login credentials", async () => {
    const user = userEvent.setup();
    renderAt("/login");

    await user.type(screen.getByLabelText("Email"), "fan@krikbuzz.local");
    await user.type(screen.getByLabelText("Password"), "wrongpass");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid email or password"
    );
  });

  it("shows signup validation errors for short password and blank name", async () => {
    const user = userEvent.setup();
    renderAt("/signup");

    await user.type(screen.getByLabelText("Name"), "   ");
    await user.type(screen.getByLabelText("Email"), "bad");
    await user.type(screen.getByLabelText("Password"), "123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "aria-invalid",
      "true"
    );
  });

  it("shows 409 error when signup email already exists", async () => {
    const user = userEvent.setup();
    renderAt("/signup");

    await user.type(screen.getByLabelText("Name"), "Riya");
    await user.type(screen.getByLabelText("Email"), "fan@krikbuzz.local");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "An account with this email already exists"
    );
  });

  it("signs up a new fan and shows their name in the header", async () => {
    const user = userEvent.setup();
    renderAt("/signup");

    await user.type(screen.getByLabelText("Name"), "Karan Patel");
    await user.type(screen.getByLabelText("Email"), "karan@krikbuzz.local");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    expect(await screen.findByTestId("score-total")).toHaveTextContent("112/3");
    expect(screen.getByText("Karan Patel")).toBeInTheDocument();
  });
});
