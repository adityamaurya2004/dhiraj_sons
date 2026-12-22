"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { Lock } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { OfferCardWorkbench } from "@/components/OfferCardWorkbench";
import { useAuth } from "@/context/AuthContext";
import { ApiError, toolsApi } from "@/lib/api";

function OfferCardGuardedView() {
  const { user, loading: authLoading } = useAuth();
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [denyReason, setDenyReason] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;
    setChecking(true);
    toolsApi
      .checkToolAccess("offer-card-printing")
      .then((res) => {
        if (!active) return;
        setAuthorized(res.authorized);
      })
      .catch((err) => {
        if (!active) return;
        setAuthorized(false);
        setDenyReason(
          err instanceof ApiError
            ? err.message
            : "You are not authorized to access Offer Card Printing."
        );
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  if (checking) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto h-7 w-7 animate-spin rounded-full border-4 border-[#E1EFFF] border-t-[#1A54EB]" />
        <p className="mt-3 text-sm text-[#546B7A]">
          Checking access for Offer Card Printing...
        </p>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
        <Lock className="mx-auto h-10 w-10 text-red-500" />
        <h2 className="mt-4 text-lg font-bold text-[#071C26]">
          403 — Tool Access Restricted
        </h2>
        <p className="mt-2 text-sm text-[#546B7A]">
          {denyReason ||
            "Your account does not have permission to access Offer Card Printing."}
        </p>
        <Link
          href="/dashboard"
          className="mt-5 inline-flex rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7]"
        >
          Back to Dashboard
        </Link>
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center text-sm text-[#546B7A]">
          Loading Offer Card Printing workspace...
        </div>
      }
    >
      <OfferCardWorkbench />
    </Suspense>
  );
}

export default function OfferCardPrintingPage() {
  return (
    <PortalShell
      title="Offer Card Printing"
      subtitle="Upload Excel to generate individual A4 Portrait offer posters and download combined or single PDFs"
    >
      <OfferCardGuardedView />
    </PortalShell>
  );
}
