import type { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/mail/mail";

export const AUTH_MIN_PASSWORD_LENGTH = 6;
export const SECURITY_MIN_PASSWORD_LENGTH = 8;
export const OTP_COOLDOWN_MS = 60 * 1000;
export const OTP_EXPIRY_MS = 10 * 60 * 1000;
export const OTP_MAX_FAILED_ATTEMPTS = 5;
export const OTP_LOCKOUT_MS = 15 * 60 * 1000;
export const STARTER_FREE_COINS = 100;
export const STARTER_AI_TOKENS = 20;

export type OtpPurpose = "register" | "reset_password" | "security" | "delete_account";

export interface OtpStorageRecord {
  id: number;
  email: string;
  code: string;
  expiresAt: Date;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function getOtpStorageConfig(
  email: string,
  purpose: OtpPurpose,
  existingEmail?: string
): {
  cleanEmail: string;
  primaryKey: string;
  lookupKeys: string[];
  lockKey: string;
} {
  const cleanEmail = normalizeEmail(email);

  if (purpose === "delete_account") {
    const key = `delete_account:${cleanEmail}`;
    return { cleanEmail, primaryKey: key, lookupKeys: [key], lockKey: key };
  }

  if (purpose === "register") {
    const key = `register:${cleanEmail}`;
    return { cleanEmail, primaryKey: key, lookupKeys: [key], lockKey: key };
  }

  if (purpose === "reset_password") {
    const key = `reset_password:${cleanEmail}`;
    return { cleanEmail, primaryKey: key, lookupKeys: [key], lockKey: key };
  }

  // "security": giữ tương thích key email thuần với dữ liệu cũ nếu có chữ hoa trong DB
  const lookupKeys = Array.from(
    new Set([cleanEmail, existingEmail?.trim()].filter((v): v is string => Boolean(v)))
  );
  return {
    cleanEmail,
    primaryKey: existingEmail?.trim() || cleanEmail,
    lookupKeys,
    lockKey: `security:${cleanEmail}`,
  };
}

/**
 * Retained for API compatibility with callers; persisted lockout/attempt state
 * lives on VerificationCode rows and is cleared atomically upon consumption/reset.
 */
export function clearOtpFailedAttempts(_email: string, _purpose: OtpPurpose) {
  void _email;
  void _purpose;
  // Persisted in database VerificationCode rows; no in-memory state to clear.
}

async function lockOtpRowsInTx(tx: Prisma.TransactionClient, lookupKeys: string[]) {
  const txWithRaw = tx as unknown as { $queryRaw?: (...args: unknown[]) => Promise<unknown> };
  if (typeof txWithRaw.$queryRaw !== "function") {
    return;
  }
  for (const key of lookupKeys) {
    await tx.$queryRaw`
      SELECT id FROM [dbo].[verification_codes] WITH (UPDLOCK, ROWLOCK)
      WHERE email = ${key}
    `;
  }
}

export async function issueOtpService(params: {
  email: string;
  purpose: OtpPurpose;
  ttlMs?: number;
  subject: string;
  htmlBuilder: (otp: string) => string;
  recipientEmail?: string;
  existingEmail?: string;
}) {
  if (!params.email || !params.email.trim()) {
    return {
      success: false as const,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: "Email không được để trống.",
    };
  }

  const { cleanEmail, primaryKey, lookupKeys } = getOtpStorageConfig(
    params.email,
    params.purpose,
    params.existingEmail
  );
  const emailFilter = lookupKeys.length === 1 ? lookupKeys[0] : { in: lookupKeys };
  const code = crypto.randomInt(100000, 1000000).toString();

  const txResult = await prisma.$transaction(async (tx) => {
    await lockOtpRowsInTx(tx, lookupKeys);

    const now = Date.now();
    const latestRecord = await tx.verificationCode.findFirst({
      where: { email: emailFilter },
      orderBy: { createdAt: "desc" },
    });

    if (latestRecord?.lockedUntil && latestRecord.lockedUntil.getTime() > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((latestRecord.lockedUntil.getTime() - now) / 1000)
      );
      return {
        success: false as const,
        code: "OTP_LOCKED",
        statusCode: 429,
        retryAfterSeconds,
        error: "Bạn đã nhập sai mã OTP quá số lần quy định. Vui lòng thử lại sau.",
      };
    }

    if (latestRecord && now - latestRecord.createdAt.getTime() < OTP_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_COOLDOWN_MS - (now - latestRecord.createdAt.getTime())) / 1000)
      );
      return {
        success: false as const,
        code: "OTP_COOLDOWN",
        statusCode: 429,
        retryAfterSeconds,
        error: "Vui lòng đợi 60 giây trước khi yêu cầu mã xác thực mới.",
      };
    }

    // Vô hiệu hóa OTP cũ trước khi cấp mã mới (reset attempts & lockedUntil)
    await tx.verificationCode.deleteMany({
      where: { email: emailFilter },
    });

    const expiresAt = new Date(now + (params.ttlMs ?? OTP_EXPIRY_MS));
    const created = await tx.verificationCode.create({
      data: {
        email: primaryKey,
        code,
        expiresAt,
        attempts: 0,
        lockedUntil: null,
      },
    });

    return {
      success: true as const,
      created,
      expiresAt,
    };
  });

  if (!txResult.success) {
    return txResult;
  }

  const toEmail = (params.recipientEmail || cleanEmail).trim();
  const emailSent = await sendEmail(toEmail, params.subject, params.htmlBuilder(code));

  if (!emailSent) {
    try {
      await prisma.verificationCode.delete({ where: { id: txResult.created.id } });
    } catch {}
    return {
      success: false as const,
      code: "EMAIL_SEND_FAILED",
      statusCode: 500,
      error: "Không thể gửi email xác thực, vui lòng kiểm tra lại cấu hình hoặc thử lại sau!",
    };
  }

  return {
    success: true as const,
    code,
    expiresAt: txResult.expiresAt,
  };
}

export async function verifyOtpService(params: {
  email: string;
  code: string;
  purpose: OtpPurpose;
  consume?: boolean;
  existingEmail?: string;
}): Promise<
  | { success: true; record: OtpStorageRecord }
  | {
      success: false;
      code: string;
      statusCode: number;
      error: string;
      retryAfterSeconds?: number;
      remainingAttempts?: number;
    }
> {
  if (!params.email?.trim() || !params.code?.trim()) {
    return {
      success: false,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: "Vui lòng nhập đầy đủ email và mã OTP.",
    };
  }

  const { lookupKeys } = getOtpStorageConfig(
    params.email,
    params.purpose,
    params.existingEmail
  );
  const emailFilter = lookupKeys.length === 1 ? lookupKeys[0] : { in: lookupKeys };

  return prisma.$transaction(async (tx) => {
    await lockOtpRowsInTx(tx, lookupKeys);

    const now = Date.now();
    const record = await tx.verificationCode.findFirst({
      where: { email: emailFilter },
      orderBy: { createdAt: "desc" },
    });

    if (!record) {
      return {
        success: false,
        code: "INVALID_OTP",
        statusCode: 400,
        error: "Mã xác thực OTP không đúng hoặc đã hết hạn.",
      };
    }

    if (record.lockedUntil && record.lockedUntil.getTime() > now) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((record.lockedUntil.getTime() - now) / 1000)
      );
      return {
        success: false,
        code: "OTP_LOCKED",
        statusCode: 429,
        retryAfterSeconds,
        error: "Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng thử lại sau 15 phút.",
      };
    }

    if (record.expiresAt.getTime() <= now) {
      return {
        success: false,
        code: "OTP_EXPIRED",
        statusCode: 400,
        error: "Mã xác thực OTP không đúng hoặc đã hết hạn.",
      };
    }

    const codeBuf = Buffer.from(params.code.trim());
    const validBuf = Buffer.from(record.code.trim());
    const isMatch =
      codeBuf.length === validBuf.length && crypto.timingSafeEqual(codeBuf, validBuf);

    if (!isMatch) {
      const nextAttempts = (record.attempts ?? 0) + 1;
      if (nextAttempts >= OTP_MAX_FAILED_ATTEMPTS) {
        const lockedUntil = new Date(now + OTP_LOCKOUT_MS);
        await tx.verificationCode.update({
          where: { id: record.id },
          data: {
            attempts: nextAttempts,
            lockedUntil,
          },
        });
        return {
          success: false,
          code: "OTP_LOCKED",
          statusCode: 429,
          retryAfterSeconds: Math.ceil(OTP_LOCKOUT_MS / 1000),
          remainingAttempts: 0,
          error: "Bạn đã nhập sai mã xác thực quá 5 lần. Vui lòng thử lại sau 15 phút.",
        };
      }

      await tx.verificationCode.update({
        where: { id: record.id },
        data: { attempts: nextAttempts },
      });

      const remainingAttempts = OTP_MAX_FAILED_ATTEMPTS - nextAttempts;
      return {
        success: false,
        code: "INVALID_OTP",
        statusCode: 400,
        remainingAttempts,
        error: `Mã xác thực không chính xác. Bạn còn ${remainingAttempts} lần thử.`,
      };
    }

    if (params.consume) {
      const consumed = await tx.verificationCode.deleteMany({
        where: {
          id: record.id,
          email: record.email,
          expiresAt: { gt: new Date(now) },
          OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date(now) } }],
        },
      });
      if (consumed.count !== 1) {
        return {
          success: false,
          code: "INVALID_OTP",
          statusCode: 400,
          error: "Mã xác thực OTP không đúng hoặc đã hết hạn.",
        };
      }
    }

    return {
      success: true,
      record: {
        id: record.id,
        email: record.email,
        code: record.code,
        expiresAt: record.expiresAt,
      },
    };
  });
}

export async function consumeVerifiedOtpInTx(
  tx: Prisma.TransactionClient,
  record: Pick<OtpStorageRecord, "id" | "email">
): Promise<boolean> {
  const now = new Date();
  const consumed = await tx.verificationCode.deleteMany({
    where: {
      id: record.id,
      email: record.email,
      expiresAt: { gt: now },
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
    },
  });
  return consumed.count === 1;
}

export async function registerVerifiedAccountService(params: {
  email: string;
  password: string;
  name?: string;
  code: string;
}) {
  const cleanEmail = normalizeEmail(params.email || "");
  if (!cleanEmail) {
    return {
      success: false as const,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: "Vui lòng cung cấp địa chỉ Email!",
    };
  }
  if (!params.password || params.password.length < AUTH_MIN_PASSWORD_LENGTH) {
    return {
      success: false as const,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      error: `Mật khẩu phải từ ${AUTH_MIN_PASSWORD_LENGTH} ký tự trở lên!`,
    };
  }
  if (!params.code || !params.code.trim()) {
    return {
      success: false as const,
      code: "OTP_REQUIRED",
      statusCode: 400,
      error: "Vui lòng nhập mã xác thực OTP được gửi qua Email!",
    };
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: cleanEmail },
    select: { id: true },
  });
  if (existingUser) {
    return {
      success: false as const,
      code: "EMAIL_EXISTS",
      statusCode: 400,
      error: "Email này đã được sử dụng trong hệ thống!",
    };
  }

  const otpRes = await verifyOtpService({
    email: cleanEmail,
    code: params.code,
    purpose: "register",
    consume: false,
  });
  if (!otpRes.success) {
    return otpRes;
  }

  const hashedPassword = await bcrypt.hash(params.password, 12);
  const safePrefix = cleanEmail.split("@")[0].replace(/[^a-zA-Z0-9]/g, "") || "user";
  const bulletproofUsername = `${safePrefix}_${Date.now()}`;
  const displayName = params.name?.trim() || safePrefix;

  try {
    const newUser = await prisma.$transaction(async (tx) => {
      const consumed = await consumeVerifiedOtpInTx(tx, otpRes.record);
      if (!consumed) {
        throw new Error("OTP_ALREADY_CONSUMED");
      }

      const createdUser = await tx.user.create({
        data: {
          email: cleanEmail,
          name: displayName,
          fullName: params.name?.trim() || null,
          password: hashedPassword,
          username: bulletproofUsername,
          freeCoins: STARTER_FREE_COINS,
          aiTokens: STARTER_AI_TOKENS,
        },
      });

      await tx.verificationCode.deleteMany({
        where: { email: otpRes.record.email },
      });

      return createdUser;
    });

    clearOtpFailedAttempts(cleanEmail, "register");

    return {
      success: true as const,
      user: newUser,
    };
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "OTP_ALREADY_CONSUMED") {
      return {
        success: false as const,
        code: "INVALID_OTP",
        statusCode: 400,
        error: "Mã xác thực OTP không đúng hoặc đã hết hạn!",
      };
    }
    throw error;
  }
}
