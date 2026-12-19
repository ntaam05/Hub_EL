import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { checkEducationalVideoService } from "@/services/video-actions.service";

export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const userId = auth.userId;
    const body = await req.json();
    let { url, videoId, title, channelTitle } = body;

    // Trích xuất videoId từ URL nếu có
    if (url && !videoId) {
      const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
      const match = url.match(regExp);
      videoId = match && match[2].length === 11 ? match[2] : null;
    }

    if (!videoId) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_YOUTUBE_URL",
            message: "Link YouTube không hợp lệ hoặc không tìm thấy Video ID!",
          },
        },
        { status: 400 }
      );
    }

    let thumbnailUrl = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;

    // Nếu chưa có title hoặc channelTitle, lấy qua OEmbed của YouTube
    if (!title || !channelTitle) {
      try {
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
          { cache: "no-store" }
        );
        if (oembedRes.ok) {
          const oembedData = await oembedRes.json();
          title = title || oembedData.title || "Video không xác định";
          channelTitle = channelTitle || oembedData.author_name || "Kênh ẩn danh";
          if (oembedData.thumbnail_url) {
            thumbnailUrl = oembedData.thumbnail_url;
          }
        }
      } catch (e) {
        console.warn("Lỗi fetch OEmbed YouTube:", e);
      }
    }

    title = title || "Video Bài Giảng";
    channelTitle = channelTitle || "Kênh Ẩn Danh";

    // Kiểm tra tính giáo dục và kiểm duyệt
    const checkRes = await checkEducationalVideoService(title, channelTitle, videoId, userId);
    if (checkRes.success && checkRes.isEducational === false) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "NON_EDUCATIONAL_VIDEO",
            message: checkRes.reason || "Video không phù hợp với tiêu chuẩn giáo dục của Hub-EL.",
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        videoId,
        title,
        channelTitle,
        thumbnailUrl,
      },
    });
  } catch (error: any) {
    console.error("API /api/v1/videos/check Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi kiểm tra video.",
        },
      },
      { status: 500 }
    );
  }
}

