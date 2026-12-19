import 'dart:io';
import 'dart:typed_data';

class WavValidationResult {
  final bool isValid;
  final String? errorCode;
  final String? errorMessage;
  final int byteLength;
  final int durationMs;
  final int sampleRate;
  final int channels;
  final int bitsPerSample;

  const WavValidationResult.valid({
    required this.byteLength,
    required this.durationMs,
    required this.sampleRate,
    required this.channels,
    required this.bitsPerSample,
  })  : isValid = true,
        errorCode = null,
        errorMessage = null;

  const WavValidationResult.invalid({
    required this.errorCode,
    required this.errorMessage,
    this.byteLength = 0,
  })  : isValid = false,
        durationMs = 0,
        sampleRate = 0,
        channels = 0,
        bitsPerSample = 0;
}

/// Kiểm tra header RIFF/WAVE PCM 16-bit, thời lượng (0.2s - 10s), dung lượng (<= 2MB)
/// và tín hiệu âm thanh thực trước khi upload lên Backend.
class WavAudioValidator {
  static const int maxAudioBytes = 2 * 1024 * 1024;
  static const int minDurationMs = 200;
  static const int maxDurationMs = 10000;
  static const int minSampleRate = 8000;
  static const int maxSampleRate = 48000;

  static Future<WavValidationResult> validateFile(String filePath) async {
    if (filePath.trim().isEmpty) {
      return const WavValidationResult.invalid(
        errorCode: 'EMPTY_AUDIO',
        errorMessage: 'Không tìm thấy tệp ghi âm. Vui lòng thử lại.',
      );
    }

    final file = File(filePath);
    if (!await file.exists()) {
      return const WavValidationResult.invalid(
        errorCode: 'EMPTY_AUDIO',
        errorMessage: 'Tệp ghi âm không tồn tại. Vui lòng ghi âm lại.',
      );
    }

    final statLength = await file.length();
    if (statLength == 0) {
      return const WavValidationResult.invalid(
        errorCode: 'EMPTY_AUDIO',
        errorMessage: 'Tệp ghi âm trống. Vui lòng ghi âm lại trước khi gửi.',
      );
    }
    if (statLength > maxAudioBytes) {
      return WavValidationResult.invalid(
        errorCode: 'AUDIO_TOO_LARGE',
        errorMessage: 'Bản ghi vượt quá dung lượng tối đa 2MB.',
        byteLength: statLength,
      );
    }

    final bytes = await file.readAsBytes();
    return validateBytes(bytes);
  }

  static WavValidationResult validateBytes(Uint8List bytes) {
    if (bytes.isEmpty) {
      return const WavValidationResult.invalid(
        errorCode: 'EMPTY_AUDIO',
        errorMessage: 'Tệp ghi âm trống. Vui lòng ghi âm lại trước khi gửi.',
      );
    }

    if (bytes.length > maxAudioBytes) {
      return WavValidationResult.invalid(
        errorCode: 'AUDIO_TOO_LARGE',
        errorMessage: 'Bản ghi vượt quá dung lượng tối đa 2MB.',
        byteLength: bytes.length,
      );
    }

    if (bytes.length < 44) {
      return WavValidationResult.invalid(
        errorCode: 'INVALID_WAV_HEADER',
        errorMessage: 'Tệp âm thanh WAV không hợp lệ hoặc bị cắt ngắn.',
        byteLength: bytes.length,
      );
    }

    final riff = String.fromCharCodes(bytes.sublist(0, 4));
    final wave = String.fromCharCodes(bytes.sublist(8, 12));
    if (riff != 'RIFF' || wave != 'WAVE') {
      return WavValidationResult.invalid(
        errorCode: 'UNSUPPORTED_AUDIO_FORMAT',
        errorMessage: 'Nội dung tệp không phải chuẩn RIFF/WAVE PCM hợp lệ.',
        byteLength: bytes.length,
      );
    }

    final byteData = ByteData.sublistView(bytes);
    int audioFormat = 0;
    int channels = 0;
    int sampleRate = 0;
    int bitsPerSample = 0;
    bool foundFmt = false;
    int dataOffset = -1;
    int dataSize = 0;

    int offset = 12;
    while (offset + 8 <= bytes.length) {
      final chunkId = String.fromCharCodes(bytes.sublist(offset, offset + 4));
      final chunkSize = byteData.getUint32(offset + 4, Endian.little);
      final payloadStart = offset + 8;

      if (chunkSize > bytes.length - payloadStart) {
        return WavValidationResult.invalid(
          errorCode: 'INVALID_WAV_HEADER',
          errorMessage: 'Header WAV bị hỏng hoặc kích thước dữ liệu không khớp.',
          byteLength: bytes.length,
        );
      }

      if (chunkId == 'fmt ') {
        if (chunkSize < 16) {
          return WavValidationResult.invalid(
            errorCode: 'INVALID_WAV_HEADER',
            errorMessage: 'Chunk định dạng (fmt) của tệp WAV không hợp lệ.',
            byteLength: bytes.length,
          );
        }
        audioFormat = byteData.getUint16(payloadStart, Endian.little);
        channels = byteData.getUint16(payloadStart + 2, Endian.little);
        sampleRate = byteData.getUint32(payloadStart + 4, Endian.little);
        bitsPerSample = byteData.getUint16(payloadStart + 14, Endian.little);
        foundFmt = true;
      } else if (chunkId == 'data') {
        dataOffset = payloadStart;
        dataSize = chunkSize;
        break;
      }

      final step = chunkSize + (chunkSize % 2);
      offset = payloadStart + step;
    }

    if (!foundFmt || dataOffset == -1 || dataSize <= 0) {
      return WavValidationResult.invalid(
        errorCode: 'EMPTY_AUDIO',
        errorMessage: 'Tệp WAV không chứa dữ liệu âm thanh.',
        byteLength: bytes.length,
      );
    }

    if (audioFormat != 1 || bitsPerSample != 16 || channels < 1 || channels > 2) {
      return WavValidationResult.invalid(
        errorCode: 'UNSUPPORTED_AUDIO_FORMAT',
        errorMessage: 'Chỉ hỗ trợ WAV PCM 16-bit (mono hoặc stereo).',
        byteLength: bytes.length,
      );
    }

    if (sampleRate < minSampleRate || sampleRate > maxSampleRate) {
      return WavValidationResult.invalid(
        errorCode: 'UNSUPPORTED_AUDIO_FORMAT',
        errorMessage: 'Tần số lấy mẫu âm thanh phải nằm trong khoảng 8kHz - 48kHz.',
        byteLength: bytes.length,
      );
    }

    final bytesPerSecond = sampleRate * channels * (bitsPerSample ~/ 8);
    final durationMs = ((dataSize / bytesPerSecond) * 1000).round();

    if (durationMs < minDurationMs) {
      return WavValidationResult.invalid(
        errorCode: 'AUDIO_TOO_SHORT',
        errorMessage:
            'Bản ghi quá ngắn (tối thiểu 0.2 giây). Vui lòng đọc rõ từ cần luyện.',
        byteLength: bytes.length,
      );
    }

    if (durationMs > maxDurationMs) {
      return WavValidationResult.invalid(
        errorCode: 'AUDIO_TOO_LONG',
        errorMessage: 'Bản ghi quá dài (tối đa 10 giây). Vui lòng đọc gọn từ mục tiêu.',
        byteLength: bytes.length,
      );
    }

    final sampleEnd = (dataOffset + dataSize) < bytes.length
        ? (dataOffset + dataSize)
        : bytes.length;
    int maxAbsSample = 0;
    for (int i = dataOffset; i + 1 < sampleEnd; i += 2) {
      final sample = byteData.getInt16(i, Endian.little).abs();
      if (sample > maxAbsSample) {
        maxAbsSample = sample;
        if (maxAbsSample >= 16) break;
      }
    }

    if (maxAbsSample == 0) {
      return WavValidationResult.invalid(
        errorCode: 'SILENT_AUDIO',
        errorMessage:
            'Không thu được tín hiệu âm thanh (micro có thể đang tắt tiếng). Vui lòng kiểm tra mic và thử lại.',
        byteLength: bytes.length,
      );
    }

    return WavValidationResult.valid(
      byteLength: bytes.length,
      durationMs: durationMs,
      sampleRate: sampleRate,
      channels: channels,
      bitsPerSample: bitsPerSample,
    );
  }
}
