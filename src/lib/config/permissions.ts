/**
 * The permission keys a viewer can be granted (admins hold all). Shared by
 * the server (auth group mapping, tRPC gates) and the client (`hasPermission`),
 * so a new permission is one entry here.
 */

export const PERMISSIONS = [
  "scenario",
  "portfolio",
  "performance",
  "budget",
  "savings",
  "brokerage",
  "version",
  "contributionProfile",
  "sync",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** The gate on a procedure: the admin role, or one permission (admins hold all). */
export type StepGate = "admin" | Permission;

/** app_settings key prefix for RBAC group overrides. */
export const RBAC_SETTINGS_PREFIX = "rbac_group_";
export const RBAC_ADMIN_GROUP_KEY = "rbac_admin_group";
