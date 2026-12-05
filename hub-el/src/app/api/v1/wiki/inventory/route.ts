import { NextResponse } from "next/server";
import { authenticateActiveApiRequest as extractUserId } from "@/lib/api-auth";
import { getWikiManagementService } from "@/services/wiki.service";

// GET /api/v1/wiki/inventory
export async function GET(req: Request) {
  try {
    const { userId, errorResponse } = await extractUserId(req);
    if (errorResponse) return errorResponse;

    const result = await getWikiManagementService(userId!);

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "WIKI_INVENTORY_ERROR",
            message: result.message || "Lỗi lấy dữ liệu kho thẻ Wiki!",
          },
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: result.data,
    });
  } catch (error: any) {
    console.error("GET /api/v1/wiki/inventory error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: error.message || "Đã xảy ra lỗi hệ thống!",
        },
      },
      { status: 500 }
    );
  }
}
