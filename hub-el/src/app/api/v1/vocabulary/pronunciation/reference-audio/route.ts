import { NextResponse } from "next/server";
import { authenticatePronunciationRequest } from "@/lib/pronunciation/request-auth";
import { enforceApiRateLimit } from "@/lib/rate-limit";
import { getReferencePronunciationAudioService } from "@/services/pronunciation.service";

export async function GET(req: Request) {
  try {
    const auth = await authenticatePronunciationRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const rateLimited = await enforceApiRateLimit(
      req,
      "PRONUNCIATION_REFERENCE",
      auth.userId
    );
    if (rateLimited) return rateLimited;

    const url = new URL(req.url);
    const cardIdRaw = url.searchParams.get("cardId");
    const word = url.searchParams.get("word") || "";
    const vocabIdRaw = url.searchParams.get("vocabId");
    const accent = url.searchParams.get("accent");

    const cardId = Number(cardIdRaw);
    if (!cardIdRaw || !Number.isInteger(cardId) || cardId <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_CARD_ID",
            message: "cardId phải là số nguyên dương hợp lệ.",
          },
        },
        { status: 400 }
      );
    }

    if (!word.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_WORD",
            message: "Thiếu từ vựng mục tiêu (word).",
          },
        },
        { status: 400 }
      );
    }

    const vocabId =
      vocabIdRaw && Number.isInteger(Number(vocabIdRaw))
        ? Number(vocabIdRaw)
        : null;

    const result = await getReferencePronunciationAudioService(auth.userId, {
      cardId,
      word,
      vocabId,
      accent,
    });

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: result.code,
            message: result.error,
          },
        },
        { status: result.statusCode }
      );
    }

    return new NextResponse(new Uint8Array(result.audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": result.contentType,
        "Content-Length": String(result.audioBuffer.length),
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error: unknown) {
    console.error(
      "GET /api/v1/vocabulary/pronunciation/reference-audio Error:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: "Lỗi máy chủ khi tải âm thanh phát âm mẫu.",
        },
      },
      { status: 500 }
    );
  }
}
