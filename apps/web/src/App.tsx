import { Navigate, Route, Routes } from "react-router";
import { AppShell } from "@/components/AppShell";
import { AskPage } from "@/pages/AskPage";
import { LoginPage, SignupPage } from "@/pages/AuthPages";
import { ChatPage } from "@/pages/ChatPage";
import { LeadersPage } from "@/pages/LeadersPage";
import { LivePage } from "@/pages/LivePage";
import { PredictPage } from "@/pages/PredictPage";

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
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="*" element={<Navigate to="/live" replace />} />
      </Route>
    </Routes>
  );
}
