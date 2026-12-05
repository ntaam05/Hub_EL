import crypto from "crypto";
import path from "path";

export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

export type AllowedImageMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif";

export type AllowedImageExtension = "jpg" | "png" | "webp" | "gif";

export interface DetectedImageSignature {
  mimeType: AllowedImageMime;
  extension: AllowedImageExtension;
}

const FORBIDDEN_EXTENSIONS = new Set([
  ".svg",
  ".svgz",
  ".html",
  ".htm",
  ".xhtml",
  ".xml",
  ".js",
  ".mjs",
  ".cjs",
  ".php",
  ".exe",
  ".bat",
  ".cmd",
  ".sh",
  ".ps1",
  ".pdf",
]);

const VALID_STORAGE_KEY_REGEX =
  /^chat\/\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/;

/**
 * Inspects actual binary magic bytes rather than trusting client-supplied
 * MIME type headers or file extensions.
 */
export function detectImageFromMagicBytes(
  buffer: Buffer
): DetectedImageSignature | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", extension: "png" };
  }

  // GIF: "GIF87a" or "GIF89a"
  const gifHeader = buffer.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return { mimeType: "image/gif", extension: "gif" };
  }

  // WebP: "RIFF" <4 bytes> "WEBP"
  const riff = buffer.subarray(0, 4).toString("ascii");
  const webp = buffer.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && webp === "WEBP") {
    return { mimeType: "image/webp", extension: "webp" };
  }

  return null;
}

export function normalizeDeclaredMime(rawMime?: string): string | null {
  if (!rawMime || typeof rawMime !== "string") return null;
  const clean = rawMime.trim().toLowerCase().split(";")[0]?.trim();
  if (!clean) return null;
  if (clean === "image/jpg") return "image/jpeg";
  return clean;
}

export type BufferValidationResult =
  | {
      ok: true;
      buffer: Buffer;
      mimeType: AllowedImageMime;
      extension: AllowedImageExtension;
      byteLength: number;
      storageKey: string;
    }
  | {
      ok: false;
      status: 400 | 413;
      code: string;
      error: string;
    };

export function validateChatImageBuffer(
  buffer: Buffer,
  options?: {
    declaredMime?: string;
    originalFilename?: string;
    now?: Date;
  }
): BufferValidationResult {
  if (!Buffer.isBuffer(buffer) || buffer.length <= 0) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_IMAGE",
      error: "Dữ liệu ảnh trống hoặc bị hỏng",
    };
  }

  if (buffer.length > MAX_CHAT_IMAGE_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
      error: "Ảnh quá lớn, tối đa 5MB",
    };
  }

  if (options?.originalFilename) {
    const ext = path.extname(options.originalFilename.trim().toLowerCase());
    if (ext && FORBIDDEN_EXTENSIONS.has(ext)) {
      return {
        ok: false,
        status: 400,
        code: "UNSUPPORTED_IMAGE_TYPE",
        error: "Định dạng tệp không được phép tải lên",
      };
    }
  }

  const declaredMime = normalizeDeclaredMime(options?.declaredMime);
  if (declaredMime && declaredMime.includes("svg")) {
    return {
      ok: false,
      status: 400,
      code: "UNSUPPORTED_IMAGE_TYPE",
      error: "Không hỗ trợ tệp SVG hoặc HTML vì lý do bảo mật",
    };
  }

  const detected = detectImageFromMagicBytes(buffer);
  if (!detected) {
    return {
      ok: false,
      status: 400,
      code: "UNSUPPORTED_IMAGE_TYPE",
      error:
        "Nội dung tệp không khớp chữ ký ảnh hợp lệ (chỉ chấp nhận JPEG, PNG, WEBP, GIF)",
    };
  }

  if (declaredMime && declaredMime !== detected.mimeType) {
    return {
      ok: false,
      status: 400,
      code: "MIME_MISMATCH",
      error: "Loại MIME khai báo không khớp với nội dung thực tế của tệp ảnh",
    };
  }

  const now = options?.now ?? new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const storageKey = `chat/${yyyy}/${mm}/${crypto.randomUUID()}.${detected.extension}`;

  return {
    ok: true,
    buffer,
    mimeType: detected.mimeType,
    extension: detected.extension,
    byteLength: buffer.length,
    storageKey,
  };
}

export function assertValidStorageKey(rawKey: string): string | null {
  if (typeof rawKey !== "string") return null;
  const trimmed = rawKey.trim().replace(/^\/+/, "");
  if (!VALID_STORAGE_KEY_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function mimeTypeFromStorageKey(key: string): AllowedImageMime {
  if (key.endsWith(".png")) return "image/png";
  if (key.endsWith(".webp")) return "image/webp";
  if (key.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}
