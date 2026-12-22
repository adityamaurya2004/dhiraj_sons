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

const TAB_SESSION_KEY = "ds_tab_session_v1";

export interface TabSession {
  tabId: string;
  access: string;
  refresh: string;
}

export function getTabSession(): TabSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TabSession>;
    if (!parsed.tabId || !parsed.access || !parsed.refresh) return null;
    return {
      tabId: parsed.tabId,
      access: parsed.access,
      refresh: parsed.refresh,
    };
  } catch {
    return null;
  }
}

export function setTabSession(session: TabSession): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(TAB_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearTabSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_SESSION_KEY);
  } catch {
    // Ignore
  }
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown> | null;

  constructor(message: string, status: number, data: Record<string, unknown> | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

function extractErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const obj = data as Record<string, unknown>;
  if (typeof obj.detail === "string") return obj.detail;
  if (Array.isArray(obj.non_field_errors) && typeof obj.non_field_errors[0] === "string") {
    return obj.non_field_errors[0];
  }
  for (const val of Object.values(obj)) {
    if (Array.isArray(val) && typeof val[0] === "string") return val[0];
    if (typeof val === "string") return val;
  }
  return fallback;
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  const session = getTabSession();
  if (!session) return false;

  if (!refreshPromise) {
    refreshPromise = fetch("/api/auth/refresh/", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-Tab-Session": session.tabId,
      },
      body: JSON.stringify({ refresh: session.refresh }),
    })
      .then(async (res) => {
        if (!res.ok) {
          clearTabSession();
          return false;
        }
        const data = (await res.json()) as { access?: string; refresh?: string };
        if (!data.access) {
          clearTabSession();
          return false;
        }
        setTabSession({
          tabId: session.tabId,
          access: data.access,
          refresh: data.refresh || session.refresh,
        });
        return true;
      })
      .catch(() => {
        clearTabSession();
        return false;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const { skipAuthRefresh, headers, ...rest } = options;

  const doFetch = () => {
    const session = getTabSession();
    const authHeaders: Record<string, string> = {};
    if (session) {
      authHeaders.Authorization = `Bearer ${session.access}`;
      authHeaders["X-Tab-Session"] = session.tabId;
    }

    return fetch(path, {
      ...rest,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders,
        ...headers,
      },
    });
  };

  let res = await doFetch();

  if (res.status === 401 && !skipAuthRefresh && !path.includes("/api/auth/login/")) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      res = await doFetch();
    }
  }

  if (res.status === 204) {
    return undefined as T;
  }

  let data: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }

  if (!res.ok) {
    const msg = extractErrorMessage(data, `Request failed with status ${res.status}`);
    throw new ApiError(msg, res.status, (data as Record<string, unknown>) || null);
  }

  return data as T;
}

export const authApi = {
  login: async (identifier: string, password: string) => {
    const tabId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const res = await apiFetch<{
      user: UserProfile;
      access: string;
      refresh: string;
      tab_id: string;
    }>("/api/auth/login/", {
      method: "POST",
      body: JSON.stringify({ identifier, password, tab_id: tabId }),
      skipAuthRefresh: true,
    });

    setTabSession({
      tabId: res.tab_id || tabId,
      access: res.access,
      refresh: res.refresh,
    });
    return res;
  },

  verifyEmail: (payload: { uid: string; token: string }) =>
    apiFetch<{
      detail: string;
      emp_id: string;
      email: string;
      full_name: string;
    }>("/api/auth/verify-email/", {
      method: "POST",
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    }),

  verifyOTP: (payload: { identifier: string; otp: string }) =>
    apiFetch<{
      detail: string;
      emp_id: string;
      email: string;
      full_name: string;
    }>("/api/auth/verify-otp/", {
      method: "POST",
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    }),

  logout: async () => {
    const session = getTabSession();
    try {
      return await apiFetch<{ detail: string }>("/api/auth/logout/", {
        method: "POST",
        body: JSON.stringify(session ? { refresh: session.refresh } : {}),
        skipAuthRefresh: true,
      });
    } finally {
      clearTabSession();
    }
  },

  getMe: () => apiFetch<{ user: UserProfile }>("/api/auth/me/"),

  updateProfile: (full_name: string) =>
    apiFetch<{ detail: string; user: UserProfile }>("/api/auth/me/", {
      method: "PATCH",
      body: JSON.stringify({ full_name }),
    }),

  changePassword: async (payload: {
    current_password: string;
    new_password: string;
    confirm_password: string;
  }) => {
    const res = await apiFetch<{
      detail: string;
      access?: string;
      refresh?: string;
    }>("/api/auth/change-password/", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const session = getTabSession();
    if (session && res.access && res.refresh) {
      setTabSession({
        tabId: session.tabId,
        access: res.access,
        refresh: res.refresh,
      });
    }
    return res;
  },

  forgotPassword: (email: string) =>
    apiFetch<{ detail: string }>("/api/auth/forgot-password/", {
      method: "POST",
      body: JSON.stringify({ email }),
      skipAuthRefresh: true,
    }),

  resetPassword: (payload: {
    uid: string;
    token: string;
    new_password: string;
    confirm_password: string;
  }) =>
    apiFetch<{ detail: string }>("/api/auth/reset-password/", {
      method: "POST",
      body: JSON.stringify(payload),
      skipAuthRefresh: true,
    }),
};

export const toolsApi = {
  getAccessibleTools: () => apiFetch<{ tools: ToolMetadata[] }>("/api/tools/"),
  checkToolAccess: (slug: string) =>
    apiFetch<{ authorized: boolean; tool: ToolMetadata }>(`/api/tools/${slug}/access/`),
  translateProductNames: (items: string[]) =>
    apiFetch<{
      translations: Record<string, { en: string; hi: string; gu: string }>;
    }>("/api/tools/offer-card-printing/translate/", {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
};

export const rbacApi = {
  getMetadata: () =>
    apiFetch<{
      is_portal_admin: boolean;
      can_manage_roles: boolean;
      assignable_roles: Array<{
        id: number;
        name: string;
        slug: string;
        description: string;
      }>;
      permissions: RBACPermission[];
      tools: ToolMetadata[];
    }>("/api/rbac/metadata/"),

  getUsers: () => apiFetch<{ users: UserProfile[] }>("/api/rbac/users/"),

  createUser: (payload: {
    email: string;
    full_name: string;
    password?: string;
    email_verified?: boolean;
    is_active: boolean;
    is_staff: boolean;
    role_ids: number[];
    direct_tool_ids: number[];
  }) =>
    apiFetch<{
      user: UserProfile;
      generated_emp_id: string;
      generated_password: string | null;
      verification_email_sent: boolean;
      dev_verification_url?: string;
    }>("/api/rbac/users/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: string,
    payload: {
      full_name?: string;
      email_verified?: boolean;
      is_active?: boolean;
      is_staff?: boolean;
      password?: string;
      role_ids?: number[];
      direct_tool_ids?: number[];
    }
  ) =>
    apiFetch<{ user: UserProfile }>(`/api/rbac/users/${userId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  resendVerification: (userId: string) =>
    apiFetch<{ detail: string; dev_verification_url?: string }>(
      `/api/rbac/users/${userId}/resend-verification/`,
      { method: "POST", body: JSON.stringify({}) }
    ),

  deleteUser: (userId: string) =>
    apiFetch<void>(`/api/rbac/users/${userId}/`, { method: "DELETE" }),

  getRoles: () => apiFetch<{ roles: RoleDetail[] }>("/api/rbac/roles/"),

  createRole: (payload: {
    name: string;
    slug: string;
    description: string;
    is_active: boolean;
    permission_ids: number[];
    tool_ids: number[];
  }) =>
    apiFetch<{ role: RoleDetail }>("/api/rbac/roles/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateRole: (
    roleId: number,
    payload: {
      name?: string;
      description?: string;
      is_active?: boolean;
      permission_ids?: number[];
      tool_ids?: number[];
    }
  ) =>
    apiFetch<{ role: RoleDetail }>(`/api/rbac/roles/${roleId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  deleteRole: (roleId: number) =>
    apiFetch<void>(`/api/rbac/roles/${roleId}/`, { method: "DELETE" }),

  duplicateRole: (roleId: number, payload: { name: string; reason?: string }) =>
    apiFetch<{ role: RoleDetail }>(`/api/rbac/roles/${roleId}/duplicate/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getUserPermissions: (userId: string) =>
    apiFetch<{
      user: UserProfile;
      resolution: PermissionResolution;
      role_permissions: string[];
      overrides: PermissionOverride[];
    }>(`/api/rbac/users/${userId}/permissions/`),

  replaceUserPermissions: (
    userId: string,
    payload: {
      reason?: string;
      overrides: Array<{
        permission_id: number;
        effect: "allow" | "deny";
        expires_at?: string | null;
        reason?: string;
      }>;
    }
  ) =>
    apiFetch<{ detail: string }>(`/api/rbac/users/${userId}/permissions/`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getPermissionGroups: () =>
    apiFetch<{ groups: PermissionGroup[] }>("/api/rbac/permission-groups/"),

  createPermissionGroup: (payload: {
    name: string;
    slug: string;
    description: string;
    is_active: boolean;
    permission_ids: number[];
    role_ids?: number[];
    user_ids?: number[];
    reason?: string;
  }) =>
    apiFetch<{ group: PermissionGroup }>("/api/rbac/permission-groups/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updatePermissionGroup: (
    groupId: number,
    payload: {
      name?: string;
      description?: string;
      is_active?: boolean;
      permission_ids?: number[];
      role_ids?: number[];
      user_ids?: number[];
      reason?: string;
    }
  ) =>
    apiFetch<{ group: PermissionGroup }>(
      `/api/rbac/permission-groups/${groupId}/`,
      { method: "PATCH", body: JSON.stringify(payload) }
    ),

  deletePermissionGroup: (groupId: number) =>
    apiFetch<void>(`/api/rbac/permission-groups/${groupId}/`, {
      method: "DELETE",
    }),

  getPermissionAudit: (params?: { user_id?: string; role_id?: number }) => {
    const search = new URLSearchParams();
    if (params?.user_id) search.set("user_id", params.user_id);
    if (params?.role_id) search.set("role_id", String(params.role_id));
    const suffix = search.toString() ? `?${search.toString()}` : "";
    return apiFetch<{ audit: PermissionAuditEntry[]; pagination: unknown }>(
      `/api/rbac/audit/${suffix}`
    );
  },
};
