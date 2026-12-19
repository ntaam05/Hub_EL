// src/app/api/v1/settings/security/delete-account/route.ts
import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { deleteAccountService } from "@/services/settings.service";

export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    let body: { password?: unknown; otpCode?: unknown } = {};
    try {
      const parsed = await req.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        body = parsed as { password?: unknown; otpCode?: unknown };
      }
    } catch {
      body = {};
    }

    const res = await deleteAccountService(auth.userId, {
      password: typeof body.password === "string" ? body.password : undefined,
      otpCode: typeof body.otpCode === "string" ? body.otpCode : undefined,
      requireReauth: true,
    });

    if (!res.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: res.code || "DELETE_ACCOUNT_FAILED",
            message: res.error || "Không thể xóa tài khoản.",
          },
        },
        { status: res.statusCode || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: res.message,
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi xóa tài khoản.",
        },
      },
      { status: 500 }
    );
  }
}
