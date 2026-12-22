"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  Mail,
  Printer,
  Store,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ApiError, authApi } from "@/lib/api";
import { BrandLogo } from "@/components/BrandLogo";

function getSafeNextPath(rawNext: string | null): string {
  if (!rawNext) return "/dashboard";
  if (rawNext.startsWith("/") && !rawNext.startsWith("//")) {
    return rawNext;
  }
  return "/dashboard";
}

function LoginForm() {
  const { user, loading, setUser } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get("next"));

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      router.replace(nextPath);
    }
  }, [loading, user, router, nextPath]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authApi.login(identifier, password);
      setUser(res.user);
      router.replace(nextPath);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to sign in right now. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E1EFFF] px-4 py-8 sm:px-6 lg:px-8">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-[#DCE5F0] bg-white shadow-xl lg:grid-cols-12">
        {/* Left Light-Blue Branding & Retail Visual */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-[#E1EFFF] via-[#EEF5FF] to-[#FFFFFF] p-8 sm:p-10 lg:col-span-6">
          <div>
            <BrandLogo />
            <h1 className="mt-8 text-2xl font-bold tracking-tight text-[#071C26] sm:text-3xl">
              Dhiraj &amp; Sons Tools Portal
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#546B7A]">
              One workspace for store operations, product labeling, and internal business
              utilities across Dhiraj &amp; Sons.
            </p>
          </div>

          {/* Clean Retail Store & Tools Visual */}
          <div className="mt-10 grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-[#DCE5F0] bg-white/95 p-4 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                <Store className="h-5 w-5" />
              </div>
              <p className="mt-3 text-xs font-bold text-[#071C26]">Store Hub</p>
              <p className="mt-1 text-[11px] text-[#546B7A]">Single portal sign-in</p>
            </div>
            <div className="rounded-2xl border border-[#DCE5F0] bg-white/95 p-4 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <p className="mt-3 text-xs font-bold text-[#071C26]">Sheet Import</p>
              <p className="mt-1 text-[11px] text-[#546B7A]">Fast Excel workflows</p>
            </div>
            <div className="rounded-2xl border border-[#DCE5F0] bg-white/95 p-4 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                <Printer className="h-5 w-5" />
              </div>
              <p className="mt-3 text-xs font-bold text-[#071C26]">Print Ready</p>
              <p className="mt-1 text-[11px] text-[#546B7A]">A4 shelf labels</p>
            </div>
          </div>
        </div>

        {/* Right White Sign-In Panel */}
        <div className="flex flex-col justify-center bg-white p-8 sm:p-10 lg:col-span-6">
          <div className="mx-auto w-full max-w-md">
            <h2 className="text-2xl font-bold text-[#071C26]">Sign in to Portal</h2>
            <p className="mt-1.5 text-sm text-[#546B7A]">
              Enter your 5-digit Employee ID or Email Address and password.
            </p>

            {searchParams.get("next") && (
              <div className="mt-4 rounded-xl border border-[#DCE5F0] bg-[#E1EFFF]/70 px-4 py-2.5 text-xs font-medium text-[#071C26]">
                Please sign in to access this page in the current tab.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div>
                <label
                  htmlFor="email"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
                >
                  5-Digit Employee ID or Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#546B7A]" />
                  <input
                    id="email"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="e.g. 10003 or name@dhirajsons.com"
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] py-2.5 pl-10 pr-4 text-sm text-[#071C26] outline-none transition focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
                  >
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-semibold text-[#1A54EB] hover:underline"
                  >
                    Forgot Password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#546B7A]" />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] py-2.5 pl-10 pr-11 text-sm text-[#071C26] outline-none transition focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#546B7A] hover:text-[#071C26]"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#1546C7] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>{submitting ? "Signing in..." : "Sign In"}</span>
                {!submitting && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#E1EFFF] px-4">
          <div className="rounded-2xl border border-[#DCE5F0] bg-white px-8 py-6 text-sm text-[#546B7A] shadow-sm">
            Loading sign-in page...
          </div>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
