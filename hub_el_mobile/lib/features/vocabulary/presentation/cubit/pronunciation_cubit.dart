import 'dart:async';
import 'dart:math';

import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_result.dart';
import '../../data/datasources/pronunciation_remote_data_source.dart';
import '../../data/models/pronunciation_models.dart';
import '../../domain/entities/vocabulary_entities.dart';
import '../services/pronunciation_audio_player_service.dart';
import '../services/pronunciation_recorder_service.dart';
import '../services/wav_audio_validator.dart';
import 'pronunciation_state.dart';

class PronunciationCubit extends Cubit<PronunciationState> {
  final IPronunciationRemoteDataSource remoteDataSource;
  final IPronunciationRecorderService recorderService;
  final IPronunciationAudioPlayerService audioPlayerService;

  Timer? _recordingTimer;
  bool _isSubmitting = false;
  bool _isStopping = false;
  final Random _random = Random.secure();

  PronunciationCubit({
    required VocabularyItemEntity vocab,
    required this.remoteDataSource,
    required this.recorderService,
    required this.audioPlayerService,
  }) : super(PronunciationState(vocab: vocab));

  String _generateIdempotencyKey() {
    final ts = DateTime.now().microsecondsSinceEpoch.toRadixString(16);
    final r1 = _random.nextInt(0xFFFFFFFF).toRadixString(16).padLeft(8, '0');
    final r2 = _random.nextInt(0xFFFFFFFF).toRadixString(16).padLeft(8, '0');
    return 'pron-$ts-$r1-$r2';
  }

  String _formatHttpFailure(ApiFailure failure, {required String fallback}) {
    final status = failure.statusCode;
    final code = failure.code;
    final msg = failure.message.trim();

    if (status == 401 || code == 'UNAUTHORIZED' || code == 'TOKEN_EXPIRED') {
      return msg.isNotEmpty
          ? msg
          : 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    }
    if (status == 403 || code == 'FORBIDDEN') {
      return msg.isNotEmpty
          ? msg
          : 'Bạn không có quyền truy cập chức năng phát âm cho thẻ này.';
    }
    if (status == 429 || code == 'RATE_LIMIT_EXCEEDED') {
      return msg.isNotEmpty
          ? msg
          : 'Bạn gửi yêu cầu quá nhanh. Vui lòng chờ ít phút rồi thử lại.';
    }
    if (status == 503 ||
        code == 'AUTH_SERVICE_UNAVAILABLE' ||
        code == 'RATE_LIMIT_UNAVAILABLE') {
      return msg.isNotEmpty
          ? msg
          : 'Dịch vụ tạm thời không khả dụng (503). Vui lòng thử lại sau.';
    }
    if (code == 'NO_INTERNET' || code == 'CONNECTION_TIMEOUT') {
      return msg;
    }
    return msg.isNotEmpty ? msg : fallback;
  }

  Future<void> loadMetadata() async {
    emit(state.copyWith(
      isLoadingMetadata: true,
      clearMetadataError: true,
      clearMetadataErrorStatusCode: true,
    ));

    final result = await remoteDataSource.getMetadata(
      cardId: state.vocab.cardId,
      word: state.vocab.word,
      vocabId: state.vocab.id > 0 ? state.vocab.id : null,
    );

    if (isClosed) return;

    if (result is ApiSuccess<VocabularyPronunciationMetadataModel>) {
      emit(state.copyWith(
        isLoadingMetadata: false,
        metadata: result.data,
        clearMetadataError: true,
        clearMetadataErrorStatusCode: true,
      ));
    } else if (result is ApiFailure<VocabularyPronunciationMetadataModel>) {
      emit(state.copyWith(
        isLoadingMetadata: false,
        metadataError: _formatHttpFailure(
          result,
          fallback: 'Không thể tải thông tin phát âm của từ vựng.',
        ),
        metadataErrorStatusCode: result.statusCode,
      ));
    }
  }

  void setAccent(String accent) {
    if (accent != 'en-US' && accent != 'en-GB') return;
    if (state.accent == accent) return;
    emit(state.copyWith(
      accent: accent,
      clearReferenceAudioNote: true,
    ));
  }

  Future<void> playReferenceAudio() async {
    if (!state.isSupportedEnglish) return;

    await audioPlayerService.stop();
    if (isClosed) return;
    emit(state.copyWith(isPlayingRecording: false));

    final canUseServerAudio =
        state.metadata?.capabilities.supportsReferenceAudio == true;

    if (canUseServerAudio) {
      emit(state.copyWith(
        isLoadingReferenceAudio: true,
        clearReferenceAudioNote: true,
      ));

      final audioResult = await remoteDataSource.getReferenceAudio(
        cardId: state.vocab.cardId,
        word: state.vocab.word,
        vocabId: state.vocab.id > 0 ? state.vocab.id : null,
        accent: state.accent,
      );

      if (isClosed) return;

      if (audioResult is ApiSuccess<ReferenceAudioBytesResult>) {
        try {
          await audioPlayerService.playBytes(
            audioResult.data.bytes,
            mimeType: audioResult.data.contentType,
          );
          if (isClosed) return;
          emit(state.copyWith(
            isLoadingReferenceAudio: false,
            referenceAudioNote: 'Âm thanh mẫu AI (${state.accent})',
          ));
          return;
        } catch (_) {
          // Fallback xuống TTS của thiết bị khi phát bytes lỗi
        }
      }

      if (isClosed) return;
      emit(state.copyWith(isLoadingReferenceAudio: false));
    }

    final spoke = await audioPlayerService.speakTts(
      state.vocab.word,
      languageCode: state.accent,
    );
    if (isClosed) return;
    emit(state.copyWith(
      isLoadingReferenceAudio: false,
      referenceAudioNote: spoke
          ? 'Âm thanh mẫu từ thiết bị (${state.accent})'
          : 'Thiết bị chưa sẵn sàng phát âm mẫu cho giọng ${state.accent}.',
    ));
  }

  Future<void> startRecording() async {
    if (state.isLoadingMetadata || state.metadataError != null) return;
    if (!state.isSupportedEnglish) return;
    if (state.practiceStatus == PronunciationPracticeStatus.recording ||
        state.practiceStatus ==
            PronunciationPracticeStatus.requestingPermission ||
        state.practiceStatus == PronunciationPracticeStatus.submitting) {
      return;
    }

    await audioPlayerService.stop();
    await _deletePreviousClip();
    if (isClosed) return;

    emit(state.copyWith(
      practiceStatus: PronunciationPracticeStatus.requestingPermission,
      elapsedMs: 0,
      clearRecordedClip: true,
      clearAssessment: true,
      clearErrorMessage: true,
      clearErrorCode: true,
      clearErrorStatusCode: true,
      isPlayingRecording: false,
    ));

    final outcome = await recorderService.requestMicrophonePermission();
    if (isClosed) return;

    if (outcome == MicPermissionOutcome.permanentlyDenied) {
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.permissionPermanentlyDenied,
        errorMessage:
            'Quyền sử dụng micro đã bị từ chối vĩnh viễn. Vui lòng bật quyền Micro trong Cài đặt ứng dụng.',
        errorCode: 'MIC_PERMISSION_PERMANENTLY_DENIED',
      ));
      return;
    }

    if (outcome == MicPermissionOutcome.denied) {
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.permissionDenied,
        errorMessage:
            'Bạn cần cấp quyền sử dụng micro để ghi âm và đánh giá phát âm.',
        errorCode: 'MIC_PERMISSION_DENIED',
      ));
      return;
    }

    try {
      await recorderService.startRecording();
      if (isClosed) {
        await recorderService.cancelRecording();
        return;
      }

      _startRecordingTimer();
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.recording,
        elapsedMs: 0,
      ));
    } catch (e) {
      await recorderService.cancelRecording();
      if (isClosed) return;
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.error,
        errorMessage: 'Không thể khởi động micro: $e',
        errorCode: 'RECORDER_START_FAILED',
      ));
    }
  }

  void _startRecordingTimer() {
    _recordingTimer?.cancel();
    final maxMs = state.maxDurationSeconds * 1000;
    final startedAt = DateTime.now();

    _recordingTimer = Timer.periodic(const Duration(milliseconds: 100), (t) {
      if (isClosed) {
        t.cancel();
        return;
      }
      final elapsed = DateTime.now().difference(startedAt).inMilliseconds;
      if (elapsed >= maxMs) {
        t.cancel();
        emit(state.copyWith(elapsedMs: maxMs));
        stopRecording();
      } else {
        emit(state.copyWith(elapsedMs: elapsed));
      }
    });
  }

  Future<void> stopRecording() async {
    if (_isStopping ||
        state.practiceStatus != PronunciationPracticeStatus.recording) {
      return;
    }
    _isStopping = true;
    _recordingTimer?.cancel();
    _recordingTimer = null;

    try {
      final clip = await recorderService.stopRecording();
      if (isClosed) {
        await recorderService.deleteClip(clip.filePath);
        return;
      }
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.recorded,
        recordedClip: clip,
        idempotencyKey: _generateIdempotencyKey(),
        elapsedMs: clip.durationMs,
        clearErrorMessage: true,
        clearErrorCode: true,
        clearErrorStatusCode: true,
      ));
    } on RecorderValidationException catch (e) {
      if (isClosed) return;
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.error,
        clearRecordedClip: true,
        errorMessage: e.message,
        errorCode: e.code,
      ));
    } catch (e) {
      if (isClosed) return;
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.error,
        clearRecordedClip: true,
        errorMessage: 'Không thể hoàn tất ghi âm: $e',
        errorCode: 'RECORDER_STOP_FAILED',
      ));
    } finally {
      _isStopping = false;
    }
  }

  Future<void> cancelRecording() async {
    _recordingTimer?.cancel();
    _recordingTimer = null;
    await recorderService.cancelRecording();
    if (isClosed) return;
    emit(state.copyWith(
      practiceStatus: state.assessment != null
          ? PronunciationPracticeStatus.result
          : PronunciationPracticeStatus.idle,
      elapsedMs: 0,
      clearRecordedClip: true,
      clearErrorMessage: true,
      clearErrorCode: true,
      clearErrorStatusCode: true,
    ));
  }

  Future<void> togglePlayRecording() async {
    final clip = state.recordedClip;
    if (clip == null) return;

    if (state.isPlayingRecording) {
      await audioPlayerService.stop();
      if (!isClosed) emit(state.copyWith(isPlayingRecording: false));
      return;
    }

    try {
      emit(state.copyWith(isPlayingRecording: true));
      await audioPlayerService.playFile(
        clip.filePath,
        onComplete: () {
          if (!isClosed) {
            emit(state.copyWith(isPlayingRecording: false));
          }
        },
      );
    } catch (e) {
      if (!isClosed) {
        emit(state.copyWith(
          isPlayingRecording: false,
          errorMessage: 'Không thể phát lại bản ghi: $e',
        ));
      }
    }
  }

  Future<void> submitAssessment() async {
    final clip = state.recordedClip;
    if (clip == null || _isSubmitting) return;
    if (!state.isSupportedEnglish || !state.isConfigured) return;

    final fileCheck = await WavAudioValidator.validateFile(clip.filePath);
    if (!fileCheck.isValid) {
      await _deletePreviousClip();
      if (isClosed) return;
      emit(state.copyWith(
        practiceStatus: PronunciationPracticeStatus.error,
        clearRecordedClip: true,
        errorMessage: fileCheck.errorMessage ??
            'Bản ghi âm không hợp lệ. Vui lòng ghi âm lại.',
        errorCode: fileCheck.errorCode,
      ));
      return;
    }

    _isSubmitting = true;
    await audioPlayerService.stop();
    if (isClosed) {
      _isSubmitting = false;
      return;
    }

    final activeKey = state.idempotencyKey.isNotEmpty
        ? state.idempotencyKey
        : _generateIdempotencyKey();

    emit(state.copyWith(
      practiceStatus: PronunciationPracticeStatus.submitting,
      idempotencyKey: activeKey,
      isPlayingRecording: false,
      clearErrorMessage: true,
      clearErrorCode: true,
      clearErrorStatusCode: true,
    ));

    try {
      final result = await remoteDataSource.assessPronunciation(
        cardId: state.vocab.cardId,
        word: state.vocab.word,
        vocabId: state.vocab.id > 0 ? state.vocab.id : null,
        accent: state.accent,
        audioFilePath: clip.filePath,
        idempotencyKey: activeKey,
      );

      if (isClosed) return;

      if (result is ApiSuccess<NormalizedPronunciationAssessmentModel>) {
        final data = result.data;
        var nextHistory = state.attemptHistory;

        if (data.assessmentStatus == PronunciationAssessmentStatus.assessed &&
            data.overallScore != null) {
          final weakPhonemes = data.phonemeResults
              .where(
                (p) =>
                    p.errorType == 'Mispronunciation' ||
                    p.errorType == 'Omission' ||
                    (p.accuracyScore != null && p.accuracyScore! < 65),
              )
              .map((p) => p.symbol)
              .toList();

          final now = DateTime.now();
          final timeStr =
              '${now.hour.toString().padLeft(2, '0')}:${now.minute.toString().padLeft(2, '0')}:${now.second.toString().padLeft(2, '0')}';

          nextHistory = [
            PronunciationSessionAttempt(
              id: _generateIdempotencyKey(),
              attemptedAt: timeStr,
              accent: data.accent,
              overallScore: data.overallScore!,
              accuracyScore: data.accuracyScore,
              completenessScore: data.completenessScore,
              bandLabel: data.scoreBand?.label ?? 'Đã chấm',
              weakPhonemes: weakPhonemes,
            ),
            ...state.attemptHistory.take(9),
          ];
        }

        // Xóa tệp WAV tạm sau khi gửi đánh giá thành công để không lưu audio thô
        await recorderService.deleteClip(clip.filePath);

        if (isClosed) return;
        emit(state.copyWith(
          practiceStatus: PronunciationPracticeStatus.result,
          clearRecordedClip: true,
          assessment: data,
          attemptHistory: nextHistory,
          clearErrorMessage: true,
          clearErrorCode: true,
          clearErrorStatusCode: true,
        ));
      } else if (result is ApiFailure<NormalizedPronunciationAssessmentModel>) {
        emit(state.copyWith(
          practiceStatus: PronunciationPracticeStatus.error,
          errorMessage: _formatHttpFailure(
            result,
            fallback: 'Không thể hoàn tất đánh giá phát âm. Vui lòng thử lại.',
          ),
          errorCode: result.code,
          errorStatusCode: result.statusCode,
        ));
      }
    } finally {
      _isSubmitting = false;
    }
  }

  Future<bool> openAppSettings() {
    return recorderService.openSettings();
  }

  Future<void> _deletePreviousClip() async {
    final prevPath = state.recordedClip?.filePath;
    if (prevPath != null) {
      await recorderService.deleteClip(prevPath);
    }
  }

  @override
  Future<void> close() async {
    _recordingTimer?.cancel();
    _recordingTimer = null;
    await _deletePreviousClip();
    await audioPlayerService.dispose();
    await recorderService.dispose();
    return super.close();
  }
}
