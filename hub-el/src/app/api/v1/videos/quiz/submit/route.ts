import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { finalizeAndSubmitQuizSessionService } from "@/services/quiz.service";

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
    case "SERVER_ERROR":
      return 500;
    default:
      return 400;
  }
}

// POST /api/v1/videos/quiz/submit
export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const body = await req.json();
    const { sessionId, videoTitle, channelName, answers } = body ?? {};

    if (!sessionId || typeof sessionId !== "string") {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_SESSION_ID",
            message: "Thiếu trường sessionId trong request body!",
          },
        },
        { status: 400 }
      );
    }

    const result = await finalizeAndSubmitQuizSessionService({
      userId: auth.userId,
      sessionId,
      videoTitle: typeof videoTitle === "string" ? videoTitle : undefined,
      channelName: typeof channelName === "string" ? channelName : undefined,
      answers,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code || "SUBMIT_QUIZ_FAILED",
            message: result.error || "Lỗi khi nộp bài quiz.",
            ...(result.answeredCount !== undefined ? { answeredCount: result.answeredCount } : {}),
            ...(result.totalQuestions !== undefined ? { totalQuestions: result.totalQuestions } : {}),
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
    console.error("POST /api/v1/videos/quiz/submit Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi hệ thống khi xử lý nộp bài quiz.",
        },
      },
      { status: 500 }
    );
  }
}
