// src/app/api/v1/feedback/route.ts
import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { submitFeedbackService } from "@/services/settings.service";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: "Dữ liệu gửi lên không hợp lệ." },
        { status: 400 }
      );
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: "Dữ liệu gửi lên không hợp lệ." },
        { status: 400 }
      );
    }

    const { content, category } = body as { content?: unknown; category?: unknown };
    if (typeof content !== "string") {
      return NextResponse.json(
        { success: false, error: "Nội dung góp ý không hợp lệ." },
        { status: 400 }
      );
    }
    if (category !== undefined && category !== null && typeof category !== "string") {
      return NextResponse.json(
        { success: false, error: "Danh mục góp ý không hợp lệ." },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: auth.userId },
      select: { fullName: true, name: true },
    });

    const userName = user?.fullName?.trim() || user?.name?.trim() || "Người dùng Hub-EL";
    const res = await submitFeedbackService(auth.userId, userName, content, category ?? undefined);

    if (!res.success) {
      return NextResponse.json({ success: false, error: res.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      message: res.message,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi gửi đóng góp ý kiến." },
      { status: 500 }
    );
  }
}

