import {
  LogOut,
  MessageSquare,
  Moon,
  Radio,
  Sparkles,
  Sun,
  Target,
  Trophy,
  User
} from "lucide-react";
import { Link, NavLink, Outlet } from "react-router";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/live", label: "Live", icon: Radio },
  { to: "/predict", label: "Predict", icon: Target },
  { to: "/chat", label: "Chat", icon: MessageSquare },
  { to: "/ask", label: "Ask", icon: Sparkles },
  { to: "/leaders", label: "Leaders", icon: Trophy }
] as const;

export function AppShell() {
  const { theme, toggleTheme } = useTheme();
  const { user, clearSession } = useAuth();

  return (
    <div className="min-h-dvh w-full bg-background text-foreground flex flex-col overflow-x-clip">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:border-2 focus:border-border focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-accent-foreground"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-30 border-b-2 border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-4xl items-center justify-between gap-2 px-3 sm:px-5">
          <Link
            to="/live"
            className="flex min-w-0 items-center gap-2.5 font-black tracking-tight text-foreground"
          >
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border-2 border-[#16121f] bg-[var(--lime)] text-[#16121f] shadow-[2px_2px_0_0_var(--shadow-color)]"
              aria-hidden="true"
            >
              <Sparkles className="h-4 w-4 stroke-[2.5]" />
            </span>
            <span className="truncate text-lg lowercase sm:text-xl">
              krikbuzz live
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-1 md:flex"
          >
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    "inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-sm font-bold lowercase transition-all",
                    isActive
                      ? "border-border bg-accent text-accent-foreground shadow-[2px_2px_0_0_var(--shadow-color)]"
                      : "border-transparent text-foreground hover:border-border hover:bg-card"
                  )
                }
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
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
                <span className="max-w-[92px] truncate rounded-full border-2 border-border bg-[var(--lilac)] px-2.5 py-1 text-xs font-bold text-[#16121f]">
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
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border-2 border-border bg-primary px-4 text-xs font-bold lowercase text-primary-foreground neo-btn transition-all hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <User className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </Link>
            )}
          </div>
        </div>
      </header>

      <div
        aria-hidden="true"
        className="w-full overflow-hidden border-b-2 border-border bg-[#16121f] py-2"
      >
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-3 text-[10px] font-black uppercase tracking-wider sm:px-5 sm:text-[11px]">
          <span className="truncate text-[var(--lime)]">
            LIVE T20 MATCH CENTRE
          </span>
          <span className="truncate text-[var(--lilac)]">
            BALL-BY-BALL SYNCED
          </span>
          <span className="hidden truncate text-[var(--pink)] sm:inline">
            PREDICTIONS + GROUNDED AI
          </span>
        </div>
      </div>

      <main
        id="main-content"
        className="mx-auto w-full max-w-4xl flex-1 px-3 py-5 pb-24 sm:px-5 md:pb-10 min-w-0"
      >
        <Outlet />
      </main>

      <footer className="hidden border-t-2 border-border bg-[#16121f] py-5 text-xs md:block">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-5">
          <span className="font-black lowercase tracking-tight text-[var(--lime)]">
            krikbuzz live
          </span>
          <span className="font-semibold lowercase text-[var(--lilac)]">
            real-time cricket match centre · zero hallucinated stats
          </span>
        </div>
      </footer>

      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-border bg-background/95 px-1 py-1.5 backdrop-blur md:hidden"
      >
        <div className="grid w-full grid-cols-5 gap-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                cn(
                  "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border-2 py-1.5 text-[11px] font-bold lowercase transition-colors",
                  isActive
                    ? "border-border bg-accent text-accent-foreground shadow-[2px_2px_0_0_var(--shadow-color)]"
                    : "border-transparent text-foreground hover:bg-muted"
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>

      <Toaster theme={theme} position="top-center" richColors />
    </div>
  );
}
