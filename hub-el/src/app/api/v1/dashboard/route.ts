import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getDashboardDataService } from "@/services/learning.service";
import {
  getFavoriteVideosService,
  getRecommendedDashboardVideosService,
} from "@/services/video-actions.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const userId = auth.userId;

    // Lấy song song dữ liệu Dashboard, Video Đề Xuất và Video Yêu Thích
    const [dashboardRes, recommendedRes, favoriteRes] = await Promise.all([
      getDashboardDataService(userId),
      getRecommendedDashboardVideosService(userId),
      getFavoriteVideosService(userId),
    ]);

    if (!dashboardRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "DASHBOARD_DATA_ERROR",
            message: dashboardRes.error || "Không thể tải dữ liệu Dashboard.",
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        ...dashboardRes.data,
        recommendedVideos: recommendedRes.success ? recommendedRes.data : [],
        favoriteVideos: favoriteRes.success ? favoriteRes.data : [],
      },
    });
  } catch (error: any) {
    console.error("API /api/v1/dashboard Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi lấy dữ liệu Dashboard.",
        },
      },
      { status: 500 }
    );
  }
}

