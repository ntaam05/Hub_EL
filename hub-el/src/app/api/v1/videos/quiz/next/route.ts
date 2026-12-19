import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { generateNextAdaptiveQuestionService } from "@/services/quiz.service";

function statusForErrorCode(code?: string): number {
  switch (code) {
    case "UNAUTHORIZED":
      return 401;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONCURRENT_CONFLICT":
      return 409;
    default:
      return 400;
  }
}

// POST /api/v1/videos/quiz/next
export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { sessionId } = body ?? {};

    if (!sessionId || typeof sessionId !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_SESSION_ID",
            message: "Thiếu trường sessionId hợp lệ trong request body!",
          },
        },
        { status: 400 }
      );
    }

    const result = await generateNextAdaptiveQuestionService({
      userId: auth.userId,
      sessionId,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code || "NEXT_QUESTION_FAILED",
            message: result.error || "Không thể tạo câu hỏi tiếp theo.",
          },
        },
        { status: statusForErrorCode(result.code) }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error: unknown) {
    console.error("POST /api/v1/videos/quiz/next Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi máy chủ khi tạo câu hỏi tiếp theo.",
        },
      },
      { status: 500 }
    );
  }
}
