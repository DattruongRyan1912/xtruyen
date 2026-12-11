export const STAFF_ROLES = ["super_admin", "admin", "editor", "moderator"] as const;

export type StaffRole = (typeof STAFF_ROLES)[number];

export function canAccessAdmin(role?: string | null): boolean {
  if (!role) return false;
  return (STAFF_ROLES as readonly string[]).includes(role);
}

export function canManageStories(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

export function canPublishOrDeleteStories(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canModerateComments(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "moderator";
}

export function canPurgeCache(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageTaxonomies(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

export function canDeleteTaxonomy(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canScheduleChapter(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageAudio(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

export function canDeleteAudio(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageUsers(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageFeedback(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "moderator";
}

export function canViewAuditLogs(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canViewAnalytics(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageOperations(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageImport(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

export function canManageTranslations(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

export function canApproveTranslations(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

export function canManageTTSQueue(role?: string | null): boolean {
  return role === "super_admin" || role === "admin" || role === "editor";
}

export function canViewPermissionsMatrix(role?: string | null): boolean {
  return role === "super_admin" || role === "admin";
}

const ALL_USER_ROLES = ["reader", "editor", "moderator", "admin", "super_admin"] as const;
const ADMIN_MANAGEABLE_ROLES = ["reader", "editor", "moderator"] as const;

export function canManageTargetUser(
  actorRole?: string | null,
  actorId?: number | null,
  targetRole?: string | null,
  targetId?: number | null
): boolean {
  if (!actorRole || actorId == null || targetId == null) return false;
  if (actorId === targetId) return false;
  if (!targetRole || !(ALL_USER_ROLES as readonly string[]).includes(targetRole)) {
    return false;
  }
  if (actorRole === "super_admin") {
    return true;
  }
  if (actorRole === "admin") {
    return (ADMIN_MANAGEABLE_ROLES as readonly string[]).includes(targetRole);
  }
  return false;
}

export function canAssignRole(
  actorRole?: string | null,
  newRole?: string | null
): boolean {
  if (!actorRole || !newRole) return false;
  if (actorRole === "super_admin") {
    return (ALL_USER_ROLES as readonly string[]).includes(newRole);
  }
  if (actorRole === "admin") {
    return (ADMIN_MANAGEABLE_ROLES as readonly string[]).includes(newRole);
  }
  return false;
}

export function sanitizeReturnTo(raw?: string | null, fallback = "/admin"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw;
  if (!trimmed || trimmed !== trimmed.trim()) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(trimmed)) return fallback;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return fallback;

  try {
    const parsed = new URL(trimmed, "http://localhost");
    if (parsed.origin !== "http://localhost") return fallback;
    if (!parsed.pathname.startsWith("/") || parsed.pathname.startsWith("//")) {
      return fallback;
    }
    if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
