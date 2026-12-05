import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { reportVideoService } from "@/services/video-actions.service";

// POST /api/v1/videos/report
export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const videoId = typeof body?.videoId === "string" ? body.videoId.trim() : "";
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    const title =
      typeof body?.title === "string" && body.title.trim()
        ? body.title.trim()
        : "Video bài giảng";
    const channelName =
      typeof body?.channelName === "string" && body.channelName.trim()
        ? body.channelName.trim()
        : "Kênh ẩn danh";

    if (!videoId || !reason) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_REPORT_PAYLOAD",
            message: "Thiếu mã video (videoId) hoặc lý do báo cáo hợp lệ.",
          },
        },
        { status: 400 }
      );
    }

    const res = await reportVideoService({
      videoId,
      title,
      channelName,
      reason,
      userId: auth.userId,
    });

    if (!res.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "REPORT_VIDEO_FAILED",
            message: res.error || "Không thể gửi báo cáo video.",
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Báo cáo đã được gửi đến Ban quản trị xem xét.",
    });
  } catch (error: unknown) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "INTERNAL_ERROR",
          message: error instanceof Error ? error.message : "Lỗi máy chủ khi báo cáo video.",
        },
      },
      { status: 500 }
    );
  }
}
