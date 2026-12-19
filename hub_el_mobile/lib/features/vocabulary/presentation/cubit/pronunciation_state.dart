import 'package:equatable/equatable.dart';
import '../../data/models/pronunciation_models.dart';
import '../../domain/entities/vocabulary_entities.dart';
import '../services/pronunciation_recorder_service.dart';

enum PronunciationPracticeStatus {
  idle,
  requestingPermission,
  permissionDenied,
  permissionPermanentlyDenied,
  recording,
  recorded,
  submitting,
  result,
  error,
}

class PronunciationAttemptComparison extends Equatable {
  final int latestScore;
  final int previousScore;
  final int delta;
  final List<String> recurringWeakPhonemes;

  const PronunciationAttemptComparison({
    required this.latestScore,
    required this.previousScore,
    required this.delta,
    this.recurringWeakPhonemes = const [],
  });

  @override
  List<Object?> get props => [
        latestScore,
        previousScore,
        delta,
        recurringWeakPhonemes,
      ];
}

class PronunciationState extends Equatable {
  final VocabularyItemEntity vocab;
  final bool isLoadingMetadata;
  final VocabularyPronunciationMetadataModel? metadata;
  final String? metadataError;
  final int? metadataErrorStatusCode;
  final String accent;
  final PronunciationPracticeStatus practiceStatus;
  final int elapsedMs;
  final RecordedWavClip? recordedClip;
  final String idempotencyKey;
  final NormalizedPronunciationAssessmentModel? assessment;
  final String? errorMessage;
  final String? errorCode;
  final int? errorStatusCode;
  final bool isLoadingReferenceAudio;
  final String? referenceAudioNote;
  final bool isPlayingRecording;
  final List<PronunciationSessionAttempt> attemptHistory;

  const PronunciationState({
    required this.vocab,
    this.isLoadingMetadata = true,
    this.metadata,
    this.metadataError,
    this.metadataErrorStatusCode,
    this.accent = 'en-US',
    this.practiceStatus = PronunciationPracticeStatus.idle,
    this.elapsedMs = 0,
    this.recordedClip,
    this.idempotencyKey = '',
    this.assessment,
    this.errorMessage,
    this.errorCode,
    this.errorStatusCode,
    this.isLoadingReferenceAudio = false,
    this.referenceAudioNote,
    this.isPlayingRecording = false,
    this.attemptHistory = const [],
  });

  PronunciationLanguageSupportStatus get effectiveLanguageSupportStatus {
    if (metadata != null) {
      return metadata!.languageSupportStatus;
    }
    return classifyVocabularyLanguageLocal(vocab.language, vocab.word);
  }

  bool get isSupportedEnglish =>
      effectiveLanguageSupportStatus ==
      PronunciationLanguageSupportStatus.supported;

  String get effectiveLanguageSupportMessage {
    if (metadata?.languageSupportMessage != null &&
        metadata!.languageSupportMessage!.trim().isNotEmpty) {
      return metadata!.languageSupportMessage!;
    }
    if (effectiveLanguageSupportStatus ==
        PronunciationLanguageSupportStatus.unknownLanguage) {
      return kPronunciationUnknownLanguageMessage;
    }
    return kPronunciationUnsupportedLanguageMessage;
  }

  bool get isConfigured => metadata?.capabilities.configured ?? false;

  int get maxDurationSeconds {
    final capMax = metadata?.capabilities.maxDurationSeconds ?? 8;
    return capMax < 8 ? capMax : 8;
  }

  String? get effectiveContext {
    final snippet = metadata?.readingSnippet?.trim();
    if (snippet != null && snippet.isNotEmpty) return snippet;
    final ctx = metadata?.contextSentence?.trim();
    if (ctx != null && ctx.isNotEmpty) return ctx;
    return null;
  }

  PronunciationAttemptComparison? get attemptComparison {
    if (attemptHistory.length < 2) return null;
    final latest = attemptHistory[0];
    final previous = attemptHistory[1];
    final delta = latest.overallScore - previous.overallScore;

    final counts = <String, int>{};
    for (final item in attemptHistory) {
      for (final sym in item.weakPhonemes.toSet()) {
        counts[sym] = (counts[sym] ?? 0) + 1;
      }
    }
    final recurring = counts.entries
        .where((e) => e.value >= 2)
        .map((e) => e.key)
        .toList();

    return PronunciationAttemptComparison(
      latestScore: latest.overallScore,
      previousScore: previous.overallScore,
      delta: delta,
      recurringWeakPhonemes: recurring,
    );
  }

  PronunciationState copyWith({
    VocabularyItemEntity? vocab,
    bool? isLoadingMetadata,
    VocabularyPronunciationMetadataModel? metadata,
    bool clearMetadata = false,
    String? metadataError,
    bool clearMetadataError = false,
    int? metadataErrorStatusCode,
    bool clearMetadataErrorStatusCode = false,
    String? accent,
    PronunciationPracticeStatus? practiceStatus,
    int? elapsedMs,
    RecordedWavClip? recordedClip,
    bool clearRecordedClip = false,
    String? idempotencyKey,
    NormalizedPronunciationAssessmentModel? assessment,
    bool clearAssessment = false,
    String? errorMessage,
    bool clearErrorMessage = false,
    String? errorCode,
    bool clearErrorCode = false,
    int? errorStatusCode,
    bool clearErrorStatusCode = false,
    bool? isLoadingReferenceAudio,
    String? referenceAudioNote,
    bool clearReferenceAudioNote = false,
    bool? isPlayingRecording,
    List<PronunciationSessionAttempt>? attemptHistory,
  }) {
    return PronunciationState(
      vocab: vocab ?? this.vocab,
      isLoadingMetadata: isLoadingMetadata ?? this.isLoadingMetadata,
      metadata: clearMetadata ? null : (metadata ?? this.metadata),
      metadataError:
          clearMetadataError ? null : (metadataError ?? this.metadataError),
      metadataErrorStatusCode: clearMetadataErrorStatusCode
          ? null
          : (metadataErrorStatusCode ?? this.metadataErrorStatusCode),
      accent: accent ?? this.accent,
      practiceStatus: practiceStatus ?? this.practiceStatus,
      elapsedMs: elapsedMs ?? this.elapsedMs,
      recordedClip:
          clearRecordedClip ? null : (recordedClip ?? this.recordedClip),
      idempotencyKey: idempotencyKey ?? this.idempotencyKey,
      assessment: clearAssessment ? null : (assessment ?? this.assessment),
      errorMessage:
          clearErrorMessage ? null : (errorMessage ?? this.errorMessage),
      errorCode: clearErrorCode ? null : (errorCode ?? this.errorCode),
      errorStatusCode:
          clearErrorStatusCode ? null : (errorStatusCode ?? this.errorStatusCode),
      isLoadingReferenceAudio:
          isLoadingReferenceAudio ?? this.isLoadingReferenceAudio,
      referenceAudioNote: clearReferenceAudioNote
          ? null
          : (referenceAudioNote ?? this.referenceAudioNote),
      isPlayingRecording: isPlayingRecording ?? this.isPlayingRecording,
      attemptHistory: attemptHistory ?? this.attemptHistory,
    );
  }

  @override
  List<Object?> get props => [
        vocab,
        isLoadingMetadata,
        metadata,
        metadataError,
        metadataErrorStatusCode,
        accent,
        practiceStatus,
        elapsedMs,
        recordedClip,
        idempotencyKey,
        assessment,
        errorMessage,
        errorCode,
        errorStatusCode,
        isLoadingReferenceAudio,
        referenceAudioNote,
        isPlayingRecording,
        attemptHistory,
      ];
}
