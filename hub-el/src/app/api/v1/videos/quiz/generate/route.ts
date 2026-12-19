import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { startVideoQuizSessionService } from "@/services/quiz.service";

// POST /api/v1/videos/quiz/generate
export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { videoId, count = 5, mode } = body ?? {};

    if (!videoId || typeof videoId !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_VIDEO_ID",
            message: "Thiếu trường videoId hợp lệ trong request body!",
          },
        },
        { status: 400 }
      );
    }

    const parsedCount = Number(count);
    const questionCount = Number.isFinite(parsedCount)
      ? Math.max(1, Math.min(20, Math.trunc(parsedCount)))
      : 5;
    const isAdaptive = typeof mode === "string" && mode.trim().toLowerCase() === "adaptive";

    const result = await startVideoQuizSessionService({
      userId: auth.userId,
      videoId,
      count: questionCount,
      adaptive: isAdaptive,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code || "QUIZ_GENERATION_FAILED",
            message: result.error || "Không thể tạo bài tập AI từ video này.",
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error: unknown) {
    console.error("POST /api/v1/videos/quiz/generate Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi máy chủ khi tạo bài tập AI.",
        },
      },
      { status: 500 }
    );
  }
}
