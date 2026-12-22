"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, KeyRound, Lock } from "lucide-react";
import { ApiError, authApi } from "@/lib/api";
import { BrandLogo } from "@/components/BrandLogo";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const uid = searchParams.get("uid") || "";
  const token = searchParams.get("token") || "";

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const missingToken = !uid || !token;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await authApi.resetPassword({
        uid,
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setSuccessMessage(res.detail);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to reset password."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md rounded-3xl border border-[#DCE5F0] bg-white p-8 shadow-xl">
      <BrandLogo />
      <h1 className="mt-6 text-2xl font-bold text-[#071C26]">Reset Password</h1>
      <p className="mt-1.5 text-sm text-[#546B7A]">
        Choose a strong password (minimum 8 characters, not common or purely numeric).
      </p>

      {missingToken ? (
        <div className="mt-6 space-y-4">
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            This password reset link is incomplete or missing security parameters. Please
            request a new link.
          </div>
          <Link
            href="/forgot-password"
            className="flex w-full items-center justify-center rounded-xl bg-[#1A54EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1546C7]"
          >
            Request New Reset Link
          </Link>
        </div>
      ) : successMessage ? (
        <div className="mt-6 space-y-5">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <p>{successMessage}</p>
          </div>
          <Link
            href="/login"
            className="flex w-full items-center justify-center rounded-xl bg-[#1A54EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1546C7]"
          >
            Sign In Now
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="new-password"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
            >
              New Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#546B7A]" />
              <input
                id="new-password"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] py-2.5 pl-10 pr-4 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="confirm-password"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
            >
              Confirm New Password
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#546B7A]" />
              <input
                id="confirm-password"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] py-2.5 pl-10 pr-4 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-[#1A54EB] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1546C7] disabled:opacity-60"
          >
            {submitting ? "Resetting..." : "Set New Password"}
          </button>

          <div className="text-center">
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A54EB] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Sign In</span>
            </Link>
          </div>
        </form>
      )}
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E1EFFF] px-4 py-8">
      <Suspense
        fallback={
          <div className="rounded-2xl border border-[#DCE5F0] bg-white px-8 py-6 text-sm text-[#546B7A]">
            Loading reset form...
          </div>
        }
      >
        <ResetPasswordForm />
      </Suspense>
    </div>
  );
}
