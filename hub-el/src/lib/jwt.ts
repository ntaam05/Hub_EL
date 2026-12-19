import crypto from "crypto";
import jwt from "jsonwebtoken";

const DEV_FALLBACK_SECRET = "hub-el-secret-key-mobile-jwt-2026";

export interface DecodedJwtPayload {
  id: string;
  email?: string;
  role?: string;
  name?: string;
  type?: "access" | "refresh" | string;
  jti?: string;
  iat?: number;
  exp?: number;
}

export const getJwtSecret = (): string => {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET or NEXTAUTH_SECRET is required in production");
  }
  return DEV_FALLBACK_SECRET;
};
const ACCESS_TOKEN_EXPIRY = "1h"; // 1 giờ
const REFRESH_TOKEN_EXPIRY = "30d"; // 30 ngày

export interface JwtUserPayload {
  id: string;
  email: string;
  role?: string;
  name?: string | null;
}

export function signAccessToken(payload: JwtUserPayload): string {
  return jwt.sign(
    {
      id: payload.id,
      email: payload.email,
      role: payload.role,
      name: payload.name,
      type: "access",
    },
    getJwtSecret(),
    { expiresIn: ACCESS_TOKEN_EXPIRY, jwtid: crypto.randomUUID() }
  );
}

export function signRefreshToken(payload: JwtUserPayload): string {
  return jwt.sign(
    {
      id: payload.id,
      email: payload.email,
      type: "refresh",
    },
    getJwtSecret(),
    { expiresIn: REFRESH_TOKEN_EXPIRY, jwtid: crypto.randomUUID() }
  );
}

export function verifyTokenIgnoringExpiration(token: string): DecodedJwtPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { ignoreExpiration: true });
    if (!decoded || typeof decoded !== "object" || typeof decoded.id !== "string") {
      return null;
    }
    return decoded as unknown as DecodedJwtPayload;
  } catch {
    return null;
  }
}

function verifyTokenWithType(
  token: string,
  expectedType: "access" | "refresh"
): DecodedJwtPayload {
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (
      !decoded ||
      typeof decoded !== "object" ||
      decoded.type !== expectedType ||
      typeof decoded.id !== "string" ||
      decoded.id.trim().length === 0
    ) {
      throw new Error("INVALID_TOKEN");
    }
    return decoded as unknown as DecodedJwtPayload;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === "TokenExpiredError") {
      throw new Error("TOKEN_EXPIRED");
    }
    throw new Error("INVALID_TOKEN");
  }
}

export function verifyAccessToken(token: string): DecodedJwtPayload {
  return verifyTokenWithType(token, "access");
}

export function verifyRefreshToken(token: string): DecodedJwtPayload {
  return verifyTokenWithType(token, "refresh");
}

export function verifyToken(token: string): DecodedJwtPayload {
  return verifyAccessToken(token);
}

