"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, KeyRound, ShieldCheck, User as UserIcon } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import { ApiError, authApi } from "@/lib/api";
import { getFriendlyPermissionLabel } from "@/lib/permissionLabels";

function ProfileContent() {
  const { user, setUser } = useAuth();

  const [fullName, setFullName] = useState("");
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setFullName(user.full_name);
    }
  }, [user]);

  if (!user) return null;

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileMessage(null);
    setProfileSaving(true);
    try {
      const res = await authApi.updateProfile(fullName);
      setUser(res.user);
      setProfileMessage(res.detail);
    } catch (err) {
      setProfileError(
        err instanceof ApiError ? err.message : "Failed to update profile."
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordMessage(null);
    if (newPassword !== confirmPassword) {
      setPasswordError("New password and confirmation do not match.");
      return;
    }
    setPasswordSaving(true);
    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      setPasswordMessage(res.detail);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setPasswordError(
        err instanceof ApiError ? err.message : "Failed to change password."
      );
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-12">
        {/* Account Overview & Name Edit */}
        <section className="space-y-6 lg:col-span-7">
          <div className="rounded-2xl border border-[#DCE5F0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 border-b border-[#DCE5F0] pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                <UserIcon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#071C26]">Account Information</h2>
                <p className="text-xs text-[#546B7A]">
                  Your identity and profile details in Dhiraj &amp; Sons Portal
                </p>
              </div>
            </div>

            {profileMessage && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>{profileMessage}</span>
              </div>
            )}
            {profileError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {profileError}
              </div>
            )}

            <form onSubmit={handleSaveName} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#546B7A]">
                    5-Digit Employee ID
                  </label>
                  <input
                    type="text"
                    disabled
                    value={user.emp_id || "—"}
                    className="w-full cursor-not-allowed rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2.5 font-mono text-sm font-bold text-[#1A54EB]"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#546B7A]">
                    Email Address
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user.email}
                    className="w-full cursor-not-allowed rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#546B7A]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="profile-full-name"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
                >
                  Full Name
                </label>
                <input
                  id="profile-full-name"
                  type="text"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE5F0] bg-white px-3.5 py-2.5 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:ring-2 focus:ring-[#E1EFFF]"
                />
              </div>

              <div className="grid gap-4 pt-1 sm:grid-cols-2">
                <div className="rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] p-3">
                  <p className="text-[11px] font-semibold uppercase text-[#546B7A]">
                    Account Status
                  </p>
                  <p className="mt-1 text-sm font-bold text-emerald-700">
                    {user.is_active ? "Active" : "Inactive"}
                  </p>
                </div>
                <div className="rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] p-3">
                  <p className="text-[11px] font-semibold uppercase text-[#546B7A]">
                    Member Since
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#071C26]">
                    {new Date(user.created_at).toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </p>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1546C7] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{profileSaving ? "Saving..." : "Update Name"}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Change Password */}
          <div
            id="change-password"
            className="rounded-2xl border border-[#DCE5F0] bg-white p-6 shadow-sm"
          >
            <div className="flex items-center gap-3 border-b border-[#DCE5F0] pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#071C26]">Change Password</h2>
                <p className="text-xs text-[#546B7A]">
                  Update your account password to keep your sign-in secure
                </p>
              </div>
            </div>

            {passwordMessage && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>{passwordMessage}</span>
              </div>
            )}
            {passwordError && (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {passwordError}
              </div>
            )}

            <form onSubmit={handleChangePassword} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="current-password"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
                >
                  Current Password
                </label>
                <input
                  id="current-password"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="new-pwd"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
                  >
                    New Password
                  </label>
                  <input
                    id="new-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="confirm-pwd"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#071C26]"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="confirm-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2.5 text-sm text-[#071C26] outline-none focus:border-[#1A54EB] focus:bg-white focus:ring-2 focus:ring-[#E1EFFF]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={passwordSaving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#1546C7] disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                <span>{passwordSaving ? "Updating..." : "Update Password"}</span>
              </button>
            </form>
          </div>
        </section>

        {/* Roles & Tool Access Summary */}
        <aside className="space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-[#DCE5F0] bg-white p-6 shadow-sm">
            <div className="flex items-center gap-3 border-b border-[#DCE5F0] pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-[#071C26]">
                  Roles &amp; Tool Access
                </h2>
                <p className="text-xs text-[#546B7A]">
                  Assigned roles and tool access for your account
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                  Assigned Roles
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {user.roles.length === 0 ? (
                    <span className="text-xs text-[#546B7A]">No roles assigned</span>
                  ) : (
                    user.roles.map((r) => (
                      <span
                        key={r.id}
                        className="rounded-lg bg-[#E1EFFF] px-3 py-1 text-xs font-semibold text-[#1A54EB]"
                      >
                        {r.name}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                  Your Available Tools
                </p>
                <div className="mt-2 space-y-2">
                  {user.tools.length === 0 ? (
                    <p className="text-xs text-[#546B7A]">No tools assigned to your account yet.</p>
                  ) : (
                    user.tools.map((tool) => (
                      <Link
                        key={tool.slug}
                        href={tool.route_path}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3.5 py-2.5 transition hover:border-[#1A54EB]/50 hover:bg-[#E1EFFF]/40"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#071C26]">
                            {tool.name}
                          </p>
                          <p className="mt-0.5 line-clamp-1 text-xs text-[#546B7A]">
                            {tool.description || "Ready to use"}
                          </p>
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-[#1A54EB]" />
                      </Link>
                    ))
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                  What You Can Do
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {user.permissions.length === 0 ? (
                    <span className="text-xs text-[#546B7A]">Standard portal access</span>
                  ) : (
                    user.permissions.map((perm) => (
                      <span
                        key={perm}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5F0] bg-[#F5F8FC] px-2.5 py-1 text-xs font-medium text-[#071C26]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        <span>{getFriendlyPermissionLabel(perm)}</span>
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
  );
}

export default function ProfilePage() {
  return (
    <PortalShell
      title="User Profile"
      subtitle="View your account details and update your name or password"
    >
      <ProfileContent />
    </PortalShell>
  );
}
