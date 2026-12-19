import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getUserQuizHistoryService } from "@/services/quiz.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const res = await getUserQuizHistoryService(auth.userId);
    if (!res.success) {
      return NextResponse.json(
        { success: false, error: res.error || "Không thể tải lịch sử làm bài." },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: res.data || [],
    });
  } catch (error: unknown) {
    console.error("API /api/v1/learning/quizzes/history error:", error);
    const message = error instanceof Error ? error.message : "Lỗi máy chủ.";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

