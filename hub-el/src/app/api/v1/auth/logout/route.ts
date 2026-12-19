import { NextResponse } from "next/server";
import { verifyTokenIgnoringExpiration } from "@/lib/jwt";
import { revokeJwtToken } from "@/lib/jwt-revocation";
import { RedisUnavailableError } from "@/lib/redis";

export async function POST(req: Request) {
  try {
    let refreshToken: string | null = null;
    try {
      const contentType = req.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const body = await req.json();
        if (body && typeof body.refreshToken === "string" && body.refreshToken.trim()) {
          refreshToken = body.refreshToken.trim();
        }
      }
    } catch {
      // Tolerate empty JSON body for backwards compatibility with legacy Mobile clients
    }

    const authHeader = req.headers.get("authorization") || "";
    const accessToken = authHeader.startsWith("Bearer ")
      ? authHeader.substring(7).trim()
      : null;

    if (accessToken) {
      const decodedAccess = verifyTokenIgnoringExpiration(accessToken);
      if (decodedAccess) {
        await revokeJwtToken(accessToken, decodedAccess);
      }
    }

    if (refreshToken) {
      const decodedRefresh = verifyTokenIgnoringExpiration(refreshToken);
      if (decodedRefresh) {
        await revokeJwtToken(refreshToken, decodedRefresh);
      }
    }

    return NextResponse.json({
      success: true,
      message: "Đăng xuất và thu hồi phiên thành công.",
    });
  } catch (error: unknown) {
    if (error instanceof RedisUnavailableError) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "AUTH_SERVICE_UNAVAILABLE",
            message: "Dịch vụ thu hồi phiên tạm thời không khả dụng. Vui lòng thử lại sau.",
          },
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi khi đăng xuất.",
        },
      },
      { status: 500 }
    );
  }
}
