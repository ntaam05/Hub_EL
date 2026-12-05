import { NextResponse } from "next/server";
import { DecodedJwtPayload, verifyAccessToken } from "@/lib/jwt";
import { checkJwtRevocation } from "@/lib/jwt-revocation";
import { prisma } from "@/lib/prisma";

export type AuthApiResult =
  | { userId: string; decoded?: DecodedJwtPayload; errorResponse: null }
  | { userId: null; errorResponse: NextResponse };

export function authenticateApiRequest(req: Request): AuthApiResult {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return {
      userId: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Thiếu Bearer Token trong Authorization Header!",
          },
        },
        { status: 401 }
      ),
    };
  }

  const token = authHeader.substring(7).trim();
  try {
    const decoded = verifyAccessToken(token);
    if (!decoded || !decoded.id) {
      return {
        userId: null,
        errorResponse: NextResponse.json(
          {
            success: false,
            error: {
              code: "INVALID_TOKEN",
              message: "Token không chứa định danh người dùng hợp lệ!",
            },
          },
          { status: 401 }
        ),
      };
    }
    return { userId: decoded.id, decoded, errorResponse: null };
  } catch (err: unknown) {
    const isExpired = err instanceof Error && err.message === "TOKEN_EXPIRED";
    return {
      userId: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: {
            code: isExpired ? "TOKEN_EXPIRED" : "INVALID_TOKEN",
            message: isExpired
              ? "Phiên đăng nhập đã hết hạn!"
              : "Token xác thực không hợp lệ!",
          },
        },
        { status: 401 }
      ),
    };
  }
}

/**
 * Verifies Mobile JWT Bearer token, enforces distributed Redis revocation check,
 * AND confirms that the user exists and is active in DB.
 */
export async function authenticateActiveApiRequest(req: Request): Promise<AuthApiResult> {
  const auth = authenticateApiRequest(req);
  if (auth.errorResponse) return auth;

  const authHeader = req.headers.get("authorization") || "";
  const rawToken = authHeader.substring(7).trim();
  const revocation = await checkJwtRevocation(
    rawToken,
    auth.decoded ?? { id: auth.userId }
  );

  if (revocation.unavailable) {
    return {
      userId: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: {
            code: "AUTH_SERVICE_UNAVAILABLE",
            message:
              revocation.message ||
              "Dịch vụ xác thực tạm thời không khả dụng. Vui lòng thử lại sau.",
          },
        },
        { status: 503 }
      ),
    };
  }

  if (revocation.revoked) {
    return {
      userId: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: {
            code: revocation.code || "TOKEN_REVOKED",
            message:
              revocation.message ||
              "Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại!",
          },
        },
        { status: 401 }
      ),
    };
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { id: true, isActive: true, role: true },
    });

    if (!user) {
      return {
        userId: null,
        errorResponse: NextResponse.json(
          {
            success: false,
            error: {
              code: "UNAUTHORIZED",
              message: "Tài khoản không tồn tại hoặc phiên đăng nhập đã hết hạn!",
            },
          },
          { status: 401 }
        ),
      };
    }

    const isBanned = typeof user.role === "string" && user.role.trim().toLowerCase() === "banned";
    if (user.isActive !== true || isBanned) {
      return {
        userId: null,
        errorResponse: NextResponse.json(
          {
            success: false,
            error: {
              code: "USER_BANNED",
              message: "Tài khoản của bạn đã bị khóa hoặc vô hiệu hóa!",
            },
          },
          { status: 403 }
        ),
      };
    }

    return { userId: user.id, decoded: auth.decoded, errorResponse: null };
  } catch {
    return {
      userId: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: {
            code: "FORBIDDEN",
            message: "Không thể xác thực tài khoản. Vui lòng thử lại sau.",
          },
        },
        { status: 403 }
      ),
    };
  }
}
