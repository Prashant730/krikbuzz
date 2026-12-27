import { Moon, Sun } from "lucide-react";
import { Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router";
import { Toaster } from "sonner";
import { MatchSwitcher } from "@/components/MatchSwitcher";
import { useAuth } from "@/lib/auth-context";
import {
  LiveMatchProvider,
  useOptionalLiveMatchContext
} from "@/lib/live-match-context";
import { useTheme } from "@/lib/theme";
import { useOnlineStatus } from "@/lib/use-online-status";
import { AskPage } from "@/pages/AskPage";
import { AdminPage } from "@/pages/AdminPage";
import { LoginPage, SignupPage } from "@/pages/AuthPages";
import { ChatPage } from "@/pages/ChatPage";
import { LeadersPage } from "@/pages/LeadersPage";
import { LivePage } from "@/pages/LivePage";
import { PredictPage } from "@/pages/PredictPage";
import { Shell } from "@/ui/KrikbuzzUI";

function AppShellInner() {
  const { user, clearSession } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const ctx = useOptionalLiveMatchContext();
  const isAuthPage =
    location.pathname === "/login" || location.pathname === "/signup";
  const status = useOnlineStatus(
    ctx?.live.connectionStatus === "reconnecting"
      ? "reconnecting"
      : undefined
  );
  const statusLabel =
    status === "offline"
      ? "Offline"
      : status === "reconnecting"
        ? "Reconnecting"
        : ctx?.live.error
          ? "Error"
          : "Live";

  const actions = (
    <>
      <button
        type="button"
        className="kb-btn"
        aria-label={
          theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
        }
        onClick={toggleTheme}
      >
        {theme === "dark" ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
        <span className="kb-theme-label">
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </span>
      </button>
      {user ? (
        <>
          <span className="kb-name" title={user.name}>
            {user.name}
          </span>
          <button type="button" className="kb-btn" onClick={() => clearSession()}>
            Sign out
          </button>
        </>
      ) : (
        <Link to="/login" className="kb-btn primary">
          Sign in
        </Link>
      )}
    </>
  );

  return (
    <>
      <Shell
        actions={actions}
        statusLabel={statusLabel}
        statusOffline={status !== "online" || Boolean(ctx?.live.error)}
        showAdminTab={user?.role === "ADMIN"}
      >
        {!isAuthPage && <MatchSwitcher />}
        <Outlet />
      </Shell>
      <Toaster theme={theme} position="top-center" richColors />
    </>
  );
}

function AppShell() {
  return (
    <LiveMatchProvider>
      <AppShellInner />
    </LiveMatchProvider>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/live" replace />} />
        <Route path="/live" element={<LivePage />} />
        <Route path="/predict" element={<PredictPage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/ask" element={<AskPage />} />
        <Route path="/leaders" element={<LeadersPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="*" element={<Navigate to="/live" replace />} />
      </Route>
    </Routes>
  );
}
