import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { requireActiveUserAction } from "@/lib/auth-guard";
import { enforceApiRateLimit } from "@/lib/rate-limit";
import { MAX_CHAT_IMAGE_BYTES } from "@/lib/storage";
import { uploadChatImageService } from "@/services/chat.service";

export type UploadErrorFormat = "string" | "v1";

function formatUploadError(
  errorFormat: UploadErrorFormat,
  status: number,
  code: string,
  message: string,
  headers?: HeadersInit
): NextResponse {
  if (errorFormat === "string") {
    return NextResponse.json(
      { success: false, code, error: message },
      { status, headers }
    );
  }
  return NextResponse.json(
    { success: false, error: { code, message } },
    { status, headers }
  );
}

async function parseUploadPayload(
  request: Request,
  authenticatedUserId: string,
  errorFormat: UploadErrorFormat
): Promise<
  | {
      ok: true;
      receiverId?: unknown;
      groupId?: unknown;
      fileUrl?: unknown;
      fileBuffer?: Buffer;
      declaredMime?: string;
      originalFilename?: string;
    }
  | { ok: false; response: NextResponse }
> {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return {
        ok: false,
        response: formatUploadError(
          errorFormat,
          400,
          "INVALID_FORM_DATA",
          "Dữ liệu multipart không hợp lệ"
        ),
      };
    }

    const senderIdRaw = formData.get("senderId");
    if (
      typeof senderIdRaw === "string" &&
      senderIdRaw.trim() !== "" &&
      senderIdRaw.trim() !== authenticatedUserId
    ) {
      return {
        ok: false,
        response: formatUploadError(
          errorFormat,
          403,
          "FORBIDDEN",
          "Không được phép giả mạo người gửi"
        ),
      };
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || !(fileEntry instanceof File)) {
      return {
        ok: false,
        response: formatUploadError(
          errorFormat,
          400,
          "MISSING_IMAGE",
          "Thiếu tệp ảnh đính kèm (trường file)"
        ),
      };
    }

    if (fileEntry.size > MAX_CHAT_IMAGE_BYTES) {
      return {
        ok: false,
        response: formatUploadError(
          errorFormat,
          413,
          "PAYLOAD_TOO_LARGE",
          "Ảnh quá lớn, tối đa 5MB"
        ),
      };
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    return {
      ok: true,
      receiverId: formData.get("receiverId"),
      groupId: formData.get("groupId"),
      fileBuffer: Buffer.from(arrayBuffer),
      declaredMime: fileEntry.type || undefined,
      originalFilename: fileEntry.name || undefined,
    };
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        response: formatUploadError(
          errorFormat,
          400,
          "INVALID_JSON",
          "Dữ liệu JSON không hợp lệ"
        ),
      };
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      response: formatUploadError(
        errorFormat,
        400,
        "INVALID_JSON",
        "Dữ liệu JSON không hợp lệ"
      ),
    };
  }

  if (
    typeof body.senderId === "string" &&
    body.senderId.trim() !== "" &&
    body.senderId !== authenticatedUserId
  ) {
    return {
      ok: false,
      response: formatUploadError(
        errorFormat,
        403,
        "FORBIDDEN",
        "Không được phép giả mạo người gửi"
      ),
    };
  }

  return {
    ok: true,
    receiverId: body.receiverId,
    groupId: body.groupId,
    fileUrl: body.fileUrl,
  };
}

export async function handleChatUploadRequest(
  request: Request,
  options: {
    allowCookieSession: boolean;
    successStatus?: number;
    errorFormat?: UploadErrorFormat;
  }
): Promise<NextResponse> {
  const errorFormat = options.errorFormat ?? "v1";
  let userId: string | null = null;
  const authHeader = request.headers.get("authorization");

  if (!options.allowCookieSession || authHeader !== null) {
    const auth = await authenticateActiveApiRequest(request);
    if (auth.errorResponse) return auth.errorResponse;
    userId = auth.userId;
  } else {
    const sessionGuard = await requireActiveUserAction();
    if (!sessionGuard.ok) {
      return formatUploadError(
        errorFormat,
        sessionGuard.code === "FORBIDDEN" ? 403 : 401,
        sessionGuard.code || "UNAUTHORIZED",
        sessionGuard.error
      );
    }
    userId = sessionGuard.userId;
  }

  const rateLimited = await enforceApiRateLimit(request, "CHAT_UPLOAD", userId);
  if (rateLimited) {
    if (errorFormat === "string") {
      const payload = (await rateLimited.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      return formatUploadError(
        "string",
        rateLimited.status,
        payload?.error?.code || "RATE_LIMIT_EXCEEDED",
        payload?.error?.message || "Bạn gửi ảnh quá nhanh. Vui lòng thử lại sau.",
        rateLimited.headers
      );
    }
    return rateLimited;
  }

  const parsed = await parseUploadPayload(request, userId, errorFormat);
  if (!parsed.ok) return parsed.response;

  const result = await uploadChatImageService(userId, {
    receiverId: parsed.receiverId,
    groupId: parsed.groupId,
    fileUrl: parsed.fileUrl,
    fileBuffer: parsed.fileBuffer,
    declaredMime: parsed.declaredMime,
    originalFilename: parsed.originalFilename,
  });

  if (!result.success) {
    return formatUploadError(
      errorFormat,
      result.statusCode || 400,
      result.code || "UPLOAD_FAILED",
      result.error || "Không thể tải ảnh lên"
    );
  }

  return NextResponse.json(
    { success: true, data: result.data },
    { status: options.successStatus ?? 200 }
  );
}
