import { NextResponse } from "next/server";
import { MAX_PRONUNCIATION_AUDIO_BYTES } from "@/lib/pronunciation/audio-validation";
import { authenticatePronunciationRequest } from "@/lib/pronunciation/request-auth";
import { enforceApiRateLimit } from "@/lib/rate-limit";
import { assessVocabularyPronunciationService } from "@/services/pronunciation.service";

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    const auth = await authenticatePronunciationRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const rateLimited = await enforceApiRateLimit(
      req,
      "PRONUNCIATION_ASSESS",
      auth.userId
    );
    if (rateLimited) return rateLimited;

    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_CONTENT_TYPE",
            message: "Yêu cầu phải sử dụng multipart/form-data kèm tệp âm thanh.",
          },
        },
        { status: 415 }
      );
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_FORM_DATA",
            message: "Dữ liệu multipart không hợp lệ.",
          },
        },
        { status: 400 }
      );
    }

    // Never allow client-side impersonation via userId form field
    const providedUserId = formData.get("userId");
    if (
      typeof providedUserId === "string" &&
      providedUserId.trim() !== "" &&
      providedUserId.trim() !== auth.userId
    ) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "FORBIDDEN",
            message: "Không có quyền thực hiện yêu cầu thay người dùng khác.",
          },
        },
        { status: 403 }
      );
    }

    const cardIdRaw = formData.get("cardId");
    const wordRaw = formData.get("word");
    const vocabIdRaw = formData.get("vocabId");
    const accentRaw = formData.get("accent");
    const idempotencyRaw =
      formData.get("idempotencyKey") || req.headers.get("x-idempotency-key");
    const audioEntry = formData.get("audio") ?? formData.get("file");

    const cardId = typeof cardIdRaw === "string" ? Number(cardIdRaw) : NaN;
    if (!Number.isInteger(cardId) || cardId <= 0) {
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

    const word = typeof wordRaw === "string" ? wordRaw.trim() : "";
    if (!word) {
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

    if (!audioEntry || !(audioEntry instanceof File)) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_AUDIO",
            message: "Thiếu tệp ghi âm (trường audio).",
          },
        },
        { status: 400 }
      );
    }

    if (audioEntry.size <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "EMPTY_AUDIO",
            message: "Tệp ghi âm trống. Vui lòng ghi âm lại.",
          },
        },
        { status: 400 }
      );
    }

    if (audioEntry.size > MAX_PRONUNCIATION_AUDIO_BYTES) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "AUDIO_TOO_LARGE",
            message: "Bản ghi vượt quá dung lượng tối đa 2MB.",
          },
        },
        { status: 413 }
      );
    }

    // Security rule: ignore any client-supplied score fields (score, overallScore, accuracyScore, etc.)
    const arrayBuffer = await audioEntry.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);

    const vocabId =
      typeof vocabIdRaw === "string" &&
      vocabIdRaw.trim() !== "" &&
      Number.isInteger(Number(vocabIdRaw))
        ? Number(vocabIdRaw)
        : null;

    const result = await assessVocabularyPronunciationService(auth.userId, {
      cardId,
      word,
      vocabId,
      accent: typeof accentRaw === "string" ? accentRaw : undefined,
      audioBuffer,
      declaredMime: audioEntry.type || undefined,
      idempotencyKey:
        typeof idempotencyRaw === "string" ? idempotencyRaw : undefined,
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

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error: unknown) {
    console.error(
      "POST /api/v1/vocabulary/pronunciation/assess Error:",
      error instanceof Error ? error.message : "Unknown error"
    );
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: "Lỗi máy chủ khi đánh giá phát âm.",
        },
      },
      { status: 500 }
    );
  }
}
