// src/actions/user/security.ts
"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  getSecurityInfoService,
  sendSecurityOtpService,
  verifySecurityOtpService,
  changePasswordService,
  resetPasswordWithOtpService,
  deleteAccountService,
} from "@/services/settings.service";

async function requireMatchingUserEmail(userId: string, providedEmail: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  const dbEmail = user?.email?.trim().toLowerCase();
  if (!dbEmail) {
    return { ok: false as const, error: "Tài khoản chưa liên kết email." };
  }
  if (providedEmail && providedEmail.trim().toLowerCase() !== dbEmail) {
    return { ok: false as const, error: "Không có quyền thao tác với email của người dùng khác!" };
  }
  return { ok: true as const, email: dbEmail };
}

export async function getSecurityInfoAction(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, data: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, data: undefined };
  }

  return await getSecurityInfoService(guard.userId);
}

export async function sendOtpAction(
  email: string,
  purpose: "security" | "delete_account" = "security"
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const emailCheck = await requireMatchingUserEmail(guard.userId, email);
  if (!emailCheck.ok) {
    return { success: false, code: "FORBIDDEN", error: emailCheck.error, message: emailCheck.error };
  }

  return await sendSecurityOtpService(emailCheck.email, purpose);
}

export async function verifyOtpAction(email: string, code: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const emailCheck = await requireMatchingUserEmail(guard.userId, email);
  if (!emailCheck.ok) {
    return { success: false, code: "FORBIDDEN", error: emailCheck.error, message: emailCheck.error };
  }

  return await verifySecurityOtpService(emailCheck.email, code);
}

export async function changePasswordAction(
  userId: string,
  oldPass: string,
  newPass: string
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  return await changePasswordService(guard.userId, oldPass, newPass);
}

export async function resetPasswordAction(
  email: string,
  code: string,
  newPass: string
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const emailCheck = await requireMatchingUserEmail(guard.userId, email);
  if (!emailCheck.ok) {
    return { success: false, code: "FORBIDDEN", error: emailCheck.error, message: emailCheck.error };
  }

  return await resetPasswordWithOtpService(emailCheck.email, code, newPass);
}

export async function changeEmailAction(
  userId: string,
  newEmail: string,
  code: string
) {
  void newEmail;
  void code;
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  const message = "Đổi email cần liên hệ ban quản trị để xác minh danh tính.";
  return { success: false, error: message, message };
}

export async function deleteAccountAction(
  userId: string,
  verification?: { password?: string; otpCode?: string }
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  return await deleteAccountService(guard.userId, {
    password: verification?.password,
    otpCode: verification?.otpCode,
    requireReauth: true,
  });
}
