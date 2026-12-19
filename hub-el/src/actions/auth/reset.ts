"use server";

import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { revokeAllUserJwtTokens } from "@/lib/jwt-revocation";
import {
  AUTH_MIN_PASSWORD_LENGTH,
  clearOtpFailedAttempts,
  consumeVerifiedOtpInTx,
  issueOtpService,
  normalizeEmail,
  verifyOtpService,
} from "@/services/otp.service";

const GENERIC_RESET_SENT_MSG =
  "Nếu email tồn tại trong hệ thống, mã xác nhận OTP đã được gửi đến email của bạn.";

// 1. Tạo và Gửi mã OTP xác nhận về Email
export async function sendResetPasswordCodeAction(email: string) {
  try {
    const cleanEmail = normalizeEmail(email || "");
    if (!cleanEmail) {
      return { success: false, error: "Vui lòng nhập địa chỉ Email." };
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      select: { id: true, email: true, name: true },
    });

    if (!user) {
      return { success: true, message: GENERIC_RESET_SENT_MSG };
    }

    const otpRes = await issueOtpService({
      email: cleanEmail,
      purpose: "reset_password",
      ttlMs: 15 * 60 * 1000,
      recipientEmail: user.email,
      subject: "Mã khôi phục mật khẩu - Hub-EL",
      htmlBuilder: (otpCode) => `
        <div style="font-family: Arial, sans-serif; padding: 20px; max-width: 500px; margin: 0 auto; border: 1px solid #eee; border-radius: 10px;">
            <h2 style="color: #2563eb; margin-top: 0;">Khôi phục mật khẩu - Hub-EL</h2>
            <p>Xin chào <b>${user.name || "bạn"}</b>,</p>
            <p>Chúng tôi nhận được yêu cầu khôi phục mật khẩu cho tài khoản của bạn. Vui lòng sử dụng mã xác nhận dưới đây:</p>
            <div style="text-align: center; margin: 30px 0;">
                <span style="font-size: 24px; font-weight: bold; background-color: #f3f4f6; padding: 10px 20px; border-radius: 8px; letter-spacing: 5px;">${otpCode}</span>
            </div>
            <p style="color: #6b7280; font-size: 13px;">Mã này sẽ hết hạn sau 15 phút. Nếu bạn không yêu cầu khôi phục mật khẩu, vui lòng bỏ qua email này.</p>
        </div>
      `,
    });

    if (!otpRes.success) {
      return { success: false, error: otpRes.error };
    }

    return { success: true, message: GENERIC_RESET_SENT_MSG };
  } catch {
    return { success: false, error: "Lỗi hệ thống khi gửi mã." };
  }
}

// 2. Kiểm tra OTP trước khi cho phép nhập mật khẩu mới (có giới hạn brute-force 5 lần)
export async function verifyResetCodeAction(email: string, code: string) {
  try {
    const cleanEmail = normalizeEmail(email || "");
    const verifyRes = await verifyOtpService({
      email: cleanEmail,
      code: code || "",
      purpose: "reset_password",
      consume: false,
    });

    if (!verifyRes.success) {
      return { success: false, error: verifyRes.error };
    }

    return { success: true };
  } catch {
    return { success: false, error: "Lỗi hệ thống khi kiểm tra mã xác nhận." };
  }
}

// 3. Xác nhận OTP và đặt lại mật khẩu mới (kiểm tra độ dài, chống brute-force & tái sử dụng OTP)
export async function resetPasswordAction(email: string, code: string, newPassword: string) {
  try {
    const cleanEmail = normalizeEmail(email || "");
    if (!cleanEmail || !code?.trim() || !newPassword) {
      return { success: false, error: "Vui lòng nhập đầy đủ Email, Mã OTP và Mật khẩu mới." };
    }
    if (newPassword.length < AUTH_MIN_PASSWORD_LENGTH) {
      return {
        success: false,
        error: `Mật khẩu mới phải có ít nhất ${AUTH_MIN_PASSWORD_LENGTH} ký tự.`,
      };
    }

    const verifyRes = await verifyOtpService({
      email: cleanEmail,
      code,
      purpose: "reset_password",
      consume: false,
    });

    if (!verifyRes.success) {
      return { success: false, error: verifyRes.error };
    }

    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
      select: { id: true },
    });
    if (!user) {
      return { success: false, error: "Tài khoản không tồn tại." };
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await prisma.$transaction(async (tx) => {
      const consumed = await consumeVerifiedOtpInTx(tx, verifyRes.record);
      if (!consumed) {
        throw new Error("OTP_ALREADY_CONSUMED");
      }

      await tx.user.update({
        where: { id: user.id },
        data: { password: hashedPassword },
      });
    });

    clearOtpFailedAttempts(cleanEmail, "reset_password");
    await revokeAllUserJwtTokens(user.id);
    return { success: true, message: "Đổi mật khẩu thành công!" };
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "OTP_ALREADY_CONSUMED") {
      return { success: false, error: "Mã xác nhận đã được sử dụng hoặc hết hạn." };
    }
    return { success: false, error: "Đổi mật khẩu thất bại." };
  }
}