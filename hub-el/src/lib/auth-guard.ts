import "server-only";

import crypto from "node:crypto";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export type AdminAuthFailureCode = "UNAUTHENTICATED" | "FORBIDDEN";

export type UserGuardResult =
  | {
      ok: true;
      userId: string;
    }
  | {
      ok: false;
      code: AdminAuthFailureCode;
      error: string;
    };

export type AdminGuardResult =
  | {
      ok: true;
      userId: string;
      role: string;
      isActive: true;
      adminName: string;
    }
  | {
      ok: false;
      code: AdminAuthFailureCode;
      error: string;
    };

type InternalVerificationResult =
  | {
      status: "ok";
      userId: string;
      role: string;
      isActive: true;
      adminName: string;
    }
  | {
      status: "unauthenticated" | "inactive" | "forbidden" | "db_error";
      code: AdminAuthFailureCode;
      error: string;
    };

async function verifyAdminIdentity(): Promise<InternalVerificationResult> {
  let session;
  try {
    session = await auth();
  } catch {
    return {
      status: "unauthenticated",
      code: "UNAUTHENTICATED",
      error: "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.",
    };
  }

  const userId = session?.user?.id;
  if (!userId) {
    return {
      status: "unauthenticated",
      code: "UNAUTHENTICATED",
      error: "Vui lòng đăng nhập để tiếp tục.",
    };
  }

  let user: {
    id: string;
    role: string;
    isActive: boolean;
    name: string | null;
    email: string | null;
  } | null = null;

  try {
    user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        isActive: true,
        name: true,
        email: true,
      },
    });
  } catch {
    return {
      status: "db_error",
      code: "FORBIDDEN",
      error: "Không thể xác thực quyền quản trị. Vui lòng thử lại sau.",
    };
  }

  if (!user) {
    return {
      status: "unauthenticated",
      code: "UNAUTHENTICATED",
      error: "Tài khoản không tồn tại hoặc phiên đăng nhập đã hết hạn.",
    };
  }

  if (user.isActive !== true) {
    return {
      status: "inactive",
      code: "FORBIDDEN",
      error: "Tài khoản của bạn đã bị khóa hoặc vô hiệu hóa.",
    };
  }

  if (typeof user.role !== "string" || user.role.trim().toLowerCase() !== "admin") {
    return {
      status: "forbidden",
      code: "FORBIDDEN",
      error: "Bạn không có quyền truy cập chức năng quản trị.",
    };
  }

  const adminName =
    user.name?.trim() ||
    session?.user?.name?.trim() ||
    user.email?.trim() ||
    "Admin";

  return {
    status: "ok",
    userId: user.id,
    role: user.role,
    isActive: true,
    adminName,
  };
}

/**
 * Verifies the current caller is an authenticated, active Admin user.
 * Never trusts client-supplied roles or names and always checks Prisma User state.
 */
export async function requireAdminAction(): Promise<AdminGuardResult> {
  const result = await verifyAdminIdentity();
  if (result.status !== "ok") {
    return {
      ok: false,
      code: result.code,
      error: result.error,
    };
  }

  return {
    ok: true,
    userId: result.userId,
    role: result.role,
    isActive: true,
    adminName: result.adminName,
  };
}

/**
 * Alias for Server Action / server-side Admin verification.
 */
export const requireAdminUser = requireAdminAction;

/**
 * Guards Admin Server Components/Layouts by redirecting unauthorized callers.
 */
export async function requireAdminPage() {
  const result = await verifyAdminIdentity();
  if (result.status === "ok") {
    return {
      userId: result.userId,
      role: result.role,
      isActive: true as const,
      adminName: result.adminName,
    };
  }

  if (result.status === "unauthenticated" || result.status === "inactive") {
    redirect("/login");
  }

  redirect("/dashboard");
}

/**
 * Verifies the current caller has a valid, active NextAuth user session.
 * Never trusts client-supplied userId parameters.
 */
export async function requireActiveUserAction(): Promise<UserGuardResult> {
  let session;
  try {
    session = await auth();
  } catch {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.",
    };
  }

  const userId = session?.user?.id;
  if (!userId || typeof userId !== "string") {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      error: "Vui lòng đăng nhập để tiếp tục.",
    };
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isActive: true, role: true },
    });

    if (!user) {
      return {
        ok: false,
        code: "UNAUTHENTICATED",
        error: "Tài khoản không tồn tại hoặc phiên đăng nhập đã hết hạn.",
      };
    }

    const isBanned = typeof user.role === "string" && user.role.trim().toLowerCase() === "banned";
    if (user.isActive !== true || isBanned) {
      return {
        ok: false,
        code: "FORBIDDEN",
        error: "Tài khoản của bạn đã bị khóa hoặc vô hiệu hóa.",
      };
    }

    return { ok: true, userId: user.id };
  } catch {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Không thể xác thực tài khoản. Vui lòng thử lại sau.",
    };
  }
}

export async function requireSessionUserId(): Promise<string> {
  const res = await requireActiveUserAction();
  if (!res.ok) {
    throw new Error(res.code);
  }
  return res.userId;
}

export function checkProvidedUserIdMatch(
  authUserId: string,
  providedUserId?: string | null
): { ok: true } | { ok: false; code: "FORBIDDEN"; error: string } {
  if (
    typeof providedUserId === "string" &&
    providedUserId.trim().length > 0 &&
    providedUserId.trim() !== authUserId
  ) {
    return {
      ok: false,
      code: "FORBIDDEN",
      error: "Không có quyền thao tác thay người dùng khác!",
    };
  }
  return { ok: true };
}

function getOnboardingSigningSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret && secret.trim().length > 0) return secret;
  if (process.env.NODE_ENV !== "production") {
    return "hub-el-dev-onboarding-secret";
  }
  throw new Error("AUTH_SECRET or NEXTAUTH_SECRET must be set in production");
}

const REGISTER_INTERESTS_SCOPE = "register_interests";
const REGISTER_INTERESTS_TTL_MS = 10 * 60 * 1000;

export function signRegisterInterestsToken(email: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  const payload = {
    email: normalizedEmail,
    scope: REGISTER_INTERESTS_SCOPE,
    exp: Date.now() + REGISTER_INTERESTS_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", getOnboardingSigningSecret())
    .update(encodedPayload)
    .digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function verifyRegisterInterestsToken(token: string, expectedEmail: string): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return false;

  try {
    const expectedSig = crypto
      .createHmac("sha256", getOnboardingSigningSecret())
      .update(encodedPayload)
      .digest("base64url");
    const sigBuf = Buffer.from(signature, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return false;
    }

    const decoded = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as {
      email?: unknown;
      scope?: unknown;
      exp?: unknown;
    };

    if (decoded.scope !== REGISTER_INTERESTS_SCOPE) return false;
    if (typeof decoded.exp !== "number" || decoded.exp <= Date.now()) return false;
    if (typeof decoded.email !== "string") return false;
    return decoded.email === expectedEmail.trim().toLowerCase();
  } catch {
    return false;
  }
}
