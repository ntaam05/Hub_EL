import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { requireActiveUserAction } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import {
  assertValidStorageKey,
  getObjectStorageProvider,
  verifyChatAttachmentSignature,
} from "@/lib/storage";
import {
  authorizeChatAttachmentAccess,
  deleteChatAttachmentService,
} from "@/services/chat.service";

async function resolveAttachmentRequester(
  request: Request,
  storageKey: string,
  allowSignedQuery: boolean
): Promise<
  | { userId: string; role?: string | null; errorResponse: null }
  | { userId: null; role?: null; errorResponse: NextResponse }
> {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const apiAuth = await authenticateActiveApiRequest(request);
    if (apiAuth.errorResponse) {
      return { userId: null, errorResponse: apiAuth.errorResponse };
    }
    return { userId: apiAuth.userId, role: apiAuth.decoded?.role, errorResponse: null };
  }

  const sessionGuard = await requireActiveUserAction();
  if (sessionGuard.ok) {
    const dbUser = await prisma.user.findUnique({
      where: { id: sessionGuard.userId },
      select: { role: true },
    });
    return { userId: sessionGuard.userId, role: dbUser?.role, errorResponse: null };
  }

  if (allowSignedQuery) {
    const url = new URL(request.url);
    const uid = url.searchParams.get("uid")?.trim() || "";
    const exp = url.searchParams.get("exp")?.trim() || "";
    const sig = url.searchParams.get("sig")?.trim() || "";

    if (verifyChatAttachmentSignature(storageKey, uid, exp, sig)) {
      const user = await prisma.user.findUnique({
        where: { id: uid },
        select: { id: true, isActive: true, role: true },
      });
      const isBanned =
        typeof user?.role === "string" &&
        user.role.trim().toLowerCase() === "banned";
      if (!user || user.isActive !== true || isBanned) {
        return {
          userId: null,
          errorResponse: NextResponse.json(
            {
              success: false,
              error: { code: "FORBIDDEN", message: "Tài khoản không hợp lệ hoặc đã bị khóa" },
            },
            { status: 403 }
          ),
        };
      }
      return { userId: user.id, role: user.role, errorResponse: null };
    }
  }

  return {
    userId: null,
    errorResponse: NextResponse.json(
      {
        success: false,
        error: { code: "UNAUTHORIZED", message: "Chưa xác thực để truy cập tệp đính kèm" },
      },
      { status: 401 }
    ),
  };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ key: string[] }> }
) {
  try {
    const { key } = await context.params;
    const rawKey = Array.isArray(key) ? key.join("/") : "";
    const storageKey = assertValidStorageKey(rawKey);
    if (!storageKey) {
      return NextResponse.json(
        {
          success: false,
          error: { code: "INVALID_ATTACHMENT_KEY", message: "Định danh tệp không hợp lệ" },
        },
        { status: 400 }
      );
    }

    const auth = await resolveAttachmentRequester(request, storageKey, true);
    if (auth.errorResponse) return auth.errorResponse;

    const access = await authorizeChatAttachmentAccess(auth.userId, storageKey);
    if (!access.success) {
      return NextResponse.json(
        {
          success: false,
          error: { code: access.code || "FORBIDDEN", message: access.error },
        },
        { status: access.statusCode || 403 }
      );
    }

    const storage = getObjectStorageProvider();
    const object = await storage.getObject(storageKey);
    if (!object) {
      return NextResponse.json(
        {
          success: false,
          error: { code: "ATTACHMENT_NOT_FOUND", message: "Không tìm thấy tệp trên storage" },
        },
        { status: 404 }
      );
    }

    return new NextResponse(new Uint8Array(object.body), {
      status: 200,
      headers: {
        "Content-Type": object.contentType,
        "Content-Length": String(object.contentLength),
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error: unknown) {
    console.error("GET /api/v1/chat/attachments Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: { code: "SERVER_ERROR", message: "Lỗi khi tải tệp đính kèm" },
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ key: string[] }> }
) {
  try {
    const { key } = await context.params;
    const rawKey = Array.isArray(key) ? key.join("/") : "";
    const storageKey = assertValidStorageKey(rawKey);
    if (!storageKey) {
      return NextResponse.json(
        {
          success: false,
          error: { code: "INVALID_ATTACHMENT_KEY", message: "Định danh tệp không hợp lệ" },
        },
        { status: 400 }
      );
    }

    const auth = await resolveAttachmentRequester(request, storageKey, false);
    if (auth.errorResponse) return auth.errorResponse;

    const isAdmin =
      typeof auth.role === "string" && auth.role.trim().toLowerCase() === "admin";
    const deleted = await deleteChatAttachmentService(auth.userId, storageKey, isAdmin);
    if (!deleted.success) {
      return NextResponse.json(
        {
          success: false,
          error: { code: deleted.code || "DELETE_FAILED", message: deleted.error },
        },
        { status: deleted.statusCode || 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: deleted.message || "Đã xóa tệp đính kèm",
    });
  } catch (error: unknown) {
    console.error("DELETE /api/v1/chat/attachments Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: { code: "SERVER_ERROR", message: "Lỗi khi xóa tệp đính kèm" },
      },
      { status: 500 }
    );
  }
}
