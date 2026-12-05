import { NextResponse } from "next/server";
import { authenticateActiveApiRequest as extractUserId } from "@/lib/api-auth";
import { generateWikiStudyService } from "@/services/wiki-study.service";

// POST /api/v1/wiki/study/generate
export async function POST(req: Request) {
  try {
    const { userId, errorResponse } = await extractUserId(req);
    if (errorResponse) return errorResponse;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_JSON_BODY",
            message: "Request body không phải định dạng JSON hợp lệ!",
          },
        },
        { status: 400 }
      );
    }

    const { cardId, language, level, numQs, timeLimit, wordMin, wordMax, quizTypes } = body || {};

    if (!cardId) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_CARD_ID",
            message: "Thiếu trường cardId trong request body!",
          },
        },
        { status: 400 }
      );
    }

    // Sinh bài học bằng Gemini AI (giấu đáp án chuẩn để chống gian lận)
    const result = await generateWikiStudyService(
      userId!,
      {
        cardId: Number(cardId),
        language,
        level,
        numQs: numQs ? Number(numQs) : undefined,
        timeLimit: timeLimit ? Number(timeLimit) : undefined,
        wordMin: wordMin ? Number(wordMin) : undefined,
        wordMax: wordMax ? Number(wordMax) : undefined,
        quizTypes,
      },
      { hideAnswers: true }
    );

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error,
        },
        { status: result.statusCode || 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error: any) {
    console.error("POST /api/v1/wiki/study/generate error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi tạo bài học AI!",
        },
      },
      { status: 500 }
    );
  }
}

