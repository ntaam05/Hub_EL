import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { authenticateApiRequest } from "@/lib/api-auth";
import { markAllNotificationsRead } from "@/services/notification.service";

export const dynamic = "force-dynamic";

async function resolveUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const apiAuth = authenticateApiRequest(req);
    return apiAuth.errorResponse ? null : apiAuth.userId;
  }
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function PATCH(req: Request) {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập." } },
        { status: 401 }
      );
    }
    const updated = await markAllNotificationsRead(userId);
    return NextResponse.json({ success: true, data: { updated } });
  } catch (error) {
    console.error("PATCH /api/v1/notifications/read-all error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Không thể cập nhật trạng thái thông báo." } },
      { status: 500 }
    );
  }
}
