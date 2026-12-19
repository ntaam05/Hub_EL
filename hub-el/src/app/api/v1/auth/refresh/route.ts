import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyRefreshToken, signAccessToken, signRefreshToken } from "@/lib/jwt";
import { checkJwtRevocation, revokeJwtToken } from "@/lib/jwt-revocation";
import { enforceApiRateLimit } from "@/lib/rate-limit";
import { RedisUnavailableError } from "@/lib/redis";

export async function POST(req: Request) {
  try {
    const rateLimited = await enforceApiRateLimit(req, "AUTH_REFRESH");
    if (rateLimited) return rateLimited;

    const body = await req.json();
    const { refreshToken } = body;

    if (!refreshToken || typeof refreshToken !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Vui lòng cung cấp Refresh Token!",
          },
        },
        { status: 400 }
      );
    }

    let decoded: ReturnType<typeof verifyRefreshToken>;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_REFRESH_TOKEN",
            message: "Refresh Token không hợp lệ hoặc đã hết hạn!",
          },
        },
        { status: 401 }
      );
    }

    const revocation = await checkJwtRevocation(refreshToken, decoded);
    if (revocation.unavailable) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "AUTH_SERVICE_UNAVAILABLE",
            message: revocation.message || "Dịch vụ xác thực tạm thời không khả dụng.",
          },
        },
        { status: 503 }
      );
    }
    if (revocation.revoked) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: revocation.code || "TOKEN_REVOKED",
            message: revocation.message || "Refresh Token đã bị thu hồi!",
          },
        },
        { status: 401 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: decoded.id },
    });

    if (!user) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "USER_NOT_FOUND",
            message: "Tài khoản không tồn tại trong hệ thống!",
          },
        },
        { status: 404 }
      );
    }

    if (user.role === "BANNED" || user.role === "banned" || user.isActive === false) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "USER_BANNED",
            message: "Tài khoản của bạn đã bị khóa bởi quản trị viên!",
          },
        },
        { status: 403 }
      );
    }

    // One-time rotation: revoke the consumed refresh token before issuing a new pair
    await revokeJwtToken(refreshToken, decoded);

    const payload = {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name || user.fullName,
    };

    const newAccessToken = signAccessToken(payload);
    const newRefreshToken = signRefreshToken(payload);

    return NextResponse.json({
      success: true,
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (error: unknown) {
    if (error instanceof RedisUnavailableError) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "AUTH_SERVICE_UNAVAILABLE",
            message: "Dịch vụ xác thực tạm thời không khả dụng.",
          },
        },
        { status: 503 }
      );
    }

    console.error("API /api/v1/auth/refresh Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi máy chủ khi làm mới token.",
        },
      },
      { status: 500 }
    );
  }
}
