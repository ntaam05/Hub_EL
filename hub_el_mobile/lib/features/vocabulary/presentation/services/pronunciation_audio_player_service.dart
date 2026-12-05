import 'dart:async';

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'vocabulary_tts_service.dart';

abstract class IPronunciationAudioPlayerService {
  Future<void> playBytes(
    Uint8List bytes, {
    String? mimeType,
    VoidCallback? onComplete,
  });

  Future<void> playFile(
    String filePath, {
    VoidCallback? onComplete,
  });

  Future<bool> speakTts(String text, {String languageCode = 'en-US'});

  Future<void> stop();

  Future<void> dispose();
}

class PronunciationAudioPlayerService implements IPronunciationAudioPlayerService {
  final AudioPlayer _player;
  final VocabularyTtsService _ttsService;
  StreamSubscription<void>? _completeSub;

  PronunciationAudioPlayerService({
    AudioPlayer? player,
    VocabularyTtsService? ttsService,
  })  : _player = player ?? AudioPlayer(),
        _ttsService = ttsService ?? VocabularyTtsService();

  @override
  Future<void> playBytes(
    Uint8List bytes, {
    String? mimeType,
    VoidCallback? onComplete,
  }) async {
    await stop();
    _completeSub = _player.onPlayerComplete.listen((_) {
      onComplete?.call();
    });
    await _player.play(BytesSource(bytes, mimeType: mimeType ?? 'audio/mpeg'));
  }

  @override
  Future<void> playFile(
    String filePath, {
    VoidCallback? onComplete,
  }) async {
    await stop();
    _completeSub = _player.onPlayerComplete.listen((_) {
      onComplete?.call();
    });
    await _player.play(DeviceFileSource(filePath, mimeType: 'audio/wav'));
  }

  @override
  Future<bool> speakTts(String text, {String languageCode = 'en-US'}) async {
    await _stopPlayerOnly();
    return _ttsService.speak(text, languageCode: languageCode);
  }

  Future<void> _stopPlayerOnly() async {
    await _completeSub?.cancel();
    _completeSub = null;
    try {
      await _player.stop();
    } catch (e) {
      debugPrint('[PronunciationAudioPlayerService] Player stop error: $e');
    }
  }

  @override
  Future<void> stop() async {
    await _stopPlayerOnly();
    await _ttsService.stop();
  }

  @override
  Future<void> dispose() async {
    await stop();
    _ttsService.dispose();
    try {
      await _player.dispose();
    } catch (e) {
      debugPrint('[PronunciationAudioPlayerService] Dispose error: $e');
    }
  }
}
