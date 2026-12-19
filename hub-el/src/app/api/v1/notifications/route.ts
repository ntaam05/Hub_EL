import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { authenticateApiRequest } from "@/lib/api-auth";
import { listUserNotifications } from "@/services/notification.service";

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

export async function GET(req: Request) {
  try {
    const userId = await resolveUserId(req);
    if (!userId) {
      return NextResponse.json(
        { success: false, error: { code: "UNAUTHORIZED", message: "Vui lòng đăng nhập." } },
        { status: 401 }
      );
    }

    const url = new URL(req.url);
    const category = url.searchParams.get("category");
    const unreadOnly = url.searchParams.get("unreadOnly") === "true";
    const page = Number(url.searchParams.get("page") || "1") || 1;
    const limit = Number(url.searchParams.get("limit") || "20") || 20;

    const data = await listUserNotifications(userId, {
      category,
      unreadOnly,
      page,
      limit,
    });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("GET /api/v1/notifications error:", error);
    return NextResponse.json(
      { success: false, error: { code: "INTERNAL_ERROR", message: "Không tải được danh sách thông báo." } },
      { status: 500 }
    );
  }
}
