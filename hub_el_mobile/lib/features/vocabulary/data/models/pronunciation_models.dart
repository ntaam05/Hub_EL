import 'package:equatable/equatable.dart';

enum PronunciationLanguageSupportStatus {
  supported,
  unsupportedLanguage,
  unknownLanguage;

  static PronunciationLanguageSupportStatus fromApi(String? value) {
    switch (value?.trim()) {
      case 'supported':
        return PronunciationLanguageSupportStatus.supported;
      case 'unsupported_language':
        return PronunciationLanguageSupportStatus.unsupportedLanguage;
      case 'unknown_language':
      default:
        return PronunciationLanguageSupportStatus.unknownLanguage;
    }
  }
}

enum PronunciationAssessmentStatus {
  assessed,
  unconfigured,
  noSpeech,
  providerError,
  timeout,
  unsupportedLanguage,
  unknownLanguage;

  static PronunciationAssessmentStatus fromApi(String? value) {
    switch (value?.trim()) {
      case 'assessed':
        return PronunciationAssessmentStatus.assessed;
      case 'unconfigured':
        return PronunciationAssessmentStatus.unconfigured;
      case 'no_speech':
        return PronunciationAssessmentStatus.noSpeech;
      case 'timeout':
        return PronunciationAssessmentStatus.timeout;
      case 'unsupported_language':
        return PronunciationAssessmentStatus.unsupportedLanguage;
      case 'unknown_language':
        return PronunciationAssessmentStatus.unknownLanguage;
      case 'provider_error':
      default:
        return PronunciationAssessmentStatus.providerError;
    }
  }
}

const String kPronunciationUnsupportedLanguageMessage =
    'Ngôn ngữ này hiện chưa được hỗ trợ đánh giá phát âm.';
const String kPronunciationUnknownLanguageMessage =
    'Chưa xác định được ngôn ngữ của từ vựng này nên hệ thống không thể đánh giá phát âm.';

final RegExp _vietnameseDiacriticRegex = RegExp(
  r'[ăâđêôơưáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]',
  caseSensitive: false,
);

final RegExp _nonEnglishScriptRegex = RegExp(
  r'[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]',
);

bool isEnglishLanguageLabel(String? language) {
  if (language == null) return false;
  final normalized = language.trim().toLowerCase();
  if (normalized.isEmpty) return false;
  return normalized == 'tiếng anh' ||
      normalized == 'tieng anh' ||
      normalized == 'english' ||
      normalized == 'en' ||
      normalized == 'en-us' ||
      normalized == 'en-gb' ||
      normalized == 'en_us' ||
      normalized == 'en_gb';
}

bool isEnglishPracticeWord(String? word) {
  if (word == null) return false;
  final trimmed = word.trim();
  if (trimmed.isEmpty || trimmed.length > 80) return false;
  if (_nonEnglishScriptRegex.hasMatch(trimmed)) return false;
  if (_vietnameseDiacriticRegex.hasMatch(trimmed)) return false;
  if (!RegExp(r'[A-Za-z]').hasMatch(trimmed)) return false;
  return RegExp(r"^[A-Za-z0-9][A-Za-z0-9\s'’-]*$").hasMatch(trimmed);
}

/// Phân loại ngôn ngữ thuần phía client dựa trên metadata `language` thô của từ vựng.
/// Tuyệt đối không mặc định giá trị null/rỗng thành Tiếng Anh.
PronunciationLanguageSupportStatus classifyVocabularyLanguageLocal(
  String? language,
  String? word,
) {
  final normalized = (language ?? '').trim().toLowerCase();
  if (normalized.isEmpty ||
      normalized == 'unknown' ||
      normalized == 'chưa xác định' ||
      normalized == 'chua xac dinh' ||
      normalized == 'n/a' ||
      normalized == 'none') {
    return PronunciationLanguageSupportStatus.unknownLanguage;
  }
  if (isEnglishLanguageLabel(language)) {
    if (word != null && word.trim().isNotEmpty && !isEnglishPracticeWord(word)) {
      return PronunciationLanguageSupportStatus.unsupportedLanguage;
    }
    return PronunciationLanguageSupportStatus.supported;
  }
  return PronunciationLanguageSupportStatus.unsupportedLanguage;
}

int? _parseNullableInt(dynamic value) {
  if (value == null) return null;
  if (value is int) return value;
  if (value is num) return value.round();
  return int.tryParse(value.toString());
}

List<String> _parseStringList(dynamic value) {
  if (value is! List) return const [];
  return value
      .map((e) => e?.toString().trim() ?? '')
      .where((s) => s.isNotEmpty)
      .toList();
}

class PronunciationCapabilitiesModel extends Equatable {
  final String providerName;
  final bool configured;
  final String statusMessage;
  final List<String> supportedAccents;
  final bool supportsPhonemeAssessment;
  final bool supportsSyllableAssessment;
  final bool supportsStressAssessment;
  final bool supportsReferenceAudio;
  final bool supportsFluencyForSingleWord;
  final bool supportsProsodyForSingleWord;
  final int maxAudioBytes;
  final int maxDurationSeconds;
  final List<String> acceptedAudioFormats;

  const PronunciationCapabilitiesModel({
    required this.providerName,
    required this.configured,
    required this.statusMessage,
    required this.supportedAccents,
    required this.supportsPhonemeAssessment,
    required this.supportsSyllableAssessment,
    required this.supportsStressAssessment,
    required this.supportsReferenceAudio,
    required this.supportsFluencyForSingleWord,
    required this.supportsProsodyForSingleWord,
    required this.maxAudioBytes,
    required this.maxDurationSeconds,
    required this.acceptedAudioFormats,
  });

  factory PronunciationCapabilitiesModel.fromJson(Map<String, dynamic> json) {
    final accents = _parseStringList(json['supportedAccents']);
    return PronunciationCapabilitiesModel(
      providerName: json['providerName']?.toString() ?? 'unknown',
      configured: json['configured'] == true,
      statusMessage: json['statusMessage']?.toString() ?? '',
      supportedAccents: accents.isNotEmpty ? accents : const ['en-US', 'en-GB'],
      supportsPhonemeAssessment: json['supportsPhonemeAssessment'] == true,
      supportsSyllableAssessment: json['supportsSyllableAssessment'] == true,
      supportsStressAssessment: json['supportsStressAssessment'] == true,
      supportsReferenceAudio: json['supportsReferenceAudio'] == true,
      supportsFluencyForSingleWord: json['supportsFluencyForSingleWord'] == true,
      supportsProsodyForSingleWord: json['supportsProsodyForSingleWord'] == true,
      maxAudioBytes: _parseNullableInt(json['maxAudioBytes']) ?? (2 * 1024 * 1024),
      maxDurationSeconds: _parseNullableInt(json['maxDurationSeconds']) ?? 10,
      acceptedAudioFormats: _parseStringList(json['acceptedAudioFormats']),
    );
  }

  @override
  List<Object?> get props => [
        providerName,
        configured,
        statusMessage,
        supportedAccents,
        supportsPhonemeAssessment,
        supportsSyllableAssessment,
        supportsStressAssessment,
        supportsReferenceAudio,
        supportsFluencyForSingleWord,
        supportsProsodyForSingleWord,
        maxAudioBytes,
        maxDurationSeconds,
        acceptedAudioFormats,
      ];
}

class VocabularyPronunciationMetadataModel extends Equatable {
  final int vocabId;
  final int cardId;
  final String cardTitle;
  final String word;
  final String meaning;
  final String? pos;
  final String? language;
  final bool isEnglishEligible;
  final PronunciationLanguageSupportStatus languageSupportStatus;
  final String? languageSupportMessage;
  final String? contextSentence;
  final String? readingSnippet;
  final String? ipa;
  final bool ipaAvailable;
  final String ipaSource;
  final List<String>? syllables;
  final int? primaryStressIndex;
  final String? rawPhoneticHint;
  final PronunciationCapabilitiesModel capabilities;

  const VocabularyPronunciationMetadataModel({
    required this.vocabId,
    required this.cardId,
    required this.cardTitle,
    required this.word,
    required this.meaning,
    this.pos,
    this.language,
    required this.isEnglishEligible,
    required this.languageSupportStatus,
    this.languageSupportMessage,
    this.contextSentence,
    this.readingSnippet,
    this.ipa,
    required this.ipaAvailable,
    required this.ipaSource,
    this.syllables,
    this.primaryStressIndex,
    this.rawPhoneticHint,
    required this.capabilities,
  });

  factory VocabularyPronunciationMetadataModel.fromJson(
      Map<String, dynamic> json) {
    final rawSyllables = json['syllables'];
    final parsedSyllables =
        rawSyllables is List ? _parseStringList(rawSyllables) : null;
    final capsJson = json['capabilities'] is Map<String, dynamic>
        ? json['capabilities'] as Map<String, dynamic>
        : <String, dynamic>{};

    return VocabularyPronunciationMetadataModel(
      vocabId: _parseNullableInt(json['vocabId']) ?? 0,
      cardId: _parseNullableInt(json['cardId']) ?? 0,
      cardTitle: json['cardTitle']?.toString() ?? '',
      word: json['word']?.toString() ?? '',
      meaning: json['meaning']?.toString() ?? '',
      pos: json['pos']?.toString(),
      language: json['language']?.toString(),
      isEnglishEligible: json['isEnglishEligible'] == true,
      languageSupportStatus: PronunciationLanguageSupportStatus.fromApi(
        json['languageSupportStatus']?.toString(),
      ),
      languageSupportMessage: json['languageSupportMessage']?.toString(),
      contextSentence: json['contextSentence']?.toString(),
      readingSnippet: json['readingSnippet']?.toString(),
      ipa: json['ipa']?.toString(),
      ipaAvailable: json['ipaAvailable'] == true,
      ipaSource: json['ipaSource']?.toString() ?? 'none',
      syllables: (parsedSyllables != null && parsedSyllables.isNotEmpty)
          ? parsedSyllables
          : null,
      primaryStressIndex: _parseNullableInt(json['primaryStressIndex']),
      rawPhoneticHint: json['rawPhoneticHint']?.toString(),
      capabilities: PronunciationCapabilitiesModel.fromJson(capsJson),
    );
  }

  @override
  List<Object?> get props => [
        vocabId,
        cardId,
        cardTitle,
        word,
        meaning,
        pos,
        language,
        isEnglishEligible,
        languageSupportStatus,
        languageSupportMessage,
        contextSentence,
        readingSnippet,
        ipa,
        ipaAvailable,
        ipaSource,
        syllables,
        primaryStressIndex,
        rawPhoneticHint,
        capabilities,
      ];
}

class PronunciationScoreBandModel extends Equatable {
  final String key;
  final String label;
  final int minScore;
  final int maxScore;

  const PronunciationScoreBandModel({
    required this.key,
    required this.label,
    required this.minScore,
    required this.maxScore,
  });

  factory PronunciationScoreBandModel.fromJson(Map<String, dynamic> json) {
    return PronunciationScoreBandModel(
      key: json['key']?.toString() ?? '',
      label: json['label']?.toString() ?? '',
      minScore: _parseNullableInt(json['minScore']) ?? 0,
      maxScore: _parseNullableInt(json['maxScore']) ?? 100,
    );
  }

  @override
  List<Object?> get props => [key, label, minScore, maxScore];
}

class PhonemeAlternativeModel extends Equatable {
  final String symbol;
  final int score;

  const PhonemeAlternativeModel({
    required this.symbol,
    required this.score,
  });

  factory PhonemeAlternativeModel.fromJson(Map<String, dynamic> json) {
    return PhonemeAlternativeModel(
      symbol: json['symbol']?.toString() ?? '',
      score: _parseNullableInt(json['score']) ?? 0,
    );
  }

  @override
  List<Object?> get props => [symbol, score];
}

class PhonemeAssessmentModel extends Equatable {
  final String symbol;
  final int? accuracyScore;
  final String errorType;
  final String? expectedSymbol;
  final List<PhonemeAlternativeModel> nBestAlternatives;
  final bool isUncertain;

  const PhonemeAssessmentModel({
    required this.symbol,
    this.accuracyScore,
    required this.errorType,
    this.expectedSymbol,
    this.nBestAlternatives = const [],
    this.isUncertain = false,
  });

  factory PhonemeAssessmentModel.fromJson(Map<String, dynamic> json) {
    final altsRaw = json['nBestAlternatives'];
    final alts = altsRaw is List
        ? altsRaw
            .whereType<Map<String, dynamic>>()
            .map(PhonemeAlternativeModel.fromJson)
            .toList()
        : const <PhonemeAlternativeModel>[];

    return PhonemeAssessmentModel(
      symbol: json['symbol']?.toString() ?? '',
      accuracyScore: _parseNullableInt(json['accuracyScore']),
      errorType: json['errorType']?.toString() ?? 'None',
      expectedSymbol: json['expectedSymbol']?.toString(),
      nBestAlternatives: alts,
      isUncertain: json['isUncertain'] == true,
    );
  }

  @override
  List<Object?> get props => [
        symbol,
        accuracyScore,
        errorType,
        expectedSymbol,
        nBestAlternatives,
        isUncertain,
      ];
}

class SyllableAssessmentModel extends Equatable {
  final String syllable;
  final String? grapheme;
  final int? accuracyScore;

  const SyllableAssessmentModel({
    required this.syllable,
    this.grapheme,
    this.accuracyScore,
  });

  factory SyllableAssessmentModel.fromJson(Map<String, dynamic> json) {
    return SyllableAssessmentModel(
      syllable: json['syllable']?.toString() ?? '',
      grapheme: json['grapheme']?.toString(),
      accuracyScore: _parseNullableInt(json['accuracyScore']),
    );
  }

  @override
  List<Object?> get props => [syllable, grapheme, accuracyScore];
}

class WordAssessmentModel extends Equatable {
  final String word;
  final int? accuracyScore;
  final String errorType;
  final List<PhonemeAssessmentModel> phonemes;
  final List<SyllableAssessmentModel>? syllables;

  const WordAssessmentModel({
    required this.word,
    this.accuracyScore,
    required this.errorType,
    this.phonemes = const [],
    this.syllables,
  });

  factory WordAssessmentModel.fromJson(Map<String, dynamic> json) {
    final phonemesRaw = json['phonemes'];
    final phonemes = phonemesRaw is List
        ? phonemesRaw
            .whereType<Map<String, dynamic>>()
            .map(PhonemeAssessmentModel.fromJson)
            .toList()
        : const <PhonemeAssessmentModel>[];

    final syllablesRaw = json['syllables'];
    final syllables = syllablesRaw is List
        ? syllablesRaw
            .whereType<Map<String, dynamic>>()
            .map(SyllableAssessmentModel.fromJson)
            .toList()
        : null;

    return WordAssessmentModel(
      word: json['word']?.toString() ?? '',
      accuracyScore: _parseNullableInt(json['accuracyScore']),
      errorType: json['errorType']?.toString() ?? 'None',
      phonemes: phonemes,
      syllables: syllables,
    );
  }

  @override
  List<Object?> get props => [word, accuracyScore, errorType, phonemes, syllables];
}

class PronunciationPhonemeTipModel extends Equatable {
  final String symbol;
  final String status;
  final String message;

  const PronunciationPhonemeTipModel({
    required this.symbol,
    required this.status,
    required this.message,
  });

  factory PronunciationPhonemeTipModel.fromJson(Map<String, dynamic> json) {
    return PronunciationPhonemeTipModel(
      symbol: json['symbol']?.toString() ?? '',
      status: json['status']?.toString() ?? 'uncertain',
      message: json['message']?.toString() ?? '',
    );
  }

  @override
  List<Object?> get props => [symbol, status, message];
}

class PronunciationFeedbackSummaryModel extends Equatable {
  final String headline;
  final String summary;
  final String? syllableNote;
  final String? stressNote;
  final List<PronunciationPhonemeTipModel> phonemeTips;
  final List<String> nextAttemptTips;

  const PronunciationFeedbackSummaryModel({
    required this.headline,
    required this.summary,
    this.syllableNote,
    this.stressNote,
    this.phonemeTips = const [],
    this.nextAttemptTips = const [],
  });

  factory PronunciationFeedbackSummaryModel.fromJson(
      Map<String, dynamic> json) {
    final tipsRaw = json['phonemeTips'];
    final phonemeTips = tipsRaw is List
        ? tipsRaw
            .whereType<Map<String, dynamic>>()
            .map(PronunciationPhonemeTipModel.fromJson)
            .toList()
        : const <PronunciationPhonemeTipModel>[];

    return PronunciationFeedbackSummaryModel(
      headline: json['headline']?.toString() ?? '',
      summary: json['summary']?.toString() ?? '',
      syllableNote: json['syllableNote']?.toString(),
      stressNote: json['stressNote']?.toString(),
      phonemeTips: phonemeTips,
      nextAttemptTips: _parseStringList(json['nextAttemptTips']),
    );
  }

  @override
  List<Object?> get props => [
        headline,
        summary,
        syllableNote,
        stressNote,
        phonemeTips,
        nextAttemptTips,
      ];
}

class PronunciationProviderMetadataModel extends Equatable {
  final String provider;
  final bool configured;
  final int? latencyMs;
  final String? recognitionStatus;

  const PronunciationProviderMetadataModel({
    required this.provider,
    required this.configured,
    this.latencyMs,
    this.recognitionStatus,
  });

  factory PronunciationProviderMetadataModel.fromJson(
      Map<String, dynamic> json) {
    return PronunciationProviderMetadataModel(
      provider: json['provider']?.toString() ?? 'unknown',
      configured: json['configured'] == true,
      latencyMs: _parseNullableInt(json['latencyMs']),
      recognitionStatus: json['recognitionStatus']?.toString(),
    );
  }

  @override
  List<Object?> get props => [provider, configured, latencyMs, recognitionStatus];
}

class NormalizedPronunciationAssessmentModel extends Equatable {
  final PronunciationAssessmentStatus assessmentStatus;
  final int? overallScore;
  final int? accuracyScore;
  final int? completenessScore;
  final int? fluencyScore;
  final int? prosodyScore;
  final PronunciationScoreBandModel? scoreBand;
  final String? recognizedText;
  final String targetText;
  final String accent;
  final bool isSingleWord;
  final List<WordAssessmentModel> wordResults;
  final List<PhonemeAssessmentModel> phonemeResults;
  final List<SyllableAssessmentModel>? syllableResults;
  final PronunciationFeedbackSummaryModel feedback;
  final PronunciationProviderMetadataModel providerMetadata;

  const NormalizedPronunciationAssessmentModel({
    required this.assessmentStatus,
    this.overallScore,
    this.accuracyScore,
    this.completenessScore,
    this.fluencyScore,
    this.prosodyScore,
    this.scoreBand,
    this.recognizedText,
    required this.targetText,
    required this.accent,
    required this.isSingleWord,
    this.wordResults = const [],
    this.phonemeResults = const [],
    this.syllableResults,
    required this.feedback,
    required this.providerMetadata,
  });

  factory NormalizedPronunciationAssessmentModel.fromJson(
      Map<String, dynamic> json) {
    final wordsRaw = json['wordResults'];
    final wordResults = wordsRaw is List
        ? wordsRaw
            .whereType<Map<String, dynamic>>()
            .map(WordAssessmentModel.fromJson)
            .toList()
        : const <WordAssessmentModel>[];

    final phonemesRaw = json['phonemeResults'];
    final phonemeResults = phonemesRaw is List
        ? phonemesRaw
            .whereType<Map<String, dynamic>>()
            .map(PhonemeAssessmentModel.fromJson)
            .toList()
        : const <PhonemeAssessmentModel>[];

    final syllablesRaw = json['syllableResults'];
    final syllableResults = syllablesRaw is List
        ? syllablesRaw
            .whereType<Map<String, dynamic>>()
            .map(SyllableAssessmentModel.fromJson)
            .toList()
        : null;

    final bandJson = json['scoreBand'];
    final feedbackJson = json['feedback'];
    final providerJson = json['providerMetadata'];

    return NormalizedPronunciationAssessmentModel(
      assessmentStatus: PronunciationAssessmentStatus.fromApi(
        json['assessmentStatus']?.toString(),
      ),
      overallScore: _parseNullableInt(json['overallScore']),
      accuracyScore: _parseNullableInt(json['accuracyScore']),
      completenessScore: _parseNullableInt(json['completenessScore']),
      fluencyScore: _parseNullableInt(json['fluencyScore']),
      prosodyScore: _parseNullableInt(json['prosodyScore']),
      scoreBand: bandJson is Map<String, dynamic>
          ? PronunciationScoreBandModel.fromJson(bandJson)
          : null,
      recognizedText: json['recognizedText']?.toString(),
      targetText: json['targetText']?.toString() ?? '',
      accent: json['accent']?.toString() ?? 'en-US',
      isSingleWord: json['isSingleWord'] != false,
      wordResults: wordResults,
      phonemeResults: phonemeResults,
      syllableResults: syllableResults,
      feedback: feedbackJson is Map<String, dynamic>
          ? PronunciationFeedbackSummaryModel.fromJson(feedbackJson)
          : const PronunciationFeedbackSummaryModel(headline: '', summary: ''),
      providerMetadata: providerJson is Map<String, dynamic>
          ? PronunciationProviderMetadataModel.fromJson(providerJson)
          : const PronunciationProviderMetadataModel(
              provider: 'unknown',
              configured: false,
            ),
    );
  }

  @override
  List<Object?> get props => [
        assessmentStatus,
        overallScore,
        accuracyScore,
        completenessScore,
        fluencyScore,
        prosodyScore,
        scoreBand,
        recognizedText,
        targetText,
        accent,
        isSingleWord,
        wordResults,
        phonemeResults,
        syllableResults,
        feedback,
        providerMetadata,
      ];
}

class PronunciationSessionAttempt extends Equatable {
  final String id;
  final String attemptedAt;
  final String accent;
  final int overallScore;
  final int? accuracyScore;
  final int? completenessScore;
  final String bandLabel;
  final List<String> weakPhonemes;

  const PronunciationSessionAttempt({
    required this.id,
    required this.attemptedAt,
    required this.accent,
    required this.overallScore,
    this.accuracyScore,
    this.completenessScore,
    required this.bandLabel,
    this.weakPhonemes = const [],
  });

  @override
  List<Object?> get props => [
        id,
        attemptedAt,
        accent,
        overallScore,
        accuracyScore,
        completenessScore,
        bandLabel,
        weakPhonemes,
      ];
}
