import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getQuizSessionDetailService } from "@/services/quiz.service";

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

// GET /api/v1/videos/quiz/session?sessionId=...
export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const url = new URL(req.url);
    const sessionId = url.searchParams.get("sessionId");

    if (!sessionId || !sessionId.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_SESSION_ID",
            message: "Thiếu tham số sessionId!",
          },
        },
        { status: 400 }
      );
    }

    const result = await getQuizSessionDetailService({
      userId: auth.userId,
      sessionId,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code || "GET_SESSION_FAILED",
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
    console.error("GET /api/v1/videos/quiz/session Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error instanceof Error ? error.message : "Lỗi máy chủ khi lấy phiên làm bài.",
        },
      },
      { status: 500 }
    );
  }
}
