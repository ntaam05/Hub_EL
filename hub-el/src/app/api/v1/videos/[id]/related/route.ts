import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getRelatedVideosService } from "@/services/video-actions.service";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const { id: videoId } = await params;
    const relatedRes = await getRelatedVideosService(videoId);

    const relatedVideos = relatedRes.success && Array.isArray(relatedRes.data)
      ? relatedRes.data.filter((v: any) => v.videoId !== videoId)
      : [];

    return NextResponse.json({
      success: true,
      data: relatedVideos,
    });
  } catch (error: any) {
    console.error("API /api/v1/videos/[id]/related Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi lấy video liên quan.",
        },
      },
      { status: 500 }
    );
  }
}

