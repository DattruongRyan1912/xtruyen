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
