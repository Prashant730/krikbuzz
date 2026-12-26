import { LogOut, Moon, Sun, User } from "lucide-react";
import { Link, NavLink, Outlet } from "react-router";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/live", label: "Live" },
  { to: "/predict", label: "Predict" },
  { to: "/chat", label: "Chat" },
  { to: "/ask", label: "Ask" },
  { to: "/leaders", label: "Leaders" }
] as const;

export function AppShell() {
  const { theme, toggleTheme } = useTheme();
  const { user, clearSession } = useAuth();

  return (
    <div className="min-h-dvh w-full bg-background text-foreground flex flex-col overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b border-border bg-card">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-2 px-3 sm:px-5">
          <Link
            to="/live"
            className="flex min-w-0 items-center gap-1 text-lg font-extrabold tracking-tight"
          >
            <span className="text-foreground">Krikbuzz</span>
            <span className="text-primary">Live</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden h-full items-center gap-2 md:flex"
          >
            {NAV_ITEMS.map(({ to, label }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    "inline-flex h-full items-center border-b-2 px-3 text-sm font-semibold transition-colors",
                    isActive
                      ? "border-primary text-primary"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  )
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={
                theme === "dark"
                  ? "Switch to light theme"
                  : "Switch to dark theme"
              }
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>

            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="max-w-[96px] truncate text-xs font-semibold text-foreground">
                  {user.name}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => clearSession()}
                  aria-label="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Sign out</span>
                </Button>
              </div>
            ) : (
              <Link
                to="/login"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#0b1f3a] px-3.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 dark:bg-[#f5b700] dark:text-[#0b1f3a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-3 py-4 pb-20 sm:px-5 md:pb-8 min-w-0"
      >
        <Outlet />
      </main>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card md:hidden"
      >
        <div className="grid w-full grid-cols-5">
          {NAV_ITEMS.map(({ to, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  "flex min-w-0 items-center justify-center border-t-2 py-3 text-xs font-semibold transition-colors",
                  isActive
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                )
              }
            >
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      <Toaster theme={theme} position="top-center" richColors />
    </div>
  );
}
