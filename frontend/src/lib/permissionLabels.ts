const FRIENDLY_PERMISSION_LABELS: Record<
  string,
  { label: string; summary: string }
> = {
  "portal.dashboard.view": {
    label: "View Portal Dashboard",
    summary: "Open the home dashboard and view assigned tools.",
  },
  "tools.offer_card.use": {
    label: "Use Offer Card Printing",
    summary: "Upload Excel sheets, translate names, and print A4 offer posters.",
  },
  "users.manage": {
    label: "Manage Staff Accounts",
    summary: "Create, update, enable or disable portal user accounts.",
  },
  "roles.manage": {
    label: "Manage Roles & Tool Access",
    summary: "Configure staff roles and choose which tools each role can open.",
  },
  "tools.manage": {
    label: "Manage Portal Tools",
    summary: "Configure and activate tools available in the portal.",
  },
};

export function getFriendlyPermissionLabel(code: string): string {
  const hit = FRIENDLY_PERMISSION_LABELS[code];
  if (hit) return hit.label;

  return code
    .split(/[._-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function getFriendlyPermissionSummary(code: string): string {
  return (
    FRIENDLY_PERMISSION_LABELS[code]?.summary ||
    "Authorized capability for your account."
  );
}
