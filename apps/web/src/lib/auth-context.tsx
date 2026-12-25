import type { ReactNode } from "react";
import { useAuthStore } from "@/lib/auth-store";

export function AuthProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function useAuth() {
  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const authNotice = useAuthStore((s) => s.authNotice);
  const setSession = useAuthStore((s) => s.setSession);
  const clearSession = useAuthStore((s) => s.clearSession);
  return { user, token, authNotice, setSession, clearSession };
}
