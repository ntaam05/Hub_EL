import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getUserFullStatsService } from "@/services/stats.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const res = await getUserFullStatsService(auth.userId);
    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.message || "Không thể tải dữ liệu thống kê." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: res.data,
    });
  } catch (error: any) {
    console.error("API /api/v1/stats error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi máy chủ." },
      { status: 500 }
    );
  }
}

