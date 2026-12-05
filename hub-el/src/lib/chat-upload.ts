import {
  assertValidStorageKey,
  AllowedImageExtension,
  AllowedImageMime,
  CHAT_ATTACHMENT_ROUTE_PREFIX,
  extractStorageKeyFromAttachmentUrl,
  MAX_CHAT_IMAGE_BYTES,
  validateChatImageBuffer,
} from "@/lib/storage";

export const MAX_IMAGE_BASE64_LENGTH = 7_000_000;
export const MAX_IMAGE_BINARY_BYTES = MAX_CHAT_IMAGE_BYTES;

const SAFE_DATA_IMAGE_REGEX =
  /^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i;

export type ImageValidationResult =
  | {
      ok: true;
      fileUrl: string;
      mimeType: AllowedImageMime;
      extension: AllowedImageExtension;
      byteLength: number;
      buffer: Buffer;
      storageKey: string;
    }
  | { ok: false; status: 400 | 413; code: string; error: string };

/**
 * Validates a base64 raster data URL (jpeg/jpg/png/webp/gif) within 5MB,
 * verifies actual binary magic bytes against declared MIME, and rejects SVG/HTML/spoofed files.
 */
export function validateImageDataUrl(rawFileUrl: unknown): ImageValidationResult {
  if (typeof rawFileUrl !== "string") {
    return {
      ok: false,
      status: 400,
      code: "INVALID_IMAGE",
      error: "Dữ liệu ảnh không hợp lệ",
    };
  }

  const trimmed = rawFileUrl.trim();
  if (!trimmed) {
    return {
      ok: false,
      status: 400,
      code: "MISSING_IMAGE",
      error: "Thiếu dữ liệu ảnh",
    };
  }

  if (trimmed.length > MAX_IMAGE_BASE64_LENGTH) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      error: "Ảnh quá lớn, tối đa 5MB",
    };
  }

  const match = SAFE_DATA_IMAGE_REGEX.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      status: 400,
      code: "UNSUPPORTED_IMAGE_TYPE",
      error:
        "Định dạng ảnh không hợp lệ. Chỉ chấp nhận PNG, JPEG, WEBP hoặc GIF",
    };
  }

  const [, subType, base64Body] = match;
  const buffer = Buffer.from(base64Body, "base64");
  const bufferCheck = validateChatImageBuffer(buffer, {
    declaredMime: `image/${subType.toLowerCase()}`,
  });

  if (!bufferCheck.ok) {
    return bufferCheck;
  }

  return {
    ok: true,
    fileUrl: trimmed,
    mimeType: bufferCheck.mimeType,
    extension: bufferCheck.extension,
    byteLength: bufferCheck.byteLength,
    buffer: bufferCheck.buffer,
    storageKey: bufferCheck.storageKey,
  };
}

/**
 * Validates `fileUrl` for `IMAGE` messages sent through `sendMessageService`.
 * Allows internal protected attachment URLs (`/api/v1/chat/attachments/...`),
 * clean HTTPS URLs, or validated raster data URLs (checked via magic bytes).
 */
export function isSafeChatImageUrl(rawFileUrl: unknown): boolean {
  if (typeof rawFileUrl !== "string") return false;
  const trimmed = rawFileUrl.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith(CHAT_ATTACHMENT_ROUTE_PREFIX)) {
    const extracted = extractStorageKeyFromAttachmentUrl(trimmed);
    return extracted !== null && assertValidStorageKey(extracted) !== null;
  }

  if (trimmed.toLowerCase().startsWith("data:")) {
    return validateImageDataUrl(trimmed).ok;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}
