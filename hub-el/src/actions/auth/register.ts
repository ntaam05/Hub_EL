"use server";

import { prisma } from "@/lib/prisma";
import {
  requireActiveUserAction,
  signRegisterInterestsToken,
  verifyRegisterInterestsToken,
} from "@/lib/auth-guard";
import {
  issueOtpService,
  normalizeEmail,
  registerVerifiedAccountService,
} from "@/services/otp.service";

// 1. Hàm Gửi OTP
export async function sendRegisterOtpAction(email: string) {
  try {
    const cleanEmail = normalizeEmail(email || "");
    if (!cleanEmail) {
      return { success: false, error: "Vui lòng nhập Email hợp lệ!" };
    }

    const exist = await prisma.user.findUnique({
      where: { email: cleanEmail },
      select: { id: true },
    });
    if (exist) return { success: false, error: "Email này đã được sử dụng!" };

    const otpRes = await issueOtpService({
      email: cleanEmail,
      purpose: "register",
      ttlMs: 5 * 60 * 1000,
      subject: "Mã xác thực đăng ký Hub-EL",
      htmlBuilder: (otp) =>
        `<h2>Mã xác thực của bạn là: <b style="color: blue;">${otp}</b></h2><p>Mã này sẽ hết hạn sau 5 phút.</p>`,
    });

    if (!otpRes.success) {
      return { success: false, error: otpRes.error };
    }

    return { success: true };
  } catch {
    return { success: false, error: "Lỗi hệ thống khi gửi mã!" };
  }
}

// 2. Hàm Xác minh OTP & Tạo tài khoản
export async function verifyOtpAndRegisterAction(data: {
  email: string;
  code: string;
  name: string;
  password: string;
}) {
  try {
    const cleanEmail = normalizeEmail(data.email || "");
    const res = await registerVerifiedAccountService({
      email: cleanEmail,
      code: data.code,
      name: data.name,
      password: data.password,
    });

    if (!res.success) {
      return { success: false, error: res.error };
    }

    const interestsToken = signRegisterInterestsToken(cleanEmail);
    return { success: true, interestsToken };
  } catch (error: unknown) {
    console.error("🔥 LỖI TẠO TÀI KHOẢN:", error);
    const message = error instanceof Error ? error.message : "Lỗi hệ thống khi tạo tài khoản!";
    return { success: false, error: message };
  }
}

// 3. Hàm Lưu Sở thích sau khi tạo tài khoản thành công (bảo vệ bằng onboarding token hoặc session hợp lệ)
export async function updateUserInterestsAction(
  email: string,
  interests: string[],
  onboardingToken?: string
) {
  try {
    const cleanEmail = normalizeEmail(email || "");
    if (!cleanEmail) {
      return { success: false, code: "UNAUTHORIZED", error: "Thiếu thông tin xác thực tài khoản." };
    }

    const hasValidOnboardingToken = Boolean(
      onboardingToken && verifyRegisterInterestsToken(onboardingToken, cleanEmail)
    );

    if (hasValidOnboardingToken) {
      await prisma.user.update({
        where: { email: cleanEmail },
        data: { interests: JSON.stringify(interests) },
      });
      return { success: true };
    }

    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return {
        success: false,
        code: guard.code,
        error: "Phiên thiết lập sở thích không hợp lệ hoặc đã hết hạn!",
      };
    }

    const authUser = await prisma.user.findUnique({
      where: { id: guard.userId },
      select: { email: true },
    });
    if (!authUser?.email || authUser.email.trim().toLowerCase() !== cleanEmail.toLowerCase()) {
      return {
        success: false,
        code: "FORBIDDEN",
        error: "Không có quyền cập nhật sở thích cho tài khoản khác!",
      };
    }

    await prisma.user.update({
      where: { id: guard.userId },
      data: { interests: JSON.stringify(interests) },
    });
    return { success: true };
  } catch (error) {
    console.error("🔥 LỖI LƯU SỞ THÍCH:", error);
    return { success: false, error: "Không thể lưu sở thích!" };
  }
}
