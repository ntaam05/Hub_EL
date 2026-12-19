import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import {
  searchAdvancedService,
  validateSearchQueryService,
} from "@/services/video-actions.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const userId = auth.userId;
    const { searchParams } = new URL(req.url);
    const query = searchParams.get("q") || "";
    const pageToken = searchParams.get("pageToken") || undefined;

    if (!query.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "EMPTY_QUERY",
            message: "Từ khóa tìm kiếm không được để trống!",
          },
        },
        { status: 400 }
      );
    }

    // 1. Kiểm tra từ khóa hợp lệ
    const checkRes = await validateSearchQueryService(query, userId);
    if (!checkRes.isValid) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_SEARCH_QUERY",
            message: checkRes.reason || "Từ khóa tìm kiếm không hợp lệ hoặc không thuộc nội dung giáo dục!",
          },
        },
        { status: 400 }
      );
    }

    // 2. Tìm kiếm nâng cao YouTube
    const searchRes = await searchAdvancedService(
      { keyword: query, minViews: 0, minLikes: 0, duration: "all" },
      pageToken
    );

    if (!searchRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "SEARCH_FAILED",
            message: searchRes.error || "Tìm kiếm video YouTube thất bại.",
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: searchRes.data,
    });
  } catch (error: any) {
    console.error("API /api/v1/videos/search Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi tìm kiếm video.",
        },
      },
      { status: 500 }
    );
  }
}

