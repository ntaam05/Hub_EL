import { NextResponse } from "next/server";
import { authenticateApiRequest } from "@/lib/api-auth";
import { reportVideoAction } from "@/actions/video/report";

export async function POST(req: Request) {
  try {
    const auth = authenticateApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { videoId, title, channelName, channelTitle, reason } = body ?? {};

    if (!videoId || typeof videoId !== "string") {
      return NextResponse.json(
        { success: false, error: "Thiếu videoId." },
        { status: 400 }
      );
    }

    if (!reason || typeof reason !== "string" || !reason.trim()) {
      return NextResponse.json(
        { success: false, error: "Vui lòng chọn lý do hoặc nhập mô tả lỗi." },
        { status: 400 }
      );
    }

    const res = await reportVideoAction({
      videoId,
      title: typeof title === "string" && title.trim() ? title : "Video không tên",
      channelName:
        (typeof channelName === "string" && channelName.trim() ? channelName : null) ||
        (typeof channelTitle === "string" && channelTitle.trim() ? channelTitle : null) ||
        "Kênh ẩn danh",
      reason: reason.trim(),
      userId: auth.userId,
    });

    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Không thể gửi báo cáo video." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        "Báo cáo đã được gửi đến Ban Quản Trị xem xét. Nếu video bị xác nhận lỗi và cấm, bạn sẽ nhận được 5 xu!",
    });
  } catch (error: any) {
    console.error("API /api/v1/videos/report POST error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi máy chủ." },
      { status: 500 }
    );
  }
}
