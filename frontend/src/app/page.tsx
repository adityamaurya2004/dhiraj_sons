"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";

export default function HomePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      router.replace(user ? "/dashboard" : "/login");
    }
  }, [loading, user, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC]">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#DCE5F0] bg-white px-8 py-6 shadow-sm">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E1EFFF] border-t-[#1A54EB]" />
        <p className="text-sm font-medium text-[#546B7A]">Loading Dhiraj &amp; Sons Portal...</p>
      </div>
    </div>
  );
}
