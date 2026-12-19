import { NextResponse } from "next/server";
import { authenticateActiveApiRequest as extractUserId } from "@/lib/api-auth";
import { getWikiStudyCardService } from "@/services/wiki-study.service";

// GET /api/v1/wiki/cards/[id]
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { userId, errorResponse } = await extractUserId(req);
    if (errorResponse) return errorResponse;

    const resolvedParams = await params;
    const cardId = Number(resolvedParams.id);

    if (!cardId || isNaN(cardId)) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_CARD_ID",
            message: "Mã thẻ bài (id) không hợp lệ!",
          },
        },
        { status: 400 }
      );
    }

    const result = await getWikiStudyCardService(userId!, cardId);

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
    console.error("GET /api/v1/wiki/cards/[id] error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi lấy dữ liệu thẻ!",
        },
      },
      { status: 500 }
    );
  }
}

