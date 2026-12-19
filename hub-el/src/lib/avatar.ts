/**
 * Resolves the canonical display avatar URL/data URI for a user,
 * preferring the newer `image` column over legacy `avatar`.
 */
export function resolveDisplayAvatar(
  user?: { image?: string | null; avatar?: string | null } | null
): string | null {
  if (!user) return null;
  const primary = typeof user.image === "string" ? user.image.trim() : "";
  if (primary) return primary;
  const fallback = typeof user.avatar === "string" ? user.avatar.trim() : "";
  return fallback || null;
}
