import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:record/record.dart';
import 'wav_audio_validator.dart';

enum MicPermissionOutcome {
  granted,
  denied,
  permanentlyDenied,
}

class RecordedWavClip {
  final String filePath;
  final int durationMs;
  final int sampleRate;
  final int channels;
  final int bitsPerSample;
  final int byteLength;

  const RecordedWavClip({
    required this.filePath,
    required this.durationMs,
    required this.sampleRate,
    required this.channels,
    required this.bitsPerSample,
    required this.byteLength,
  });
}

class RecorderValidationException implements Exception {
  final String code;
  final String message;

  const RecorderValidationException(this.code, this.message);

  @override
  String toString() => message;
}

abstract class IPronunciationRecorderService {
  Future<MicPermissionOutcome> requestMicrophonePermission();
  Future<bool> openSettings();
  Future<void> startRecording();
  Future<RecordedWavClip> stopRecording();
  Future<void> cancelRecording();
  Future<void> deleteClip(String? filePath);
  Future<void> dispose();
}

/// Ghi âm trực tiếp chuẩn RIFF/WAVE PCM 16-bit mono 16kHz vào tệp tạm
/// và tự động dọn sạch tệp khi hủy, thu lại hoặc đóng phiên.
class PronunciationRecorderService implements IPronunciationRecorderService {
  final AudioRecorder _recorder;
  String? _activeFilePath;

  PronunciationRecorderService({AudioRecorder? recorder})
      : _recorder = recorder ?? AudioRecorder();

  @override
  Future<MicPermissionOutcome> requestMicrophonePermission() async {
    var status = await Permission.microphone.status;
    if (status.isGranted || status.isLimited) {
      return MicPermissionOutcome.granted;
    }
    if (status.isPermanentlyDenied || status.isRestricted) {
      return MicPermissionOutcome.permanentlyDenied;
    }

    status = await Permission.microphone.request();
    if (status.isGranted || status.isLimited) {
      return MicPermissionOutcome.granted;
    }
    if (status.isPermanentlyDenied || status.isRestricted) {
      return MicPermissionOutcome.permanentlyDenied;
    }
    return MicPermissionOutcome.denied;
  }

  @override
  Future<bool> openSettings() {
    return openAppSettings();
  }

  @override
  Future<void> startRecording() async {
    await cancelRecording();

    final tempDir = await getTemporaryDirectory();
    final fileName =
        'hub_el_pron_${DateTime.now().microsecondsSinceEpoch}.wav';
    final path = '${tempDir.path}${Platform.pathSeparator}$fileName';

    _activeFilePath = path;

    await _recorder.start(
      const RecordConfig(
        encoder: AudioEncoder.wav,
        sampleRate: 16000,
        numChannels: 1,
        bitRate: 256000,
        autoGain: true,
        echoCancel: true,
        noiseSuppress: true,
      ),
      path: path,
    );
  }

  @override
  Future<RecordedWavClip> stopRecording() async {
    final stoppedPath = await _recorder.stop();
    final targetPath = (stoppedPath != null && stoppedPath.trim().isNotEmpty)
        ? stoppedPath
        : (_activeFilePath ?? '');
    _activeFilePath = null;

    final validation = await WavAudioValidator.validateFile(targetPath);
    if (!validation.isValid) {
      await deleteClip(targetPath);
      throw RecorderValidationException(
        validation.errorCode ?? 'INVALID_AUDIO',
        validation.errorMessage ?? 'Bản ghi âm không hợp lệ. Vui lòng thử lại.',
      );
    }

    return RecordedWavClip(
      filePath: targetPath,
      durationMs: validation.durationMs,
      sampleRate: validation.sampleRate,
      channels: validation.channels,
      bitsPerSample: validation.bitsPerSample,
      byteLength: validation.byteLength,
    );
  }

  @override
  Future<void> cancelRecording() async {
    try {
      if (await _recorder.isRecording()) {
        await _recorder.cancel();
      }
    } catch (e) {
      debugPrint('[PronunciationRecorderService] Cancel warning: $e');
    }
    final active = _activeFilePath;
    _activeFilePath = null;
    await deleteClip(active);
  }

  @override
  Future<void> deleteClip(String? filePath) async {
    if (filePath == null || filePath.trim().isEmpty) return;
    try {
      final f = File(filePath);
      if (await f.exists()) {
        await f.delete();
      }
    } catch (e) {
      debugPrint('[PronunciationRecorderService] Cleanup file warning: $e');
    }
  }

  @override
  Future<void> dispose() async {
    await cancelRecording();
    try {
      await _recorder.dispose();
    } catch (e) {
      debugPrint('[PronunciationRecorderService] Dispose warning: $e');
    }
  }
}
