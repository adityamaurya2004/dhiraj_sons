"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  FileSpreadsheet,
  Info,
  Lock,
  Printer,
  Store,
  User as UserIcon,
  Wrench,
} from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import { getToolConfig } from "@/config/tools";

function DashboardContent() {
  const { user, hasPermission } = useAuth();

  if (!user) return null;

  const canManageRBAC =
    hasPermission("users.manage") || hasPermission("roles.manage");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
        {/* Welcome Banner */}
        <section className="rounded-2xl border border-[#DCE5F0] bg-white p-6 shadow-sm">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E1EFFF] px-3 py-1 text-xs font-semibold text-[#1A54EB]">
                <Store className="h-3.5 w-3.5" />
                <span>Dhiraj &amp; Sons Portal</span>
              </span>
              <h2 className="mt-3 text-xl font-bold text-[#071C26] sm:text-2xl">
                Welcome back, {user.full_name}
              </h2>
              <p className="mt-1 text-sm text-[#546B7A]">
                Select an authorized business tool below or jump straight into a quick action.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {user.roles.map((role) => (
                <span
                  key={role.id}
                  className="rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-1.5 text-xs font-semibold text-[#071C26]"
                >
                  Role: <span className="text-[#1A54EB]">{role.name}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Data Policy Notice */}
        <section className="flex items-start gap-3 rounded-2xl border border-[#DCE5F0] bg-[#E1EFFF]/70 px-5 py-4 text-sm text-[#071C26]">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#1A54EB]" />
          <div>
            <p className="font-semibold">Temporary In-Browser Processing</p>
            <p className="mt-0.5 text-xs text-[#546B7A]">
              Product records, imported Excel files, and offer card layouts are processed strictly
              in your browser memory and are never saved on the server. Refreshing, closing the tab,
              or signing out may clear your active product list.
            </p>
          </div>
        </section>

        {/* Available Tools */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold uppercase tracking-wider text-[#546B7A]">
              Available Tools ({user.tools.length})
            </h3>
          </div>

          {user.tools.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCE5F0] bg-white p-8 text-center">
              <Lock className="mx-auto h-10 w-10 text-[#546B7A]" />
              <h4 className="mt-3 text-base font-bold text-[#071C26]">
                No Tools Assigned to Your Account
              </h4>
              <p className="mx-auto mt-1 max-w-md text-sm text-[#546B7A]">
                Your current role does not grant access to any portal tools yet. Contact an
                administrator to assign Offer Card Printing or other modules to your role.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              {user.tools.map((tool) => {
                const cfg = getToolConfig(tool);
                return (
                  <div
                    key={tool.slug}
                    className="flex flex-col justify-between rounded-2xl border border-[#DCE5F0] bg-white p-6 shadow-sm transition hover:border-[#1A54EB]/50"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                          {tool.icon === "Printer" ? (
                            <Printer className="h-6 w-6" />
                          ) : (
                            <Wrench className="h-6 w-6" />
                          )}
                        </div>
                        <span className="rounded-full bg-[#E1EFFF] px-3 py-1 text-xs font-semibold text-[#1A54EB]">
                          {cfg.badge}
                        </span>
                      </div>

                      <h4 className="mt-4 text-lg font-bold text-[#071C26]">
                        {tool.name}
                      </h4>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#546B7A]">
                        {tool.description}
                      </p>
                    </div>

                    <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[#DCE5F0] pt-4">
                      <Link
                        href={tool.route_path}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1546C7]"
                      >
                        <span>Open {tool.name}</span>
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Quick Actions */}
        <section className="space-y-3">
          <h3 className="text-sm font-bold uppercase tracking-wider text-[#546B7A]">
            Quick Actions
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {user.tools.some((t) => t.slug === "offer-card-printing") && (
              <>
                <Link
                  href="/tools/offer-card-printing?action=import"
                  className="group rounded-2xl border border-[#DCE5F0] bg-white p-4 transition hover:border-[#1A54EB]"
                >
                  <FileSpreadsheet className="h-5 w-5 text-[#1A54EB]" />
                  <p className="mt-3 text-sm font-bold text-[#071C26] group-hover:text-[#1A54EB]">
                    Import Excel Sheet
                  </p>
                  <p className="mt-1 text-xs text-[#546B7A]">
                    Upload .xlsx products or download the client template.
                  </p>
                </Link>

                <Link
                  href="/tools/offer-card-printing?action=sample"
                  className="group rounded-2xl border border-[#DCE5F0] bg-white p-4 transition hover:border-[#1A54EB]"
                >
                  <Printer className="h-5 w-5 text-[#1A54EB]" />
                  <p className="mt-3 text-sm font-bold text-[#071C26] group-hover:text-[#1A54EB]">
                    Preview Offer Posters
                  </p>
                  <p className="mt-1 text-xs text-[#546B7A]">
                    Load sample products &amp; export A4 Portrait PDFs.
                  </p>
                </Link>
              </>
            )}

            <Link
              href="/profile"
              className="group rounded-2xl border border-[#DCE5F0] bg-white p-4 transition hover:border-[#1A54EB]"
            >
              <UserIcon className="h-5 w-5 text-[#1A54EB]" />
              <p className="mt-3 text-sm font-bold text-[#071C26] group-hover:text-[#1A54EB]">
                Profile &amp; Password
              </p>
              <p className="mt-1 text-xs text-[#546B7A]">
                Update your display name or change your password.
              </p>
            </Link>

            {canManageRBAC && (
              <Link
                href="/admin/rbac"
                className="group rounded-2xl border border-[#DCE5F0] bg-white p-4 transition hover:border-[#1A54EB]"
              >
                <Store className="h-5 w-5 text-[#1A54EB]" />
                <p className="mt-3 text-sm font-bold text-[#071C26] group-hover:text-[#1A54EB]">
                  Users &amp; Access
                </p>
                <p className="mt-1 text-xs text-[#546B7A]">
                  Manage user accounts, roles, and tool access policies.
                </p>
              </Link>
            )}
          </div>
        </section>
      </div>
  );
}

export default function DashboardPage() {
  return (
    <PortalShell
      title="Dashboard"
      subtitle="Overview of your authorized Dhiraj & Sons tools and quick actions"
    >
      <DashboardContent />
    </PortalShell>
  );
}
