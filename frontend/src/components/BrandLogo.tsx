import React from "react";

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1A54EB] text-white shadow-sm">
        <span className="text-base font-bold tracking-tight">D&amp;S</span>
      </div>
      {!compact && (
        <div className="leading-tight">
          <p className="text-[15px] font-bold tracking-tight text-[#071C26]">
            Dhiraj &amp; Sons
          </p>
          <p className="text-[11px] font-medium uppercase tracking-wider text-[#1A54EB]">
            Tools Portal
          </p>
        </div>
      )}
    </div>
  );
}
