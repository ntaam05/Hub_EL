import {
  PRONUNCIATION_MAX_AUDIO_BYTES,
  PRONUNCIATION_MAX_DURATION_MS,
  PRONUNCIATION_MIN_DURATION_MS,
} from "./types";

export const MAX_PRONUNCIATION_AUDIO_BYTES = PRONUNCIATION_MAX_AUDIO_BYTES;
export const MIN_PRONUNCIATION_AUDIO_BYTES = 44 + 3200;
export const MIN_DURATION_MS = PRONUNCIATION_MIN_DURATION_MS;
export const MAX_DURATION_MS = PRONUNCIATION_MAX_DURATION_MS;

export type AudioValidationSuccess = {
  ok: true;
  mimeType: "audio/wav";
  byteLength: number;
  durationMs: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
};

export type AudioValidationFailureCode =
  | "EMPTY_AUDIO"
  | "AUDIO_TOO_LARGE"
  | "UNSUPPORTED_AUDIO_FORMAT"
  | "INVALID_WAV_HEADER"
  | "AUDIO_TOO_SHORT"
  | "AUDIO_TOO_LONG"
  | "SILENT_AUDIO";

export type AudioValidationFailure = {
  ok: false;
  code: AudioValidationFailureCode;
  statusCode: 400 | 413 | 415;
  message: string;
};

export type AudioValidationResult =
  | AudioValidationSuccess
  | AudioValidationFailure;

const ALLOWED_DECLARED_WAV_MIMES = new Set([
  "",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/vnd.wave",
  "audio/pcm",
  "audio/l16",
  "application/octet-stream",
]);

function normalizeDeclaredMime(declaredMime?: string | null): string {
  if (!declaredMime || typeof declaredMime !== "string") return "";
  return declaredMime.split(";")[0]?.trim().toLowerCase() || "";
}

/**
 * Validates binary audio uploads using strict RIFF/WAVE magic bytes and PCM header
 * inspection so spoofed MIME types, malformed containers, oversized payloads, empty
 * clips, duration overflows, and silent dead-mic recordings are rejected early.
 */
export function validatePronunciationAudioBuffer(
  buffer: Buffer,
  declaredMime?: string | null
): AudioValidationResult {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return {
      ok: false,
      code: "EMPTY_AUDIO",
      statusCode: 400,
      message: "Tệp ghi âm trống. Vui lòng ghi âm lại trước khi gửi.",
    };
  }

  if (buffer.length > MAX_PRONUNCIATION_AUDIO_BYTES) {
    return {
      ok: false,
      code: "AUDIO_TOO_LARGE",
      statusCode: 413,
      message: "Bản ghi vượt quá dung lượng tối đa 2MB.",
    };
  }

  const normalizedMime = normalizeDeclaredMime(declaredMime);
  if (normalizedMime && !ALLOWED_DECLARED_WAV_MIMES.has(normalizedMime)) {
    return {
      ok: false,
      code: "UNSUPPORTED_AUDIO_FORMAT",
      statusCode: 415,
      message: "Định dạng âm thanh không được hỗ trợ. Hệ thống yêu cầu WAV PCM 16-bit.",
    };
  }

  if (buffer.length < 44) {
    return {
      ok: false,
      code: "INVALID_WAV_HEADER",
      statusCode: 415,
      message: "Tệp âm thanh WAV không hợp lệ hoặc bị cắt ngắn.",
    };
  }

  const riff = buffer.toString("ascii", 0, 4);
  const wave = buffer.toString("ascii", 8, 12);
  if (riff !== "RIFF" || wave !== "WAVE") {
    return {
      ok: false,
      code: "UNSUPPORTED_AUDIO_FORMAT",
      statusCode: 415,
      message: "Nội dung tệp không phải chuẩn RIFF/WAVE PCM hợp lệ.",
    };
  }

  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let foundFmt = false;
  let dataOffset = -1;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const payloadStart = offset + 8;

    if (chunkSize > buffer.length - payloadStart) {
      return {
        ok: false,
        code: "INVALID_WAV_HEADER",
        statusCode: 400,
        message: "Header WAV bị hỏng hoặc kích thước dữ liệu không khớp.",
      };
    }

    if (chunkId === "fmt ") {
      if (chunkSize < 16) {
        return {
          ok: false,
          code: "INVALID_WAV_HEADER",
          statusCode: 400,
          message: "Chunk định dạng (fmt) của tệp WAV không hợp lệ.",
        };
      }
      audioFormat = buffer.readUInt16LE(payloadStart);
      channels = buffer.readUInt16LE(payloadStart + 2);
      sampleRate = buffer.readUInt32LE(payloadStart + 4);
      bitsPerSample = buffer.readUInt16LE(payloadStart + 14);
      foundFmt = true;
    } else if (chunkId === "data") {
      dataOffset = payloadStart;
      dataSize = chunkSize;
      break;
    }

    // RIFF chunks are word-aligned (padded to even byte boundary)
    const step = chunkSize + (chunkSize % 2);
    offset = payloadStart + step;
  }

  if (!foundFmt || dataOffset === -1 || dataSize <= 0) {
    return {
      ok: false,
      code: "EMPTY_AUDIO",
      statusCode: 400,
      message: "Tệp WAV không chứa dữ liệu âm thanh.",
    };
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || channels < 1 || channels > 2) {
    return {
      ok: false,
      code: "UNSUPPORTED_AUDIO_FORMAT",
      statusCode: 415,
      message: "Chỉ hỗ trợ WAV PCM 16-bit (mono hoặc stereo).",
    };
  }

  if (sampleRate < 8000 || sampleRate > 48000) {
    return {
      ok: false,
      code: "UNSUPPORTED_AUDIO_FORMAT",
      statusCode: 415,
      message: "Tần số lấy mẫu âm thanh phải nằm trong khoảng 8kHz - 48kHz.",
    };
  }

  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  const durationMs = Math.round((dataSize / bytesPerSecond) * 1000);

  if (durationMs < MIN_DURATION_MS) {
    return {
      ok: false,
      code: "AUDIO_TOO_SHORT",
      statusCode: 400,
      message: "Bản ghi quá ngắn (tối thiểu 0.2 giây). Vui lòng đọc rõ từ cần luyện.",
    };
  }

  if (durationMs > MAX_DURATION_MS) {
    return {
      ok: false,
      code: "AUDIO_TOO_LONG",
      statusCode: 400,
      message: "Bản ghi quá dài (tối đa 10 giây). Vui lòng đọc gọn từ mục tiêu.",
    };
  }

  // Verify PCM audio actually contains non-zero signal (detect dead/muted mic)
  const sampleEnd = Math.min(buffer.length, dataOffset + dataSize);
  let maxAbsSample = 0;
  for (let i = dataOffset; i + 1 < sampleEnd; i += 2) {
    const sample = Math.abs(buffer.readInt16LE(i));
    if (sample > maxAbsSample) {
      maxAbsSample = sample;
      if (maxAbsSample >= 16) break;
    }
  }

  if (maxAbsSample === 0) {
    return {
      ok: false,
      code: "SILENT_AUDIO",
      statusCode: 400,
      message:
        "Không thu được tín hiệu âm thanh (micro có thể đang tắt tiếng). Vui lòng kiểm tra mic và thử lại.",
    };
  }

  return {
    ok: true,
    mimeType: "audio/wav",
    byteLength: buffer.length,
    durationMs,
    sampleRate,
    channels,
    bitsPerSample,
  };
}
