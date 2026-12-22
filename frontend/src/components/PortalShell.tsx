"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronDown,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Printer,
  ShieldCheck,
  User as UserIcon,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useOfferProducts } from "@/context/OfferProductsContext";
import { BrandLogo } from "@/components/BrandLogo";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Printer,
  Wrench,
};

interface PortalShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function PortalShell({ title, subtitle, children }: PortalShellProps) {
  const { user, loading, logout, hasPermission } = useAuth();
  const { products } = useOfferProducts();
  const pathname = usePathname();
  const router = useRouter();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loading && !user) {
      const currentSearch =
        typeof window !== "undefined" ? window.location.search : "";
      const target = `${pathname}${currentSearch}`;
      const nextParam =
        target && target !== "/login"
          ? `?next=${encodeURIComponent(target)}`
          : "";
      router.replace(`/login${nextParam}`);
    }
  }, [loading, user, pathname, router]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setProfileMenuOpen(false);
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F8FC]">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#DCE5F0] bg-white px-8 py-6 shadow-sm">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#E1EFFF] border-t-[#1A54EB]" />
          <p className="text-sm font-medium text-[#546B7A]">Verifying portal session...</p>
        </div>
      </div>
    );
  }

  const canManageRBAC =
    hasPermission("users.manage") || hasPermission("roles.manage");

  const handleSignOut = async () => {
    if (products.length > 0) {
      const confirmed = window.confirm(
        `You currently have ${products.length} temporary product(s) in Offer Card Printing. Signing out will clear the list. Continue?`
      );
      if (!confirmed) return;
    }
    await logout();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-[#DCE5F0] px-5">
          <Link href="/dashboard" onClick={() => setMobileMenuOpen(false)}>
            <BrandLogo />
          </Link>
          <button
            type="button"
            className="rounded-lg p-1.5 text-[#546B7A] hover:bg-[#F5F8FC] md:hidden"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="space-y-6 px-3 py-5">
          <div>
            <Link
              href="/dashboard"
              onClick={() => setMobileMenuOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                pathname === "/dashboard"
                  ? "bg-[#E1EFFF] text-[#1A54EB]"
                  : "text-[#071C26] hover:bg-[#F5F8FC]"
              }`}
            >
              <LayoutDashboard className="h-4 w-4 shrink-0" />
              <span>Dashboard</span>
            </Link>
          </div>

          <div>
            <p className="mb-2 px-3.5 text-[11px] font-bold uppercase tracking-wider text-[#546B7A]">
              TOOLS
            </p>
            <div className="space-y-1">
              {user.tools.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-3 text-xs text-[#546B7A]">
                  No tools assigned to your role yet.
                </div>
              ) : (
                user.tools.map((tool) => {
                  const Icon = ICON_MAP[tool.icon] || Wrench;
                  const active = pathname.startsWith(tool.route_path);
                  return (
                    <Link
                      key={tool.slug}
                      href={tool.route_path}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? "bg-[#E1EFFF] text-[#1A54EB]"
                          : "text-[#071C26] hover:bg-[#F5F8FC]"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{tool.name}</span>
                    </Link>
                  );
                })
              )}
            </div>
          </div>

          {canManageRBAC && (
            <div>
              <p className="mb-2 px-3.5 text-[11px] font-bold uppercase tracking-wider text-[#546B7A]">
                ADMINISTRATION
              </p>
              <Link
                href="/admin/rbac"
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                  pathname.startsWith("/admin/rbac")
                    ? "bg-[#E1EFFF] text-[#1A54EB]"
                    : "text-[#071C26] hover:bg-[#F5F8FC]"
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Users &amp; Access</span>
              </Link>
            </div>
          )}
        </nav>
      </div>

      <div className="border-t border-[#DCE5F0] p-4">
        <div className="mb-3 rounded-xl bg-[#F5F8FC] p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-semibold text-[#071C26]">{user.full_name}</p>
            {user.emp_id && (
              <span className="shrink-0 rounded bg-[#E1EFFF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1A54EB]">
                ID {user.emp_id}
              </span>
            )}
          </div>
          <p className="truncate text-[11px] text-[#546B7A]">{user.email}</p>
          <div className="mt-2 flex flex-wrap gap-1">
            {user.roles.map((r) => (
              <span
                key={r.id}
                className="rounded-md bg-[#E1EFFF] px-2 py-0.5 text-[10px] font-semibold text-[#1A54EB]"
              >
                {r.name}
              </span>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-3 py-2 text-xs font-semibold text-[#071C26] transition-colors hover:bg-[#F5F8FC]"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  const initials = user.full_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "DS";

  return (
    <div className="flex min-h-screen bg-[#F5F8FC] text-[#071C26] print:block print:min-h-0 print:bg-white">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#1A54EB] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#DCE5F0] bg-white md:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Portal navigation menu"
          className="no-print fixed inset-0 z-50 flex md:hidden"
        >
          <div
            className="fixed inset-0 bg-[#071C26]/40 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 max-w-[85vw] border-r border-[#DCE5F0] bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-[#DCE5F0] bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[#DCE5F0] p-2 text-[#071C26] hover:bg-[#F5F8FC] md:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-[#071C26] sm:text-lg">
                {title}
              </h1>
              {subtitle && (
                <p className="hidden truncate text-xs text-[#546B7A] sm:block">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              aria-label="Open user account menu"
              className="flex min-h-[40px] items-center gap-2.5 rounded-xl border border-[#DCE5F0] bg-white px-2.5 py-1.5 text-left transition-colors hover:bg-[#F5F8FC]"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E1EFFF] text-xs font-bold text-[#1A54EB]">
                {initials}
              </div>
              <div className="hidden sm:block">
                <p className="max-w-[140px] truncate text-xs font-semibold text-[#071C26]">
                  {user.full_name}
                </p>
                <p className="text-[11px] text-[#546B7A]">
                  {user.roles[0]?.name || (user.is_superuser ? "Superuser" : "Member")}
                </p>
              </div>
              <ChevronDown className="h-4 w-4 text-[#546B7A]" />
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[#DCE5F0] bg-white py-2 shadow-lg">
                <div className="border-b border-[#DCE5F0] px-4 py-2.5">
                  <p className="truncate text-sm font-semibold text-[#071C26]">
                    {user.full_name}
                  </p>
                  <p className="truncate text-xs text-[#546B7A]">{user.email}</p>
                  {user.emp_id && (
                    <p className="mt-1 text-[11px] font-semibold text-[#1A54EB]">
                      Employee ID: {user.emp_id}
                    </p>
                  )}
                </div>
                <Link
                  href="/profile"
                  onClick={() => setProfileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-4 py-2 text-sm text-[#071C26] hover:bg-[#F5F8FC]"
                >
                  <UserIcon className="h-4 w-4 text-[#1A54EB]" />
                  <span>My Profile</span>
                </Link>
                <Link
                  href="/profile#change-password"
                  onClick={() => setProfileMenuOpen(false)}
                  className="flex items-center gap-2.5 px-4 py-2 text-sm text-[#071C26] hover:bg-[#F5F8FC]"
                >
                  <Lock className="h-4 w-4 text-[#1A54EB]" />
                  <span>Change Password</span>
                </Link>
                <div className="my-1 border-t border-[#DCE5F0]" />
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-3 sm:p-6 print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
