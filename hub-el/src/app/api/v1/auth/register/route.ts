import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { signAccessToken, signRefreshToken } from "@/lib/jwt";
import { enforceApiRateLimit } from "@/lib/rate-limit";
import {
  issueOtpService,
  normalizeEmail,
  registerVerifiedAccountService,
} from "@/services/otp.service";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password, name, code, action } = body;

    if (!email || typeof email !== "string" || !email.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Vui lòng cung cấp địa chỉ Email!",
          },
        },
        { status: 400 }
      );
    }

    const normalizedEmail = normalizeEmail(email);
    const isOtpStep = action === "send_otp" || (!code && !password);
    const rateLimited = await enforceApiRateLimit(
      req,
      isOtpStep ? "OTP_ISSUE" : "AUTH_REGISTER",
      normalizedEmail
    );
    if (rateLimited) return rateLimited;

    // 1. Kiểm tra Email đã tồn tại chưa
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingUser) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "EMAIL_EXISTS",
            message: "Email này đã được sử dụng trong hệ thống!",
          },
        },
        { status: 400 }
      );
    }

    // 2. Yêu cầu gửi OTP đăng ký
    if (action === "send_otp" || (!code && !password)) {
      const otpRes = await issueOtpService({
        email: normalizedEmail,
        purpose: "register",
        ttlMs: 5 * 60 * 1000,
        subject: "Mã xác thực đăng ký Hub-EL",
        htmlBuilder: (otp) =>
          `<h2>Mã xác thực của bạn là: <b style="color: blue;">${otp}</b></h2><p>Mã này sẽ hết hạn sau 5 phút.</p>`,
      });

      if (!otpRes.success) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: otpRes.code,
              message: otpRes.error,
            },
          },
          { status: otpRes.statusCode }
        );
      }

      return NextResponse.json({
        success: true,
        message: "Mã OTP đã được gửi đến email của bạn.",
      });
    }

    // 3. Bắt buộc xác thực OTP và tạo tài khoản thống nhất qua registerVerifiedAccountService
    const regRes = await registerVerifiedAccountService({
      email: normalizedEmail,
      password: typeof password === "string" ? password : "",
      name: typeof name === "string" ? name : undefined,
      code: typeof code === "string" ? code : "",
    });

    if (!regRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: regRes.code,
            message: regRes.error,
          },
        },
        { status: regRes.statusCode }
      );
    }

    const newUser = regRes.user;

    const payload = {
      id: newUser.id,
      email: newUser.email,
      role: newUser.role,
      name: newUser.name,
    };

    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);

    const { password: _, ...safeUser } = newUser;

    return NextResponse.json({
      success: true,
      data: {
        user: safeUser,
        accessToken,
        refreshToken,
      },
    });
  } catch (error: any) {
    console.error("API /api/v1/auth/register Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Đã có lỗi máy chủ khi đăng ký tài khoản.",
        },
      },
      { status: 500 }
    );
  }
}

