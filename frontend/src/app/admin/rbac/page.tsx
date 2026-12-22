"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Lock,
  MailCheck,
  Plus,
  Send,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import { ApiError, rbacApi } from "@/lib/api";
import type {
  PermissionAuditEntry,
  PermissionGroup,
  PermissionOverride,
  PermissionResolution,
  RBACPermission,
  RoleDetail,
  ToolMetadata,
  UserProfile,
} from "@/types/portal";

function RBACAdminContent() {
  const { user, hasPermission, refreshUser } = useAuth();

  const canManageUsers = hasPermission("users.manage");
  const canManageRoles = hasPermission("roles.manage");
  const authorized = canManageUsers || canManageRoles;

  const [isPortalAdmin, setIsPortalAdmin] = useState(
    Boolean(user?.is_superuser || user?.roles.some((r) => r.slug === "super-admin"))
  );
  const [assignableRoles, setAssignableRoles] = useState<
    Array<{ id: number; name: string; slug: string; description: string }>
  >([]);
  const [tab, setTab] = useState<"users" | "roles" | "permissions">(
    canManageUsers ? "users" : "roles"
  );
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [roles, setRoles] = useState<RoleDetail[]>([]);
  const [permissions, setPermissions] = useState<RBACPermission[]>([]);
  const [tools, setTools] = useState<ToolMetadata[]>([]);
  const [permissionGroups, setPermissionGroups] = useState<PermissionGroup[]>([]);
  const [permissionAudit, setPermissionAudit] = useState<PermissionAuditEntry[]>([]);
  const [selectedPermissionUser, setSelectedPermissionUser] = useState<UserProfile | null>(null);
  const [permissionResolution, setPermissionResolution] = useState<PermissionResolution | null>(null);
  const [permissionOverrides, setPermissionOverrides] = useState<PermissionOverride[]>([]);
  const [overrideReason, setOverrideReason] = useState("");
  const [savingOverrides, setSavingOverrides] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    fullName: string;
    email: string;
    empId: string;
    password: string | null;
    verificationSent: boolean;
    devVerificationUrl?: string;
  } | null>(null);

  // New/Edit User modal state
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [userFormOpen, setUserFormOpen] = useState(false);
  const [uEmail, setUEmail] = useState("");
  const [uName, setUName] = useState("");
  const [uPassword, setUPassword] = useState("");
  const [uActive, setUActive] = useState(true);
  const [uEmailVerified, setUEmailVerified] = useState(false);
  const [uStaff, setUStaff] = useState(false);
  const [uRoleIds, setURoleIds] = useState<number[]>([]);
  const [uToolIds, setUToolIds] = useState<number[]>([]);
  const [savingUser, setSavingUser] = useState(false);

  // New/Edit Role modal state
  const [editingRole, setEditingRole] = useState<RoleDetail | null>(null);
  const [roleFormOpen, setRoleFormOpen] = useState(false);
  const [rName, setRName] = useState("");
  const [rDesc, setRDesc] = useState("");
  const [rActive, setRActive] = useState(true);
  const [rPermIds, setRPermIds] = useState<number[]>([]);
  const [rToolIds, setRToolIds] = useState<number[]>([]);
  const [savingRole, setSavingRole] = useState(false);

  const loadData = useCallback(async () => {
    if (!authorized) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [metaRes, rolesRes, usersRes] = await Promise.all([
        rbacApi.getMetadata(),
        rbacApi.getRoles(),
        canManageUsers ? rbacApi.getUsers() : Promise.resolve({ users: [] }),
      ]);
      setIsPortalAdmin(metaRes.is_portal_admin);
      setAssignableRoles(metaRes.assignable_roles);
      setPermissions(metaRes.permissions);
      setTools(metaRes.tools);
      setRoles(rolesRes.roles);
      setUsers(usersRes.users);
      if (metaRes.is_portal_admin) {
        const [groupsRes, auditRes] = await Promise.all([
          rbacApi.getPermissionGroups(),
          rbacApi.getPermissionAudit(),
        ]);
        setPermissionGroups(groupsRes.groups);
        setPermissionAudit(auditRes.audit);
      }
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to load access settings."
      );
    } finally {
      setLoading(false);
    }
  }, [authorized, canManageUsers]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isPortalAdmin && canManageUsers && tab !== "users") {
      setTab("users");
    }
  }, [isPortalAdmin, canManageUsers, tab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setUserFormOpen(false);
        setRoleFormOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openCreateUser = () => {
    setEditingUser(null);
    setUEmail("");
    setUName("");
    setUPassword("");
    setUActive(true);
    setUEmailVerified(false);
    setUStaff(false);
    // Store Manager defaults straight to Store Staff; Admin defaults to Store Manager or Store Staff
    const staffRole = assignableRoles.find((r) => r.slug === "store-staff");
    const managerRole = assignableRoles.find((r) => r.slug === "store-manager");
    if (!isPortalAdmin && staffRole) {
      setURoleIds([staffRole.id]);
    } else if (isPortalAdmin && managerRole) {
      setURoleIds([managerRole.id]);
    } else {
      setURoleIds([]);
    }
    setUToolIds([]);
    setUserFormOpen(true);
  };

  const openEditUser = (target: UserProfile) => {
    setEditingUser(target);
    setUEmail(target.email);
    setUName(target.full_name);
    setUPassword("");
    setUActive(target.is_active);
    setUEmailVerified(target.email_verified);
    setUStaff(target.is_staff);
    setURoleIds(target.roles.map((r) => r.id));
    setUToolIds((target.direct_tools || []).map((t) => t.id));
    setUserFormOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    setError(null);
    setNotice(null);
    try {
      if (editingUser) {
        const payload: Parameters<typeof rbacApi.updateUser>[1] = {
          full_name: uName,
          is_active: uActive,
          role_ids: uRoleIds,
        };
        if (isPortalAdmin) {
          payload.is_staff = uStaff;
          payload.email_verified = uEmailVerified;
          payload.direct_tool_ids = uToolIds;
        }
        if (uPassword.trim()) {
          payload.password = uPassword;
        }
        await rbacApi.updateUser(editingUser.id, payload);
        setNotice(`Updated account for ${editingUser.full_name} (ID ${editingUser.emp_id}).`);
      } else {
        const res = await rbacApi.createUser({
          email: uEmail,
          full_name: uName,
          password: uPassword.trim(),
          email_verified: isPortalAdmin ? uEmailVerified : false,
          is_active: uActive,
          is_staff: isPortalAdmin ? uStaff : false,
          role_ids: uRoleIds,
          direct_tool_ids: isPortalAdmin ? uToolIds : [],
        });
        setCreatedBanner({
          fullName: res.user.full_name,
          email: res.user.email,
          empId: res.generated_emp_id,
          password: res.generated_password,
          verificationSent: res.verification_email_sent,
          devVerificationUrl: res.dev_verification_url,
        });
        setNotice(
          `Created account for ${res.user.full_name} with Employee ID ${res.generated_emp_id}.`
        );
      }
      setUserFormOpen(false);
      await loadData();
      await refreshUser();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save account.");
    } finally {
      setSavingUser(false);
    }
  };

  const handleResendVerification = async (target: UserProfile) => {
    setError(null);
    setNotice(null);
    try {
      const res = await rbacApi.resendVerification(target.id);
      setCreatedBanner({
        fullName: target.full_name,
        email: target.email,
        empId: target.emp_id || "",
        password: null,
        verificationSent: true,
        devVerificationUrl: res.dev_verification_url,
      });
      setNotice(res.detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to resend verification email.");
    }
  };

  const handleDeleteUser = async (target: UserProfile) => {
    if (!window.confirm(`Delete account "${target.full_name}" (${target.email}) permanently?`))
      return;
    setError(null);
    setNotice(null);
    try {
      await rbacApi.deleteUser(target.id);
      setNotice(`Removed account ${target.email}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete user.");
    }
  };

  const openCreateRole = () => {
    setEditingRole(null);
    setRName("");
    setRDesc("");
    setRActive(true);
    setRPermIds([]);
    setRToolIds([]);
    setRoleFormOpen(true);
  };

  const openEditRole = (role: RoleDetail) => {
    setEditingRole(role);
    setRName(role.name);
    setRDesc(role.description);
    setRActive(role.is_active);
    setRPermIds(role.permissions.map((p) => p.id));
    setRToolIds(role.tools.map((t) => t.id));
    setRoleFormOpen(true);
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRole(true);
    setError(null);
    setNotice(null);
    try {
      if (editingRole) {
        await rbacApi.updateRole(editingRole.id, {
          name: rName,
          description: rDesc,
          is_active: rActive,
          permission_ids: rPermIds,
          tool_ids: rToolIds,
        });
        setNotice(`Updated role "${rName}".`);
      } else {
        await rbacApi.createRole({
          name: rName,
          slug: rName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, ""),
          description: rDesc,
          is_active: rActive,
          permission_ids: rPermIds,
          tool_ids: rToolIds,
        });
        setNotice(`Created role "${rName}".`);
      }
      setRoleFormOpen(false);
      await loadData();
      await refreshUser();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save role.");
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (role: RoleDetail) => {
    if (!window.confirm(`Delete role "${role.name}"?`)) return;
    setError(null);
    setNotice(null);
    try {
      await rbacApi.deleteRole(role.id);
      setNotice(`Deleted role "${role.name}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete role.");
    }
  };

  const openUserPermissions = async (target: UserProfile) => {
    setError(null);
    try {
      const res = await rbacApi.getUserPermissions(target.id);
      setSelectedPermissionUser(res.user);
      setPermissionResolution(res.resolution);
      setPermissionOverrides(res.overrides);
      setOverrideReason("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load user permissions.");
    }
  };

  const setUserPermissionEffect = (
    permission: RBACPermission,
    effect: "allow" | "deny" | null
  ) => {
    setPermissionOverrides((current) =>
      effect === null
        ? current.filter((item) => item.permission_id !== permission.id)
        : [
            ...current.filter((item) => item.permission_id !== permission.id),
            {
              id: 0,
              permission_id: permission.id,
              effect,
              expires_at: null,
              reason: overrideReason,
              created_at: "",
              updated_at: "",
            },
          ]
    );
  };

  const saveUserPermissionOverrides = async () => {
    if (!selectedPermissionUser) return;
    if (!window.confirm("Replace this user's explicit permission overrides?")) return;
    setSavingOverrides(true);
    setError(null);
    setNotice(null);
    try {
      await rbacApi.replaceUserPermissions(selectedPermissionUser.id, {
        reason: overrideReason,
        overrides: permissionOverrides.map((item) => ({
          permission_id: item.permission_id,
          effect: item.effect,
          expires_at: item.expires_at,
          reason: item.reason || overrideReason,
        })),
      });
      setNotice(`Updated permission overrides for ${selectedPermissionUser.full_name}.`);
      await openUserPermissions(selectedPermissionUser);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update permission overrides.");
    } finally {
      setSavingOverrides(false);
    }
  };

  const toggleNumber = (arr: number[], id: number) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];

  return (
    <>
      {!authorized ? (
        <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm">
          <Lock className="mx-auto h-10 w-10 text-red-500" />
          <h2 className="mt-4 text-lg font-bold text-[#071C26]">
            Access Restricted
          </h2>
          <p className="mt-2 text-sm text-[#546B7A]">
            Only Store Managers and Administrators can manage staff accounts.
          </p>
        </div>
      ) : (
        <div className="mx-auto max-w-6xl space-y-5">
          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{notice}</span>
            </div>
          )}

          {createdBanner && (
            <div className="rounded-2xl border border-[#1A54EB]/30 bg-[#E1EFFF]/70 p-4 text-xs text-[#071C26]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <p className="text-sm font-bold text-[#071C26]">
                    Account Ready — {createdBanner.fullName} ({createdBanner.email})
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      5-Digit Employee ID:{" "}
                      <strong className="rounded bg-white px-2 py-0.5 font-mono text-sm text-[#1A54EB]">
                        {createdBanner.empId}
                      </strong>
                    </span>
                    {createdBanner.password && (
                      <span>
                        Initial Password:{" "}
                        <strong className="rounded bg-white px-2 py-0.5 font-mono text-sm text-[#071C26]">
                          {createdBanner.password}
                        </strong>
                      </span>
                    )}
                  </div>
                  {createdBanner.verificationSent ? (
                    <p className="text-[#546B7A]">
                      A 6-digit verification OTP was sent to {createdBanner.email}. It expires
                      in 5 minutes. The user must enter it before signing in with Employee ID{" "}
                      <strong>{createdBanner.empId}</strong>.
                    </p>
                  ) : (
                    <p className="text-emerald-700 font-semibold">
                      Account marked verified and ready to sign in immediately.
                    </p>
                  )}
                  {createdBanner.devVerificationUrl && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 rounded-xl border border-[#DCE5F0] bg-white px-3 py-2">
                      <span className="font-semibold text-[#546B7A]">Verification Link:</span>
                      <code className="max-w-md truncate text-[11px] text-[#1A54EB]">
                        {createdBanner.devVerificationUrl}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          navigator.clipboard?.writeText(createdBanner.devVerificationUrl || "")
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#E1EFFF] px-2 py-1 text-[11px] font-semibold text-[#1A54EB]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedBanner(null)}
                  className="rounded-lg border border-[#DCE5F0] bg-white px-2.5 py-1 text-xs font-semibold text-[#546B7A]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          {/* Header Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              {canManageUsers && (
                <button
                  type="button"
                  onClick={() => setTab("users")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    tab === "users"
                      ? "bg-[#1A54EB] text-white"
                      : "bg-[#F5F8FC] text-[#071C26] hover:bg-[#E1EFFF]"
                  }`}
                >
                  <Users className="h-4 w-4" />
                  <span>
                    {isPortalAdmin
                      ? `All Accounts (${users.length})`
                      : `Store Staff (${users.length})`}
                  </span>
                </button>
              )}
              {isPortalAdmin && (
                <button
                  type="button"
                  onClick={() => setTab("roles")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    tab === "roles"
                      ? "bg-[#1A54EB] text-white"
                      : "bg-[#F5F8FC] text-[#071C26] hover:bg-[#E1EFFF]"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>Roles &amp; Access ({roles.length})</span>
                </button>
              )}
              {isPortalAdmin && (
                <button
                  type="button"
                  onClick={() => setTab("permissions")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    tab === "permissions"
                      ? "bg-[#1A54EB] text-white"
                      : "bg-[#F5F8FC] text-[#071C26] hover:bg-[#E1EFFF]"
                  }`}
                >
                  <Lock className="h-4 w-4" />
                  <span>Permission Control</span>
                </button>
              )}
            </div>

            {tab === "users" && canManageUsers && (
              <button
                type="button"
                onClick={openCreateUser}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7]"
              >
                <UserPlus className="h-4 w-4" />
                <span>
                  {isPortalAdmin ? "Add Manager / Staff" : "Add Store Staff"}
                </span>
              </button>
            )}
            {tab === "roles" && canManageRoles && (
              <button
                type="button"
                onClick={openCreateRole}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7]"
              >
                <Plus className="h-4 w-4" />
                <span>New Role</span>
              </button>
            )}
          </div>

          {loading ? (
            <div className="rounded-2xl border border-[#DCE5F0] bg-white p-8 text-center text-sm text-[#546B7A]">
              Loading accounts and permissions...
            </div>
          ) : tab === "users" && canManageUsers ? (
            <div className="overflow-hidden rounded-2xl border border-[#DCE5F0] bg-white shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DCE5F0] bg-[#F5F8FC] text-xs font-bold uppercase tracking-wider text-[#546B7A]">
                    <tr>
                      <th className="px-5 py-3.5">Emp ID</th>
                      <th className="px-5 py-3.5">Name &amp; Email</th>
                      <th className="px-5 py-3.5">Role</th>
                      <th className="px-5 py-3.5">Verification</th>
                      <th className="px-5 py-3.5">Status</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE5F0]">
                    {users.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-5 py-8 text-center text-xs text-[#546B7A]"
                        >
                          No accounts found yet.
                        </td>
                      </tr>
                    ) : (
                      users.map((u) => (
                        <tr key={u.id} className="hover:bg-[#F5F8FC]/60">
                          <td className="px-5 py-4">
                            <span className="rounded-lg bg-[#E1EFFF] px-2.5 py-1 font-mono text-xs font-bold text-[#1A54EB]">
                              {u.emp_id || "—"}
                            </span>
                          </td>
                          <td className="px-5 py-4">
                            <p className="font-semibold text-[#071C26]">{u.full_name}</p>
                            <p className="text-xs text-[#546B7A]">{u.email}</p>
                          </td>
                          <td className="px-5 py-4">
                            <div className="flex flex-wrap gap-1.5">
                              {u.roles.length === 0 ? (
                                <span className="text-xs text-[#546B7A]">None</span>
                              ) : (
                                u.roles.map((r) => (
                                  <span
                                    key={r.id}
                                    className="rounded-md bg-[#F5F8FC] border border-[#DCE5F0] px-2 py-0.5 text-xs font-semibold text-[#071C26]"
                                  >
                                    {r.name}
                                  </span>
                                ))
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-4">
                            {u.email_verified ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                                <MailCheck className="h-3.5 w-3.5" />
                                <span>Verified</span>
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                                Pending Email
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-4">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                u.is_active
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-red-50 text-red-700"
                              }`}
                            >
                              {u.is_active ? "Active" : "Disabled"}
                            </span>
                          </td>
                          <td className="px-5 py-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              {!u.email_verified && (
                                <button
                                  type="button"
                                  onClick={() => handleResendVerification(u)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5F0] bg-[#E1EFFF]/60 px-2.5 py-1.5 text-xs font-semibold text-[#1A54EB] hover:bg-[#E1EFFF]"
                                  title="Resend 6-digit verification OTP"
                                >
                                  <Send className="h-3 w-3" />
                                  <span>Resend</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                className="rounded-lg border border-[#DCE5F0] px-3 py-1.5 text-xs font-semibold text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB]"
                              >
                                Edit
                              </button>
                              {u.id !== user?.id && !u.is_superuser && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                                  aria-label={`Delete ${u.email}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : tab === "roles" ? (
            <div className="grid gap-4 md:grid-cols-2">
              {roles.map((role) => (
                <div
                  key={role.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E1EFFF] text-[#1A54EB]">
                          <Shield className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-base font-bold text-[#071C26]">
                            {role.name}
                          </h3>
                          <p className="text-xs text-[#546B7A]">
                            {role.user_count} user(s) •{" "}
                            {role.is_system ? "System role" : "Custom role"}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          role.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {role.is_active ? "Active" : "Inactive"}
                      </span>
                    </div>

                    <p className="mt-3 text-xs text-[#546B7A]">
                      {role.description || "No description provided."}
                    </p>

                    <div className="mt-4 space-y-2.5">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#546B7A]">
                          Authorized Tools
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {role.tools.length === 0 ? (
                            <span className="text-xs text-[#546B7A]">None</span>
                          ) : (
                            role.tools.map((t) => (
                              <span
                                key={t.id}
                                className="rounded-md bg-[#E1EFFF] px-2 py-0.5 text-xs font-semibold text-[#1A54EB]"
                              >
                                {t.name}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#546B7A]">
                          Allowed Actions ({role.permissions.length})
                        </p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {role.permissions.map((p) => (
                            <span
                              key={p.id}
                              className="rounded-md border border-[#DCE5F0] bg-[#F5F8FC] px-2 py-0.5 text-[11px] font-medium text-[#071C26]"
                            >
                              {p.name}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {canManageRoles && (
                    <div className="mt-5 flex items-center justify-end gap-2 border-t border-[#DCE5F0] pt-3">
                      <button
                        type="button"
                        onClick={() => openEditRole(role)}
                        className="rounded-lg border border-[#DCE5F0] px-3 py-1.5 text-xs font-semibold text-[#071C26] hover:bg-[#E1EFFF] hover:text-[#1A54EB]"
                      >
                        Edit Role
                      </button>
                      {!role.is_system && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRole(role)}
                          className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                          aria-label={`Delete ${role.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
              <div className="space-y-4 rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-sm">
                <div>
                  <p className="text-sm font-bold text-[#071C26]">User Overrides</p>
                  <p className="mt-1 text-xs text-[#546B7A]">
                    Explicit deny, allow, and timezone-aware temporary grants.
                  </p>
                </div>
                <div className="max-h-[520px] space-y-1 overflow-y-auto">
                  {users.map((target) => (
                    <button
                      type="button"
                      key={target.id}
                      onClick={() => void openUserPermissions(target)}
                      className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
                        selectedPermissionUser?.id === target.id
                          ? "bg-[#E1EFFF] text-[#1A54EB]"
                          : "text-[#071C26] hover:bg-[#F5F8FC]"
                      }`}
                    >
                      <span className="block truncate text-sm font-semibold">{target.full_name}</span>
                      <span className="block truncate text-[11px] text-[#546B7A]">{target.email}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                {selectedPermissionUser && permissionResolution ? (
                  <div className="rounded-2xl border border-[#DCE5F0] bg-white p-5 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-base font-bold text-[#071C26]">
                          {selectedPermissionUser.full_name}
                        </p>
                        <p className="text-xs text-[#546B7A]">
                          Effective permissions: {permissionResolution.allowed.length}
                        </p>
                      </div>
                      <input
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Reason for change"
                        className="w-full max-w-xs rounded-xl border border-[#DCE5F0] px-3 py-2 text-xs"
                      />
                    </div>

                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#DCE5F0] text-[#546B7A]">
                          <tr>
                            <th className="py-2 pr-3">Permission</th>
                            <th className="px-2 py-2 text-center">Inherited</th>
                            <th className="px-2 py-2 text-center">Allow</th>
                            <th className="px-2 py-2 text-center">Deny</th>
                            <th className="px-2 py-2 text-center">Inherit default</th>
                            <th className="px-2 py-2 text-center">Expires At</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#DCE5F0]">
                          {permissions.map((permission) => {
                            const override = permissionOverrides.find(
                              (item) => item.permission_id === permission.id
                            );
                            const inherited = permissionResolution.inherited.includes(permission.code);
                            return (
                              <tr key={permission.id}>
                                <td className="py-2 pr-3 font-medium text-[#071C26]">{permission.name}</td>
                                <td className="px-2 py-2 text-center">{inherited ? "Yes" : "—"}</td>
                                <td className="px-2 py-2 text-center">
                                  <input
                                    type="radio"
                                    checked={override?.effect === "allow"}
                                    onChange={() =>
                                      setUserPermissionEffect(permission, "allow")
                                    }
                                    aria-label={`Allow ${permission.name}`}
                                  />
                                </td>
                                <td className="px-2 py-2 text-center">
                                  <input
                                    type="radio"
                                    checked={override?.effect === "deny"}
                                    onChange={() =>
                                      setUserPermissionEffect(permission, "deny")
                                    }
                                    aria-label={`Deny ${permission.name}`}
                                  />
                                </td>
                                <td className="px-2 py-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => setUserPermissionEffect(permission, null)}
                                    className="rounded border border-[#DCE5F0] px-2 py-1"
                                  >
                                    Reset
                                  </button>
                                </td>
                                <td className="px-2 py-2">
                                  {override ? (
                                    <input
                                      type="datetime-local"
                                      value={
                                        override.expires_at
                                          ? override.expires_at.slice(0, 16)
                                          : ""
                                      }
                                      onChange={(e) =>
                                        setPermissionOverrides((current) =>
                                          current.map((item) =>
                                            item.permission_id === permission.id
                                              ? {
                                                  ...item,
                                                  expires_at: e.target.value
                                                    ? new Date(e.target.value).toISOString()
                                                    : null,
                                                }
                                              : item
                                          )
                                        )
                                      }
                                      className="min-w-44 rounded-lg border border-[#DCE5F0] px-2 py-1"
                                      aria-label={`Expiration for ${permission.name}`}
                                    />
                                  ) : (
                                    <span className="text-[#546B7A]">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() => void saveUserPermissionOverrides()}
                        disabled={savingOverrides}
                        className="rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                      >
                        {savingOverrides ? "Saving..." : "Save Overrides"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-dashed border-[#DCE5F0] bg-white p-8 text-center text-sm text-[#546B7A]">
                    Select a user to view inherited, allowed, denied, and restricted permissions.
                  </div>
                )}

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-sm">
                    <p className="text-sm font-bold text-[#071C26]">Permission Groups</p>
                    <div className="mt-3 space-y-2">
                      {permissionGroups.map((group) => (
                        <div key={group.id} className="rounded-xl bg-[#F5F8FC] px-3 py-2">
                          <p className="text-xs font-bold text-[#071C26]">{group.name}</p>
                          <p className="text-[11px] text-[#546B7A]">
                            {group.permissions.length} permission(s)
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[#DCE5F0] bg-white p-4 shadow-sm">
                    <p className="text-sm font-bold text-[#071C26]">Recent Permission Audit</p>
                    <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                      {permissionAudit.slice(0, 12).map((entry) => (
                        <div key={entry.id} className="rounded-xl border border-[#DCE5F0] px-3 py-2">
                          <p className="text-xs font-semibold text-[#071C26]">{entry.action}</p>
                          <p className="text-[11px] text-[#546B7A]">
                            {entry.actor_email || "System"} • {new Date(entry.created_at).toLocaleString()}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* User Create / Edit Modal */}
          {userFormOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="rbac-user-modal-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#071C26]/40 p-4"
            >
              <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#DCE5F0] bg-white p-5 sm:p-6 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <h3 id="rbac-user-modal-title" className="text-lg font-bold text-[#071C26]">
                    {editingUser
                      ? `Edit ${editingUser.full_name} (ID ${editingUser.emp_id})`
                      : isPortalAdmin
                      ? "Create Store Manager or Store Staff"
                      : "Create Store Staff Account"}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setUserFormOpen(false)}
                    aria-label="Close account modal"
                    className="rounded-lg p-1.5 text-[#546B7A] hover:bg-[#F5F8FC]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                {!editingUser && (
                  <p className="mt-1 text-xs text-[#546B7A]">
                    A unique 5-digit Employee ID will be generated automatically and a 5-minute,
                    6-digit verification OTP will be sent by email.
                  </p>
                )}

                <form onSubmit={handleSaveUser} className="mt-4 space-y-4">
                  {!editingUser && (
                    <div>
                      <label htmlFor="rbac-user-email" className="mb-1 block text-xs font-semibold text-[#071C26]">
                        Email Address
                      </label>
                      <input
                        id="rbac-user-email"
                        type="email"
                        required
                        value={uEmail}
                        onChange={(e) => setUEmail(e.target.value)}
                        placeholder="staff@dhirajsons.com"
                        className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-sm outline-none focus:border-[#1A54EB] focus:bg-white"
                      />
                    </div>
                  )}
                  <div>
                    <label htmlFor="rbac-user-name" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Full Name
                    </label>
                    <input
                      id="rbac-user-name"
                      type="text"
                      required
                      value={uName}
                      onChange={(e) => setUName(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-sm outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="rbac-user-password" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      {editingUser
                        ? "New Password (leave blank to keep current)"
                        : "Password"}
                    </label>
                    <input
                      id="rbac-user-password"
                      type="password"
                      required={!editingUser}
                      minLength={8}
                      value={uPassword}
                      onChange={(e) => setUPassword(e.target.value)}
                      placeholder={
                        editingUser
                          ? "Leave blank to keep existing"
                          : "Enter a strong password"
                      }
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-sm outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-[#071C26]">
                      Assigned Role
                    </p>
                    {!isPortalAdmin ? (
                      <div className="rounded-xl border border-[#DCE5F0] bg-[#E1EFFF]/50 px-3 py-2.5 text-xs font-semibold text-[#1A54EB]">
                        Store Staff (Store Managers can create Store Staff accounts only)
                      </div>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {assignableRoles.map((r) => (
                          <label
                            key={r.id}
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE5F0] p-2.5 text-xs font-medium hover:bg-[#F5F8FC]"
                          >
                            <input
                              type="checkbox"
                              checked={uRoleIds.includes(r.id)}
                              onChange={() =>
                                setURoleIds((prev) => toggleNumber(prev, r.id))
                              }
                              className="h-4 w-4 accent-[#1A54EB]"
                            />
                            <span>{r.name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  {isPortalAdmin && (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-[#071C26]">
                        Direct Tool Grants (Optional Override)
                      </p>
                      <div className="grid gap-2">
                        {tools.map((t) => (
                          <label
                            key={t.id}
                            className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE5F0] p-2.5 text-xs font-medium hover:bg-[#F5F8FC]"
                          >
                            <input
                              type="checkbox"
                              checked={uToolIds.includes(t.id)}
                              onChange={() =>
                                setUToolIds((prev) => toggleNumber(prev, t.id))
                              }
                              className="h-4 w-4 accent-[#1A54EB]"
                            />
                            <span>{t.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-5">
                    <label className="flex items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={uActive}
                        onChange={(e) => setUActive(e.target.checked)}
                        className="h-4 w-4 accent-[#1A54EB]"
                      />
                      <span>Account Active</span>
                    </label>
                    {isPortalAdmin && (
                      <>
                        <label className="flex items-center gap-2 text-xs font-semibold">
                          <input
                            type="checkbox"
                            checked={uEmailVerified}
                            onChange={(e) => setUEmailVerified(e.target.checked)}
                            className="h-4 w-4 accent-[#1A54EB]"
                          />
                          <span>Email Verified</span>
                        </label>
                        <label className="flex items-center gap-2 text-xs font-semibold">
                          <input
                            type="checkbox"
                            checked={uStaff}
                            onChange={(e) => setUStaff(e.target.checked)}
                            className="h-4 w-4 accent-[#1A54EB]"
                          />
                          <span>Portal Admin Access</span>
                        </label>
                      </>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setUserFormOpen(false)}
                      className="rounded-xl border border-[#DCE5F0] px-4 py-2 text-sm font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingUser}
                      className="rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7] disabled:opacity-60"
                    >
                      {savingUser ? "Saving..." : "Save Account"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Role Modal */}
          {roleFormOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="rbac-role-modal-title"
              className="fixed inset-0 z-50 flex items-center justify-center bg-[#071C26]/40 p-4"
            >
              <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#DCE5F0] bg-white p-5 sm:p-6 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <h3 id="rbac-role-modal-title" className="text-lg font-bold text-[#071C26]">
                    {editingRole ? `Edit Role — ${editingRole.name}` : "Create Custom Role"}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setRoleFormOpen(false)}
                    aria-label="Close role dialog"
                    className="rounded-lg p-1.5 text-[#546B7A] hover:bg-[#F5F8FC]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <form onSubmit={handleSaveRole} className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="rbac-role-name" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Role Name
                    </label>
                    <input
                      id="rbac-role-name"
                      type="text"
                      required
                      value={rName}
                      onChange={(e) => setRName(e.target.value)}
                      placeholder="e.g. Print Operator"
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-sm outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="rbac-role-desc" className="mb-1 block text-xs font-semibold text-[#071C26]">
                      Description
                    </label>
                    <textarea
                      id="rbac-role-desc"
                      rows={2}
                      value={rDesc}
                      onChange={(e) => setRDesc(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE5F0] bg-[#F5F8FC] px-3 py-2 text-sm outline-none focus:border-[#1A54EB] focus:bg-white"
                    />
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-[#071C26]">
                      Authorized Tools
                    </p>
                    <div className="grid gap-2">
                      {tools.map((t) => (
                        <label
                          key={t.id}
                          className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE5F0] p-2.5 text-xs font-medium hover:bg-[#F5F8FC]"
                        >
                          <input
                            type="checkbox"
                            checked={rToolIds.includes(t.id)}
                            onChange={() => setRToolIds((prev) => toggleNumber(prev, t.id))}
                            className="h-4 w-4 accent-[#1A54EB]"
                          />
                          <span>{t.name}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-[#071C26]">
                      What This Role Can Do
                    </p>
                    <div className="grid gap-2">
                      {permissions.map((p) => (
                        <label
                          key={p.id}
                          className="flex cursor-pointer items-start gap-2 rounded-xl border border-[#DCE5F0] p-2.5 text-xs hover:bg-[#F5F8FC]"
                        >
                          <input
                            type="checkbox"
                            checked={rPermIds.includes(p.id)}
                            onChange={() => setRPermIds((prev) => toggleNumber(prev, p.id))}
                            className="mt-0.5 h-4 w-4 accent-[#1A54EB]"
                          />
                          <div>
                            <p className="font-semibold text-[#071C26]">{p.name}</p>
                            {p.description && (
                              <p className="text-[11px] text-[#546B7A]">{p.description}</p>
                            )}
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={rActive}
                      onChange={(e) => setRActive(e.target.checked)}
                      className="h-4 w-4 accent-[#1A54EB]"
                    />
                    <span>Role Active</span>
                  </label>

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setRoleFormOpen(false)}
                      className="rounded-xl border border-[#DCE5F0] px-4 py-2 text-sm font-semibold text-[#071C26] hover:bg-[#F5F8FC]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingRole}
                      className="rounded-xl bg-[#1A54EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1546C7] disabled:opacity-60"
                    >
                      {savingRole ? "Saving..." : "Save Role"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export default function RBACAdminPage() {
  const { user } = useAuth();
  const isAdmin = Boolean(
    user?.is_superuser || user?.roles.some((r) => r.slug === "super-admin")
  );

  return (
    <PortalShell
      title={isAdmin ? "Users & Access" : "Store Staff Management"}
      subtitle={
        isAdmin
          ? "Create Store Managers & Store Staff, manage roles, and control tool access"
          : "Add Store Staff accounts with automatic 5-digit Employee ID and email verification"
      }
    >
      <RBACAdminContent />
    </PortalShell>
  );
}
