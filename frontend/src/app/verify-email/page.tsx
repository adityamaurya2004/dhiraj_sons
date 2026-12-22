"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2 } from "lucide-react";
import { ApiError, authApi } from "@/lib/api";
import { BrandLogo } from "@/components/BrandLogo";

export default function VerifyEmailPage() {
  const [identifier, setIdentifier] = useState("");
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState<{
    emp_id: string;
    email: string;
    full_name: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await authApi.verifyOTP({ identifier: identifier.trim(), otp });
      setVerified({ emp_id: res.emp_id, email: res.email, full_name: res.full_name });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "The verification OTP is invalid or has expired."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E1EFFF] px-4 py-8">
      <div className="w-full max-w-md rounded-3xl border border-[#DCE5F0] bg-white p-8 shadow-xl">
        <BrandLogo />
        <h1 className="mt-6 text-2xl font-bold text-[#071C26]">Account Verification</h1>

        {verified ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-semibold">Account Verified!</p>
                <p className="mt-1 text-xs">
                  {verified.full_name} is ready to sign in.
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-[#DCE5F0] bg-[#F5F8FC] p-4">
              <p className="text-sm text-[#071C26]">Employee ID: <strong>{verified.emp_id}</strong></p>
              <p className="mt-1 text-xs text-[#546B7A]">{verified.email}</p>
            </div>
            <Link href="/login" className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-3 text-sm font-semibold text-white">
              <span>Continue to Sign In</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <p className="text-sm text-[#546B7A]">
              Enter the 6-digit OTP sent to your email. The OTP is valid for 5 minutes.
            </p>
            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div>
              <label htmlFor="verification-identifier" className="mb-1 block text-xs font-semibold text-[#071C26]">
                Employee ID or Email
              </label>
              <input
                id="verification-identifier"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="verification-otp" className="mb-1 block text-xs font-semibold text-[#071C26]">
                6-Digit OTP
              </label>
              <input
                id="verification-otp"
                required
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2.5 text-center font-mono text-xl tracking-[0.4em]"
              />
            </div>
            <button type="submit" disabled={submitting} className="flex w-full items-center justify-center rounded-xl bg-[#1A54EB] px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">
              {submitting ? "Verifying..." : "Verify Account"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
