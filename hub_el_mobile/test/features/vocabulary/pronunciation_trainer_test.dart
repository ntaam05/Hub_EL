import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/features/vocabulary/data/datasources/pronunciation_remote_data_source.dart';
import 'package:hub_el_mobile/features/vocabulary/data/models/pronunciation_models.dart';
import 'package:hub_el_mobile/features/vocabulary/domain/entities/vocabulary_entities.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/cubit/pronunciation_cubit.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/cubit/pronunciation_state.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/services/pronunciation_audio_player_service.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/services/pronunciation_recorder_service.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/services/wav_audio_validator.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/widgets/pronunciation_trainer_sheet.dart';
import 'package:hub_el_mobile/features/vocabulary/presentation/widgets/vocabulary_card.dart';

Uint8List buildTestWavBytes({
  int sampleRate = 16000,
  int durationMs = 600,
  int channels = 1,
  int bitsPerSample = 16,
  int amplitude = 6000,
}) {
  final sampleCount = (sampleRate * durationMs ~/ 1000) * channels;
  final bytesPerSample = bitsPerSample ~/ 8;
  final dataSize = sampleCount * bytesPerSample;
  final totalSize = 44 + dataSize;
  final buffer = Uint8List(totalSize);
  final bd = ByteData.sublistView(buffer);

  void writeAscii(int offset, String s) {
    for (int i = 0; i < s.length; i++) {
      buffer[offset + i] = s.codeUnitAt(i);
    }
  }

  writeAscii(0, 'RIFF');
  bd.setUint32(4, 36 + dataSize, Endian.little);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  bd.setUint32(16, 16, Endian.little);
  bd.setUint16(20, 1, Endian.little);
  bd.setUint16(22, channels, Endian.little);
  bd.setUint32(24, sampleRate, Endian.little);
  bd.setUint32(28, sampleRate * channels * bytesPerSample, Endian.little);
  bd.setUint16(32, channels * bytesPerSample, Endian.little);
  bd.setUint16(34, bitsPerSample, Endian.little);
  writeAscii(36, 'data');
  bd.setUint32(40, dataSize, Endian.little);

  if (bitsPerSample == 16) {
    for (int i = 0; i < sampleCount; i++) {
      final v = amplitude == 0
          ? 0
          : (amplitude * math.sin(2 * math.pi * 440 * i / sampleRate)).round();
      bd.setInt16(44 + i * 2, v, Endian.little);
    }
  }
  return buffer;
}

VocabularyPronunciationMetadataModel makeMetadata({
  required String word,
  String? language = 'Tiếng Anh',
  PronunciationLanguageSupportStatus supportStatus =
      PronunciationLanguageSupportStatus.supported,
  String? supportMsg,
  bool configured = true,
  bool supportsRefAudio = false,
}) {
  return VocabularyPronunciationMetadataModel(
    vocabId: 10,
    cardId: 44,
    cardTitle: 'Robert Bevan',
    word: word,
    meaning: 'bộ sưu tập',
    pos: 'N',
    language: language,
    isEnglishEligible:
        supportStatus == PronunciationLanguageSupportStatus.supported,
    languageSupportStatus: supportStatus,
    languageSupportMessage: supportMsg,
    contextSentence: 'A group of paintings.',
    readingSnippet: 'The collection includes modern paintings.',
    ipa: '/kəˈlekʃn/',
    ipaAvailable: true,
    ipaSource: 'vocabulary_record',
    syllables: const ['kə', 'ˈlek', 'ʃn'],
    primaryStressIndex: 1,
    capabilities: PronunciationCapabilitiesModel(
      providerName: configured ? 'pronunciada' : 'unconfigured',
      configured: configured,
      statusMessage: configured ? 'ready' : 'Chưa cấu hình',
      supportedAccents: const ['en-US', 'en-GB'],
      supportsPhonemeAssessment: configured,
      supportsSyllableAssessment: configured,
      supportsStressAssessment: configured,
      supportsReferenceAudio: supportsRefAudio,
      supportsFluencyForSingleWord: false,
      supportsProsodyForSingleWord: false,
      maxAudioBytes: 2 * 1024 * 1024,
      maxDurationSeconds: 10,
      acceptedAudioFormats: const ['audio/wav'],
    ),
  );
}

NormalizedPronunciationAssessmentModel makeAssessedResult({
  required int overallScore,
  String accent = 'en-US',
}) {
  return NormalizedPronunciationAssessmentModel(
    assessmentStatus: PronunciationAssessmentStatus.assessed,
    overallScore: overallScore,
    accuracyScore: overallScore - 1,
    completenessScore: 100,
    fluencyScore: null,
    prosodyScore: null,
    scoreBand: const PronunciationScoreBandModel(
      key: 'good',
      label: 'Tốt',
      minScore: 75,
      maxScore: 89,
    ),
    recognizedText: 'collection',
    targetText: 'collection',
    accent: accent,
    isSingleWord: true,
    wordResults: [
      WordAssessmentModel(
        word: 'collection',
        accuracyScore: overallScore,
        errorType: 'None',
        phonemes: const [],
      ),
    ],
    phonemeResults: const [
      PhonemeAssessmentModel(
        symbol: 'k',
        accuracyScore: 95,
        errorType: 'None',
      ),
      PhonemeAssessmentModel(
        symbol: 'θ',
        accuracyScore: 55,
        errorType: 'Mispronunciation',
      ),
    ],
    syllableResults: const [
      SyllableAssessmentModel(syllable: 'kə', grapheme: 'col', accuracyScore: 92),
    ],
    feedback: const PronunciationFeedbackSummaryModel(
      headline: 'Phát âm khá tốt',
      summary: 'Các âm chính rõ ràng.',
      nextAttemptTips: ['Nhấn rõ trọng âm thứ hai.'],
    ),
    providerMetadata: const PronunciationProviderMetadataModel(
      provider: 'pronunciada',
      configured: true,
      latencyMs: 140,
    ),
  );
}

class FakePronunciationRemoteDataSource
    implements IPronunciationRemoteDataSource {
  ApiResult<VocabularyPronunciationMetadataModel>? nextMeta;
  ApiResult<NormalizedPronunciationAssessmentModel>? nextAssess;
  ApiResult<ReferenceAudioBytesResult>? nextRefAudio;
  int assessCalls = 0;
  final List<String> sentIdempotencyKeys = [];
  final List<String> sentAccents = [];

  @override
  Future<ApiResult<VocabularyPronunciationMetadataModel>> getMetadata({
    required int cardId,
    required String word,
    int? vocabId,
  }) async {
    return nextMeta ?? ApiSuccess(makeMetadata(word: word));
  }

  @override
  Future<ApiResult<NormalizedPronunciationAssessmentModel>> assessPronunciation({
    required int cardId,
    required String word,
    int? vocabId,
    required String accent,
    required String audioFilePath,
    required String idempotencyKey,
  }) async {
    assessCalls++;
    sentIdempotencyKeys.add(idempotencyKey);
    sentAccents.add(accent);
    return nextAssess ?? ApiSuccess(makeAssessedResult(overallScore: 85, accent: accent));
  }

  @override
  Future<ApiResult<ReferenceAudioBytesResult>> getReferenceAudio({
    required int cardId,
    required String word,
    int? vocabId,
    required String accent,
  }) async {
    return nextRefAudio ??
        const ApiFailure(message: 'Not supported', statusCode: 501);
  }
}

class FakeRecorderService implements IPronunciationRecorderService {
  MicPermissionOutcome permissionOutcome = MicPermissionOutcome.granted;
  bool openSettingsCalled = false;
  int cancelCalls = 0;
  final List<String> deletedPaths = [];
  Uint8List nextWavBytes = buildTestWavBytes();
  Directory? tempDir;

  Future<Directory> _ensureDir() async {
    tempDir ??= await Directory.systemTemp.createTemp('hubel_pron_test_');
    return tempDir!;
  }

  String? _currentPath;

  @override
  Future<MicPermissionOutcome> requestMicrophonePermission() async =>
      permissionOutcome;

  @override
  Future<bool> openSettings() async {
    openSettingsCalled = true;
    return true;
  }

  @override
  Future<void> startRecording() async {
    final dir = await _ensureDir();
    _currentPath =
        '${dir.path}${Platform.pathSeparator}rec_${DateTime.now().microsecondsSinceEpoch}.wav';
    await File(_currentPath!).writeAsBytes(nextWavBytes, flush: true);
  }

  @override
  Future<RecordedWavClip> stopRecording() async {
    final path = _currentPath ?? '';
    _currentPath = null;
    final val = await WavAudioValidator.validateFile(path);
    if (!val.isValid) {
      await deleteClip(path);
      throw RecorderValidationException(
        val.errorCode ?? 'INVALID',
        val.errorMessage ?? 'Invalid WAV',
      );
    }
    return RecordedWavClip(
      filePath: path,
      durationMs: val.durationMs,
      sampleRate: val.sampleRate,
      channels: val.channels,
      bitsPerSample: val.bitsPerSample,
      byteLength: val.byteLength,
    );
  }

  @override
  Future<void> cancelRecording() async {
    cancelCalls++;
    if (_currentPath != null) {
      await deleteClip(_currentPath);
      _currentPath = null;
    }
  }

  @override
  Future<void> deleteClip(String? filePath) async {
    if (filePath == null || filePath.isEmpty) return;
    deletedPaths.add(filePath);
    final f = File(filePath);
    if (await f.exists()) {
      await f.delete();
    }
  }

  @override
  Future<void> dispose() async {
    await cancelRecording();
    if (tempDir != null && await tempDir!.exists()) {
      await tempDir!.delete(recursive: true);
    }
  }
}

class FakeAudioPlayerService implements IPronunciationAudioPlayerService {
  int speakCalls = 0;
  int playBytesCalls = 0;
  int playFileCalls = 0;
  String? lastTtsAccent;
  bool shouldFailPlayBytes = false;

  @override
  Future<void> playBytes(
    Uint8List bytes, {
    String? mimeType,
    VoidCallback? onComplete,
  }) async {
    if (shouldFailPlayBytes) throw Exception('Decode error');
    playBytesCalls++;
  }

  @override
  Future<void> playFile(String filePath, {VoidCallback? onComplete}) async {
    playFileCalls++;
  }

  @override
  Future<bool> speakTts(String text, {String languageCode = 'en-US'}) async {
    speakCalls++;
    lastTtsAccent = languageCode;
    return true;
  }

  @override
  Future<void> stop() async {}

  @override
  Future<void> dispose() async {}
}

void main() {
  const englishVocab = VocabularyItemEntity(
    id: 10,
    word: 'collection',
    meaning: 'bộ sưu tập',
    pos: 'N',
    language: 'Tiếng Anh',
    cardId: 44,
    cardTitle: 'Robert Bevan',
  );

  const frenchVocab = VocabularyItemEntity(
    id: 2002,
    word: 'campagne',
    meaning: 'vùng nông thôn',
    pos: 'N',
    language: 'Tiếng Pháp',
    cardId: 44,
    cardTitle: 'Robert Bevan',
  );

  const nullLangVocab = VocabularyItemEntity(
    id: 99,
    word: 'mystery',
    meaning: 'bí ẩn',
    language: null,
    cardId: 10,
    cardTitle: 'Unknown Card',
  );

  group('WavAudioValidator & Language Classification Tests', () {
    test('Valid 16kHz 16-bit mono WAV passes validation', () {
      final bytes = buildTestWavBytes(sampleRate: 16000, durationMs: 600);
      final res = WavAudioValidator.validateBytes(bytes);
      expect(res.isValid, isTrue);
      expect(res.sampleRate, equals(16000));
      expect(res.bitsPerSample, equals(16));
      expect(res.channels, equals(1));
      expect(res.durationMs, inInclusiveRange(590, 610));
    });

    test('Rejects empty, corrupt, short, long, oversized, and silent WAV', () {
      expect(WavAudioValidator.validateBytes(Uint8List(0)).errorCode,
          equals('EMPTY_AUDIO'));
      expect(
        WavAudioValidator.validateBytes(Uint8List.fromList([1, 2, 3])).errorCode,
        equals('INVALID_WAV_HEADER'),
      );
      expect(
        WavAudioValidator.validateBytes(
          Uint8List.fromList('NOTAWAVHEADER_123456789012345678901234567890'.codeUnits),
        ).errorCode,
        equals('UNSUPPORTED_AUDIO_FORMAT'),
      );
      expect(
        WavAudioValidator.validateBytes(buildTestWavBytes(durationMs: 100))
            .errorCode,
        equals('AUDIO_TOO_SHORT'),
      );
      expect(
        WavAudioValidator.validateBytes(buildTestWavBytes(durationMs: 10500))
            .errorCode,
        equals('AUDIO_TOO_LONG'),
      );
      expect(
        WavAudioValidator.validateBytes(buildTestWavBytes(amplitude: 0))
            .errorCode,
        equals('SILENT_AUDIO'),
      );
    });

    test('classifyVocabularyLanguageLocal never defaults null to English', () {
      expect(
        classifyVocabularyLanguageLocal('Tiếng Anh', 'collection'),
        equals(PronunciationLanguageSupportStatus.supported),
      );
      expect(
        classifyVocabularyLanguageLocal('Tiếng Nhật', '音楽'),
        equals(PronunciationLanguageSupportStatus.unsupportedLanguage),
      );
      expect(
        classifyVocabularyLanguageLocal('Tiếng Pháp', 'campagne'),
        equals(PronunciationLanguageSupportStatus.unsupportedLanguage),
      );
      expect(
        classifyVocabularyLanguageLocal(null, 'apple'),
        equals(PronunciationLanguageSupportStatus.unknownLanguage),
      );
      expect(
        classifyVocabularyLanguageLocal('', 'apple'),
        equals(PronunciationLanguageSupportStatus.unknownLanguage),
      );
    });

    test('DTO parses nullable fluencyScore & scoreBand without fabrication', () {
      final model = NormalizedPronunciationAssessmentModel.fromJson({
        'assessmentStatus': 'no_speech',
        'overallScore': null,
        'accuracyScore': null,
        'completenessScore': null,
        'fluencyScore': null,
        'scoreBand': null,
        'targetText': 'collection',
        'accent': 'en-US',
        'isSingleWord': true,
        'wordResults': [],
        'phonemeResults': [],
        'feedback': {
          'headline': 'Không nhận diện được giọng nói',
          'summary': 'Vui lòng nói rõ hơn.',
        },
        'providerMetadata': {
          'provider': 'pronunciada',
          'configured': true,
        },
      });
      expect(model.overallScore, isNull);
      expect(model.fluencyScore, isNull);
      expect(model.scoreBand, isNull);
      expect(model.assessmentStatus, equals(PronunciationAssessmentStatus.noSpeech));
    });
  });

  group('PronunciationCubit Flow & Error Tests', () {
    late FakePronunciationRemoteDataSource remote;
    late FakeRecorderService recorder;
    late FakeAudioPlayerService player;

    setUp(() {
      remote = FakePronunciationRemoteDataSource();
      recorder = FakeRecorderService();
      player = FakeAudioPlayerService();
    });

    tearDown(() async {
      await recorder.dispose();
    });

    test('Supported English: metadata, TTS/reference playback, WAV record, assess & retry history',
        () async {
      final cubit = PronunciationCubit(
        vocab: englishVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(cubit.close);

      await cubit.loadMetadata();
      expect(cubit.state.isSupportedEnglish, isTrue);
      expect(cubit.state.isConfigured, isTrue);

      cubit.setAccent('en-GB');
      await cubit.playReferenceAudio();
      expect(player.speakCalls, equals(1));
      expect(player.lastTtsAccent, equals('en-GB'));

      // Attempt 1 (score 78)
      remote.nextAssess = ApiSuccess(makeAssessedResult(overallScore: 78, accent: 'en-GB'));
      await cubit.startRecording();
      expect(cubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.recording));
      await cubit.stopRecording();
      expect(cubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.recorded));
      expect(cubit.state.recordedClip, isNotNull);
      await cubit.submitAssessment();

      expect(remote.assessCalls, equals(1));
      expect(remote.sentAccents.first, equals('en-GB'));
      expect(cubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.result));
      expect(cubit.state.assessment?.overallScore, equals(78));
      expect(cubit.state.recordedClip, isNull); // Temp clip deleted after upload
      expect(cubit.state.attemptHistory.length, equals(1));

      // Attempt 2 (score 91 -> improvement +13)
      remote.nextAssess = ApiSuccess(makeAssessedResult(overallScore: 91, accent: 'en-GB'));
      await cubit.startRecording();
      await cubit.stopRecording();
      await cubit.submitAssessment();

      expect(remote.assessCalls, equals(2));
      expect(remote.sentIdempotencyKeys[0] != remote.sentIdempotencyKeys[1], isTrue);
      expect(cubit.state.attemptHistory.length, equals(2));
      expect(cubit.state.attemptComparison?.delta, equals(13));
    });

    test('Unsupported & unknown languages block recording and upload', () async {
      final frCubit = PronunciationCubit(
        vocab: frenchVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(frCubit.close);

      remote.nextMeta = ApiSuccess(
        makeMetadata(
          word: 'campagne',
          language: 'Tiếng Pháp',
          supportStatus: PronunciationLanguageSupportStatus.unsupportedLanguage,
          supportMsg: kPronunciationUnsupportedLanguageMessage,
        ),
      );
      await frCubit.loadMetadata();
      expect(frCubit.state.isSupportedEnglish, isFalse);

      await frCubit.startRecording();
      expect(frCubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.idle));
      expect(remote.assessCalls, equals(0));

      final nullCubit = PronunciationCubit(
        vocab: nullLangVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(nullCubit.close);
      expect(
        nullCubit.state.effectiveLanguageSupportStatus,
        equals(PronunciationLanguageSupportStatus.unknownLanguage),
      );
    });

    test('Mic permission denied & permanently denied states', () async {
      final cubit = PronunciationCubit(
        vocab: englishVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(cubit.close);
      await cubit.loadMetadata();

      recorder.permissionOutcome = MicPermissionOutcome.denied;
      await cubit.startRecording();
      expect(cubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.permissionDenied));

      recorder.permissionOutcome = MicPermissionOutcome.permanentlyDenied;
      await cubit.startRecording();
      expect(cubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.permissionPermanentlyDenied));

      await cubit.openAppSettings();
      expect(recorder.openSettingsCalled, isTrue);
    });

    test('Too-short or silent recording is rejected locally before upload', () async {
      final cubit = PronunciationCubit(
        vocab: englishVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(cubit.close);
      await cubit.loadMetadata();

      recorder.nextWavBytes = buildTestWavBytes(durationMs: 100);
      await cubit.startRecording();
      await cubit.stopRecording();

      expect(cubit.state.practiceStatus,
          equals(PronunciationPracticeStatus.error));
      expect(cubit.state.errorCode, equals('AUDIO_TOO_SHORT'));
      expect(cubit.state.recordedClip, isNull);
      expect(remote.assessCalls, equals(0));
    });

    test('Surfaces HTTP 401, 403, 429, 503 and NO_INTERNET cleanly', () async {
      final cubit = PronunciationCubit(
        vocab: englishVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(cubit.close);
      await cubit.loadMetadata();

      await cubit.startRecording();
      await cubit.stopRecording();

      for (final err in const [
        ApiFailure<NormalizedPronunciationAssessmentModel>(
          message: 'Phiên đăng nhập đã hết hạn.',
          statusCode: 401,
          code: 'UNAUTHORIZED',
        ),
        ApiFailure<NormalizedPronunciationAssessmentModel>(
          message: 'Bạn không sở hữu thẻ bài.',
          statusCode: 403,
          code: 'FORBIDDEN',
        ),
        ApiFailure<NormalizedPronunciationAssessmentModel>(
          message: 'Quá nhanh',
          statusCode: 429,
          code: 'RATE_LIMIT_EXCEEDED',
        ),
        ApiFailure<NormalizedPronunciationAssessmentModel>(
          message: 'Dịch vụ tạm thời không khả dụng.',
          statusCode: 503,
          code: 'RATE_LIMIT_UNAVAILABLE',
        ),
        ApiFailure<NormalizedPronunciationAssessmentModel>(
          message: 'Không thể kết nối đến máy chủ.',
          code: 'NO_INTERNET',
        ),
      ]) {
        remote.nextAssess = err;
        await cubit.submitAssessment();
        expect(cubit.state.practiceStatus,
            equals(PronunciationPracticeStatus.error));
        expect(cubit.state.errorMessage, contains(err.message));
      }
    });
  });

  group('Pronunciation UI Widget Tests', () {
    testWidgets('VocabularyCard renders Luyện phát âm button when callback provided',
        (tester) async {
      bool tapped = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: VocabularyCard(
              item: englishVocab,
              onSpeak: () {},
              onTapCard: () {},
              onTapContext: () {},
              onPracticePronunciation: () => tapped = true,
            ),
          ),
        ),
      );

      expect(find.text('Luyện phát âm'), findsOneWidget);
      await tester.tap(find.text('Luyện phát âm'));
      await tester.pumpAndSettle();
      expect(tapped, isTrue);
    });

    testWidgets('PronunciationTrainerSheet shows unsupported notice for Japanese word',
        (tester) async {
      final remote = FakePronunciationRemoteDataSource()
        ..nextMeta = ApiSuccess(
          makeMetadata(
            word: '音楽',
            language: 'Tiếng Nhật',
            supportStatus: PronunciationLanguageSupportStatus.unsupportedLanguage,
            supportMsg: kPronunciationUnsupportedLanguageMessage,
          ),
        );
      final recorder = FakeRecorderService();
      final player = FakeAudioPlayerService();
      addTearDown(() => tester.runAsync(recorder.dispose));

      const jpVocab = VocabularyItemEntity(
        id: 22,
        word: '音楽',
        meaning: 'Âm nhạc',
        language: 'Tiếng Nhật',
        cardId: 88,
        cardTitle: 'Hot Country Songs',
      );

      final cubit = PronunciationCubit(
        vocab: jpVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      await cubit.loadMetadata();
      addTearDown(cubit.close);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (ctx) => ElevatedButton(
                onPressed: () => PronunciationTrainerSheet.show(
                  ctx,
                  item: jpVocab,
                  cubitOverride: cubit,
                ),
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      expect(find.text('Chưa hỗ trợ'), findsOneWidget);
      expect(
        find.text('Hiện tại hệ thống chỉ hỗ trợ đánh giá phát âm tiếng Anh.'),
        findsOneWidget,
      );
      expect(find.text('Bắt đầu ghi âm'), findsNothing);
    });

    testWidgets('PronunciationTrainerSheet renders score breakdown on assessed result',
        (tester) async {
      final remote = FakePronunciationRemoteDataSource()
        ..nextAssess = ApiSuccess(makeAssessedResult(overallScore: 86));
      final recorder = FakeRecorderService();
      final player = FakeAudioPlayerService();
      addTearDown(() => tester.runAsync(recorder.dispose));

      final cubit = PronunciationCubit(
        vocab: englishVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(() => tester.runAsync(cubit.close));

      await tester.runAsync(() async {
        await cubit.loadMetadata();
        await cubit.startRecording();
        await cubit.stopRecording();
        await cubit.submitAssessment();
      });

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (ctx) => ElevatedButton(
                onPressed: () => PronunciationTrainerSheet.show(
                  ctx,
                  item: englishVocab,
                  cubitOverride: cubit,
                ),
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      expect(find.text('86'), findsOneWidget);
      expect(find.text('Tốt'), findsNWidgets(2));
      expect(find.text('Phát âm khá tốt'), findsOneWidget);
      expect(find.text('/k/'), findsOneWidget);
      expect(find.text('/θ/'), findsOneWidget);
      expect(find.text('Luyện lại'), findsOneWidget);
    });

    testWidgets('PronunciationTrainerSheet shows Open Settings CTA when mic permanently denied',
        (tester) async {
      final remote = FakePronunciationRemoteDataSource();
      final recorder = FakeRecorderService()
        ..permissionOutcome = MicPermissionOutcome.permanentlyDenied;
      final player = FakeAudioPlayerService();
      addTearDown(() => tester.runAsync(recorder.dispose));

      final cubit = PronunciationCubit(
        vocab: englishVocab,
        remoteDataSource: remote,
        recorderService: recorder,
        audioPlayerService: player,
      );
      addTearDown(() => tester.runAsync(cubit.close));

      await tester.runAsync(() async {
        await cubit.loadMetadata();
        await cubit.startRecording();
      });

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (ctx) => ElevatedButton(
                onPressed: () => PronunciationTrainerSheet.show(
                  ctx,
                  item: englishVocab,
                  cubitOverride: cubit,
                ),
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      expect(find.text('Mở Cài đặt cấp quyền Micro'), findsOneWidget);
    });
  });
}
