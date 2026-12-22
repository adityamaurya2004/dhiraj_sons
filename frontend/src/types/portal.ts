export type CardLanguage = "en" | "hi" | "gu";

export type ProductUnit = "Ltr" | "ml" | "Kg" | "gm" | "Pcs";

export interface RoleSummary {
  id: number;
  name: string;
  slug: string;
  description: string;
  is_system: boolean;
  is_active: boolean;
}

export interface RBACPermission {
  id: number;
  code: string;
  name: string;
  description: string;
  tool: number | null;
  tool_slug: string | null;
}

export interface ToolMetadata {
  id: number;
  slug: string;
  name: string;
  description: string;
  category: string;
  route_path: string;
  icon: string;
  required_permission: string;
  is_active: boolean;
  sort_order: number;
}

export interface PermissionOverride {
  id: number;
  permission_id: number;
  effect: "allow" | "deny";
  expires_at: string | null;
  reason: string;
  created_at: string;
  updated_at: string;
}

export interface PermissionResolution {
  allowed: string[];
  denied: string[];
  inherited: string[];
  overrides: string[];
}

export interface PermissionGroup {
  id: number;
  name: string;
  slug: string;
  description: string;
  is_active: boolean;
  permissions: RBACPermission[];
  roles: RoleSummary[];
  created_at: string;
  updated_at: string;
}

export interface PermissionAuditEntry {
  id: number;
  action: string;
  actor_email: string | null;
  affected_user_email: string | null;
  affected_role_name: string | null;
  previous_state: Record<string, unknown>;
  new_state: Record<string, unknown>;
  reason: string;
  created_at: string;
}

export interface RoleDetail extends RoleSummary {
  permissions: RBACPermission[];
  tools: ToolMetadata[];
  user_count: number;
  created_at: string;
  updated_at: string;
}

export interface UserProfile {
  id: string;
  emp_id: string | null;
  email: string;
  full_name: string;
  email_verified: boolean;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  created_by_email?: string | null;
  roles: RoleSummary[];
  permissions: string[];
  tools: ToolMetadata[];
  direct_tool_ids?: number[];
  direct_tools?: ToolMetadata[];
  created_at: string;
  last_login: string | null;
}

export interface OfferProduct {
  id: string;
  sourceRowNumber?: number;
  itemCode: string;
  nameEn: string;
  nameHi: string;
  nameGu: string;
  packQty: number;
  unit: ProductUnit;
  mrp: number;
  dhirajPrice: number;
  discountPercent?: number | null;
  customPricePerUnit?: string;
  printCopies: number;
  languages: CardLanguage[];
  selected: boolean;
  rawImportErrors?: string[];
}

export interface ProductValidationError {
  field: string;
  message: string;
}
