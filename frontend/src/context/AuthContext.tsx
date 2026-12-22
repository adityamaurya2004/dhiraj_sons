"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { authApi, clearTabSession, getTabSession } from "@/lib/api";
import type { UserProfile } from "@/types/portal";

const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
]);

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  setUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  refreshUser: () => Promise<UserProfile | null>;
  logout: () => Promise<void>;
  hasPermission: (code: string) => boolean;
  hasToolAccess: (slug: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const pathname = usePathname();

  const refreshUser = useCallback(async () => {
    const tabSession = getTabSession();
    if (!tabSession) {
      setUser(null);
      setLoading(false);
      return null;
    }

    try {
      const res = await authApi.getMe();
      setUser(res.user);
      return res.user;
    } catch {
      clearTabSession();
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  // Enforce login on every protected route whenever this tab lacks a valid session
  useEffect(() => {
    if (loading || user) return;
    if (PUBLIC_PATHS.has(pathname)) return;
    const currentSearch =
      typeof window !== "undefined" ? window.location.search : "";
    const target = `${pathname}${currentSearch}`;
    router.replace(`/login?next=${encodeURIComponent(target)}`);
  }, [loading, user, pathname, router]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      clearTabSession();
    } finally {
      setUser(null);
      router.replace("/login");
    }
  }, [router]);

  const hasPermission = useCallback(
    (code: string) => {
      if (!user) return false;
      if (user.is_superuser) return true;
      return user.permissions.includes(code);
    },
    [user]
  );

  const hasToolAccess = useCallback(
    (slug: string) => {
      if (!user) return false;
      if (user.is_superuser) return true;
      return user.tools.some((t) => t.slug === slug);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        setUser,
        refreshUser,
        logout,
        hasPermission,
        hasToolAccess,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
