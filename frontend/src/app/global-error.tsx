"use client";

import React from "react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#F5F8FC] px-4 text-[#071C26]">
        <div className="w-full max-w-md rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center shadow-sm">
          <h2 className="text-lg font-bold text-[#071C26]">
            Portal View Interrupted
          </h2>
          <p className="mt-2 text-sm text-[#546B7A]">
            Click reload below to refresh your Dhiraj &amp; Sons Portal session.
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7]"
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl border border-[#DCE5F0] bg-white px-4 py-2 text-sm font-semibold text-[#071C26]"
            >
              Hard Refresh
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
