"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { RefreshCw } from "lucide-react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Auto-recover once if a stale browser chunk was cached during an update
    if (error?.name === "ChunkLoadError") {
      window.location.reload();
    }
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC] px-4">
      <div className="w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center shadow-sm">
        <h2 className="text-lg font-bold text-[#071C26]">
          Something went wrong loading this page
        </h2>
        <p className="mt-2 text-sm text-[#546B7A]">
          Please try refreshing the view or returning to your dashboard.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Try Again</span>
          </button>
          <Link
            href="/dashboard"
            className="rounded-xl border border-[#DCE5F0] bg-white px-4 py-2 text-sm font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
          >
            Go to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
