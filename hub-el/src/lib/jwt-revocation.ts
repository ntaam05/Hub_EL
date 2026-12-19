import crypto from "crypto";
import {
  buildRedisKey,
  getRedisClient,
  isInsecureLocalNoRedisBypassEnabled,
  RedisUnavailableError,
} from "@/lib/redis";

const DEFAULT_REVOCATION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days (max refresh TTL)

export function hashTokenIdentifier(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function getTokenRevocationKey(token: string, jti?: string): string {
  if (typeof jti === "string" && jti.trim().length > 0) {
    return buildRedisKey("revoked", "jti", jti.trim());
  }
  return buildRedisKey("revoked", "tok", hashTokenIdentifier(token));
}

export function getUserRevocationKey(userId: string): string {
  return buildRedisKey("revoked", "user", userId.trim());
}

export interface RevocableTokenMetadata {
  id?: string;
  jti?: string;
  iat?: number;
  exp?: number;
}

export interface TokenRevocationCheckResult {
  revoked: boolean;
  unavailable: boolean;
  code?: "TOKEN_REVOKED" | "SESSION_REVOKED" | "AUTH_SERVICE_UNAVAILABLE";
  message?: string;
}

/**
 * Stores only `jti` or SHA-256 token hash in Redis (never plaintext JWT)
 * with TTL bounded by remaining token expiration.
 */
export async function revokeJwtToken(
  token: string,
  decoded?: RevocableTokenMetadata | null
): Promise<void> {
  if (!token || !token.trim()) return;
  const trimmed = token.trim();
  const key = getTokenRevocationKey(trimmed, decoded?.jti);
  const nowSec = Math.floor(Date.now() / 1000);
  const remainingSec =
    typeof decoded?.exp === "number" && Number.isFinite(decoded.exp)
      ? Math.max(1, Math.ceil(decoded.exp - nowSec))
      : DEFAULT_REVOCATION_TTL_SECONDS;

  const redis = getRedisClient();
  try {
    await redis.set(key, "1", remainingSec);
  } catch (err: unknown) {
    if (isInsecureLocalNoRedisBypassEnabled()) {
      console.warn(
        "[JwtRevocation] ALLOW_INSECURE_LOCAL_NO_REDIS=true skipping revokeJwtToken:",
        err instanceof Error ? err.message : String(err)
      );
      return;
    }
    throw err instanceof RedisUnavailableError
      ? err
      : new RedisUnavailableError(err instanceof Error ? err.message : "Redis set failed");
  }
}

/**
 * Revokes all tokens issued at or before the current timestamp for `userId`
 * across all nodes (used on password change, password reset, account delete, ban).
 */
export async function revokeAllUserJwtTokens(
  userId: string,
  ttlSeconds = DEFAULT_REVOCATION_TTL_SECONDS
): Promise<number> {
  const revokedAtMs = Date.now();
  const key = getUserRevocationKey(userId);
  const redis = getRedisClient();

  try {
    await redis.set(key, String(revokedAtMs), Math.max(60, ttlSeconds));
    return revokedAtMs;
  } catch (err: unknown) {
    if (isInsecureLocalNoRedisBypassEnabled()) {
      console.warn(
        "[JwtRevocation] ALLOW_INSECURE_LOCAL_NO_REDIS=true skipping revokeAllUserJwtTokens:",
        err instanceof Error ? err.message : String(err)
      );
      return revokedAtMs;
    }
    throw err instanceof RedisUnavailableError
      ? err
      : new RedisUnavailableError(err instanceof Error ? err.message : "Redis set failed");
  }
}

/**
 * Checks whether a token has been individually revoked OR belongs to a user
 * whose sessions were globally invalidated after `token.iat`.
 * Fails closed (`unavailable: true`) when Redis is unreachable.
 */
export async function checkJwtRevocation(
  token: string,
  decoded: { id: string; jti?: string; iat?: number }
): Promise<TokenRevocationCheckResult> {
  const redis = getRedisClient();
  const tokenKey = getTokenRevocationKey(token, decoded.jti);
  const userKey = getUserRevocationKey(decoded.id);

  try {
    const [tokenRevoked, userRevokedAtRaw] = await Promise.all([
      redis.get(tokenKey),
      redis.get(userKey),
    ]);

    if (tokenRevoked !== null) {
      return {
        revoked: true,
        unavailable: false,
        code: "TOKEN_REVOKED",
        message: "Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại!",
      };
    }

    if (userRevokedAtRaw !== null) {
      const revokedAtMs = Number(userRevokedAtRaw);
      const tokenIssuedAtMs =
        typeof decoded.iat === "number" && Number.isFinite(decoded.iat)
          ? decoded.iat * 1000
          : 0;

      // Reject tokens issued at or before global user revocation timestamp.
      // Tokens minted strictly after `revokedAtMs` (1s granularity for JWT `iat`) remain valid;
      // note JWT `iat` has 1s resolution, so `tokenIssuedAtMs <= revokedAtMs - 1000` handles same-second re-login safely
      // wait: if revoke runs BEFORE user re-logs in within same second, we should reject `tokenIssuedAtMs <= revokedAtMs`
      // unless revokedAtMs uses `Math.floor(Date.now() / 1000) * 1000` or `<`.
      // Let's compare millisecond precision vs JWT iat*1000 carefully:
      // Any token minted before password reset has `iat <= floor(revokedAtMs / 1000)`!
      //Wait: if user changes password at 10:00:00.200 (revokedAtMs = ...200) and logs in again at 10:00:01.000 (iat*1000 = ...1000),
      // `1000 > 200`, so login at +1s succeeds, and token minted at 10:00:00.100 (`iat*1000 = ...000`) has `000 <= 200` -> REVOKED!
      if (Number.isFinite(revokedAtMs) && tokenIssuedAtMs <= revokedAtMs) {
        return {
          revoked: true,
          unavailable: false,
          code: "SESSION_REVOKED",
          message: "Tài khoản vừa thay đổi bảo mật. Vui lòng đăng nhập lại!",
        };
      }
    }

    return { revoked: false, unavailable: false };
  } catch (err: unknown) {
    if (isInsecureLocalNoRedisBypassEnabled()) {
      console.warn(
        "[JwtRevocation] ALLOW_INSECURE_LOCAL_NO_REDIS=true skipping checkJwtRevocation:",
        err instanceof Error ? err.message : String(err)
      );
      return { revoked: false, unavailable: false };
    }

    return {
      revoked: true,
      unavailable: true,
      code: "AUTH_SERVICE_UNAVAILABLE",
      message: "Dịch vụ xác thực phân tán tạm thời không khả dụng. Vui lòng thử lại sau.",
    };
  }
}
