import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { claimDailyTaskRewardService } from "@/services/learning.service";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const userId = auth.userId;

    const resolvedParams = await params;
    const progressId = Number(resolvedParams.id);
    if (isNaN(progressId)) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "INVALID_ID",
            message: "ID nhiệm vụ không hợp lệ!",
          },
        },
        { status: 400 }
      );
    }

    const res = await claimDailyTaskRewardService(userId, progressId);
    if (!res.success) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "CLAIM_FAILED",
            message: res.error || "Không thể nhận thưởng nhiệm vụ.",
          },
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        xpDelta: res.xpDelta,
        coinsDelta: res.coinsDelta,
      },
    });
  } catch (error: any) {
    console.error("API /api/v1/dashboard/tasks/[id]/claim Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi nhận thưởng nhiệm vụ.",
        },
      },
      { status: 500 }
    );
  }
}

