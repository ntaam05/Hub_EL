import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { answerQuizQuestionService } from "@/services/quiz.service";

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

// POST /api/v1/videos/quiz/answer
export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { sessionId, questionId, selectedOption } = body ?? {};

    if (!sessionId || typeof sessionId !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_SESSION_ID",
            message: "Thiếu trường sessionId hợp lệ!",
          },
        },
        { status: 400 }
      );
    }

    if (!questionId || typeof questionId !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_QUESTION_ID",
            message: "Thiếu trường questionId hợp lệ!",
          },
        },
        { status: 400 }
      );
    }

    const result = await answerQuizQuestionService({
      userId: auth.userId,
      sessionId,
      questionId,
      selectedOption,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code || "ANSWER_VERIFICATION_FAILED",
            message: result.error,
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
    console.error("POST /api/v1/videos/quiz/answer Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi máy chủ khi xác minh câu trả lời.",
        },
      },
      { status: 500 }
    );
  }
}
