import type { User } from "@krikbuzz/shared";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

interface AuthState {
  token: string | null;
  user: User | null;
  authNotice: string | null;
  setSession: (token: string, user: User) => void;
  clearSession: (notice?: string) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      user: null,
      authNotice: null,
      setSession: (token, user) => set({ token, user, authNotice: null }),
      clearSession: (notice) =>
        set({ token: null, user: null, authNotice: notice ?? null })
    }),
    {
      name: "krikbuzz-auth",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ token: state.token, user: state.user })
    }
  )
);
