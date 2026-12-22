"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Mail, Send } from "lucide-react";
import { ApiError, authApi } from "@/lib/api";
import { BrandLogo } from "@/components/BrandLogo";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword(email);
      setSentMessage(res.detail);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to process password reset request right now."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E1EFFF] px-4 py-8">
      <div className="w-full max-w-md rounded-3xl border border-[#DCE5F0] bg-white p-8 shadow-xl">
        <BrandLogo />
        <h1 className="mt-6 text-2xl font-bold text-[#071C26]">Forgot Password</h1>
        <p className="mt-1.5 text-sm text-[#546B7A]">
          Enter your account email and we will send you a password reset link.
        </p>

        {error && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {sentMessage ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <p>{sentMessage}</p>
            </div>
            <Link
              href="/login"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1546C7]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Return to Sign In</span>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <div>
              <label
                htmlFor="reset-email"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
              >
                Registered Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#546B7A]" />
                <input
                  id="reset-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@dhirajsons.com"
                  className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] py-2.5 pl-10 pr-4 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#1546C7] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              <span>{submitting ? "Sending link..." : "Send Reset Link"}</span>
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
    </div>
  );
}
