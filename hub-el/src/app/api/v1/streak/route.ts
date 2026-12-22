import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import {
  restoreStreakService,
  syncStreakAndWeeklyFreezes,
} from "@/services/streak.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const data = await syncStreakAndWeeklyFreezes(auth.userId);
    if (!data) {
      return NextResponse.json(
        { success: false, error: { code: "NOT_FOUND", message: "Không tìm thấy người dùng." } },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    console.error("GET /api/v1/streak error:", error);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: error?.message || "Lỗi máy chủ." } },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const res = await restoreStreakService(auth.userId);
    if (!res.success) {
      return NextResponse.json(
        { success: false, error: { code: "STREAK_RESTORE_FAILED", message: res.error } },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true, data: res.data });
  } catch (error: any) {
    console.error("POST /api/v1/streak error:", error);
    return NextResponse.json(
      { success: false, error: { code: "SERVER_ERROR", message: error?.message || "Lỗi máy chủ." } },
      { status: 500 }
    );
  }
}
