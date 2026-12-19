import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { authenticateApiRequest } from "@/lib/api-auth";
import { markNotificationRead } from "@/services/notification.service";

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

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập." } },
        { status: 401 }
      );
    }
    const id = Number((await params).id);
    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { success: false, error: { code: "INVALID_ID", message: "ID thông báo không hợp lệ." } },
        { status: 400 }
      );
    }
    const ok = await markNotificationRead(userId, id);
    return NextResponse.json({ success: true, data: { updated: ok } });
  } catch (error) {
    console.error("PATCH /api/v1/notifications/[id]/read error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Lỗi máy chủ." } },
      { status: 500 }
    );
  }
}
