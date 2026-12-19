import crypto from "node:crypto";

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 500; error: string };

/**
 * Validates `Authorization: Bearer <CRON_SECRET>` using constant-time SHA-256 comparison.
 * Never reads secrets from URL query parameters.
 */
export function verifyCronBearerAuth(request: Request): CronAuthResult {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const providedToken = authHeader.slice(7).trim();
  if (!providedToken) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const expectedSecret = process.env.CRON_SECRET?.trim();
  if (!expectedSecret) {
    return { ok: false, status: 500, error: "CRON_SECRET is not configured" };
  }

  const providedDigest = crypto.createHash("sha256").update(providedToken, "utf8").digest();
  const expectedDigest = crypto.createHash("sha256").update(expectedSecret, "utf8").digest();

  if (!crypto.timingSafeEqual(providedDigest, expectedDigest)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true };
}
