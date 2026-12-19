import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import {
  AzureSpeechPronunciationProvider,
  buildPronunciationFeedback,
  classifyVocabularyLanguage,
  extractReliablePhonetics,
  getPronunciationProvider,
  getPronunciationScoreBand,
  isEnglishLanguageLabel,
  isEnglishPracticeWord,
  MAX_PRONUNCIATION_AUDIO_BYTES,
  normalizeAzurePronunciationResponse,
  setPronunciationProviderForTesting,
  UNCONFIGURED_STATUS_MESSAGE,
  UnconfiguredPronunciationProvider,
  validatePronunciationAudioBuffer,
} from "@/lib/pronunciation";
import {
  clearLocalDevRateLimitStoreForTesting,
  enforceApiRateLimit,
} from "@/lib/rate-limit";
import {
  FailingTestRedisClient,
  InMemoryTestRedisClient,
  setRedisClientForTesting,
  UnconfiguredRedisClient,
} from "@/lib/redis";
import {
  assessVocabularyPronunciationService,
  clearPronunciationDedupForTesting,
  getReferencePronunciationAudioService,
  getVocabularyPronunciationMetadataService,
  PronunciationPrismaSubset,
  setPronunciationPrismaForTesting,
} from "@/services/pronunciation.service";

function createTestWavBuffer(options?: {
  sampleRate?: number;
  durationMs?: number;
  channels?: number;
  amplitude?: number;
}): Buffer {
  const sampleRate = options?.sampleRate ?? 16000;
  const durationMs = options?.durationMs ?? 800;
  const channels = options?.channels ?? 1;
  const amplitude = options?.amplitude ?? 8000;
  const sampleCount = Math.floor((sampleRate * durationMs) / 1000) * channels;
  const dataSize = sampleCount * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * 2, 28);
  buf.writeUInt16LE(channels * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < sampleCount; i++) {
    const val =
      amplitude === 0
        ? 0
        : Math.round(amplitude * Math.sin((2 * Math.PI * 440 * i) / sampleRate));
    buf.writeInt16LE(val, 44 + i * 2);
  }
  return buf;
}

function createMockPrisma(): PronunciationPrismaSubset {
  const records: Record<
    string,
    {
      aiContent: string | null;
      card: {
        id: number;
        title: string;
        rarity: string;
        aiContent: string;
        contentText: string | null;
        vocabularies: Array<{
          id: number;
          word: string;
          meaning: string;
          pos: string | null;
          englishDesc: string | null;
          language: string | null;
        }>;
      };
    }
  > = {
    "user-a:10": {
      aiContent: JSON.stringify({
        simplifiedText: "Scientists gather accurate evidence during field experiments.",
        vocabularies: [
          {
            word: "evidence",
            meaning: "bằng chứng (cá nhân hóa)",
            pos: "N",
            englishDesc: "/ˈɛv.ɪ.dəns/-n\nClear facts proving a claim.",
            language: "Tiếng Anh",
          },
          {
            word: "Sakura",
            meaning: "hoa anh đào",
            pos: "N",
            englishDesc: "[sa-ku-ra]\nCherry blossom.",
            language: "Tiếng Nhật",
          },
          {
            word: "xin chào",
            meaning: "lời chào",
            pos: "N",
            englishDesc: "Vietnamese greeting.",
            language: "Tiếng Việt",
          },
          {
            word: "mystery",
            meaning: "bí ẩn",
            pos: "N",
            englishDesc: "No language metadata",
          },
        ],
      }),
      card: {
        id: 10,
        title: "Scientific Method",
        rarity: "SR",
        aiContent: JSON.stringify({
          simplifiedText: "Shared passage about evidence.",
        }),
        contentText: "Raw text content",
        vocabularies: [
          {
            id: 501,
            word: "evidence",
            meaning: "bằng chứng (shared)",
            pos: "N",
            englishDesc: "/ˈɛv.ɪ.dəns/\nShared explanation",
            language: "Tiếng Anh",
          },
          {
            id: 502,
            word: "hypothesis",
            meaning: "giả thuyết",
            pos: "N",
            englishDesc: "[hai-pó-thơ-sịt]\nA testable idea.",
            language: "Tiếng Anh",
          },
        ],
      },
    },
    "user-a:20": {
      aiContent: null,
      card: {
        id: 20,
        title: "Astronomy",
        rarity: "R",
        aiContent: JSON.stringify({
          simplifiedText: "The telescope captured a distant nebula.",
        }),
        contentText: null,
        vocabularies: [
          {
            id: 601,
            word: "telescope",
            meaning: "kính thiên văn",
            pos: "N",
            englishDesc: "[te-lơ-scốp]\nOptical instrument for viewing stars.",
            language: "Tiếng Anh",
          },
        ],
      },
    },
  };

  return {
    userInventory: {
      findFirst: async ({ where }) => {
        const key = `${where.userId}:${where.cardId}`;
        return records[key] ?? null;
      },
    },
  };
}

async function runTests() {
  console.log("Running Pronunciation Trainer test suite...");

  // ==========================================
  // 1. SCORE BANDS & PHONETICS EXTRACTION
  // ==========================================
  assert.equal(getPronunciationScoreBand(95)?.label, "Rất tốt");
  assert.equal(getPronunciationScoreBand(80)?.label, "Tốt");
  assert.equal(getPronunciationScoreBand(65)?.label, "Cần luyện thêm");
  assert.equal(getPronunciationScoreBand(40)?.label, "Nên luyện lại");
  assert.equal(getPronunciationScoreBand(null), null);

  const validIpa = extractReliablePhonetics(
    "/ɪɡˈzæm.pəl/-v\nAn illustrative case."
  );
  assert.equal(validIpa.ipaAvailable, true);
  assert.equal(validIpa.ipa, "/ɪɡˈzæm.pəl/");
  assert.deepEqual(validIpa.syllables, ["ɪɡ", "ˈzæm", "pəl"]);
  assert.equal(validIpa.primaryStressIndex, 1);
  assert.equal(validIpa.contextSentence, "An illustrative case.");

  // Reject Vietnamese phonetic approximations and plain spelling hints
  const fakeVnHint = extractReliablePhonetics("[áp-pồ]\nA red fruit.");
  assert.equal(fakeVnHint.ipaAvailable, false);
  assert.equal(fakeVnHint.ipa, null);
  assert.equal(fakeVnHint.syllables, null);
  assert.equal(fakeVnHint.primaryStressIndex, null);
  assert.equal(fakeVnHint.contextSentence, "A red fruit.");

  const plainSpellingHint = extractReliablePhonetics("[telescope]\nStars.");
  assert.equal(plainSpellingHint.ipaAvailable, false);
  assert.equal(plainSpellingHint.ipa, null);

  const emptyDesc = extractReliablePhonetics(null);
  assert.equal(emptyDesc.ipaAvailable, false);

  assert.equal(isEnglishLanguageLabel("Tiếng Anh"), true);
  assert.equal(isEnglishLanguageLabel("Tiếng Nhật"), false);
  assert.equal(isEnglishLanguageLabel(null), false);
  assert.equal(isEnglishLanguageLabel(""), false);
  assert.equal(classifyVocabularyLanguage("Tiếng Anh", "evidence").status, "supported");
  assert.equal(classifyVocabularyLanguage("Tiếng Việt", "xin chào").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage("Tiếng Nhật", "桜").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage("Tiếng Trung", "你好").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage("Tiếng Hàn", "안녕").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage("Tiếng Pháp", "bonjour").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage("Tiếng Đức", "danke").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage("Spanish", "hola").status, "unsupported_language");
  assert.equal(classifyVocabularyLanguage(null, "apple").status, "unknown_language");
  assert.equal(classifyVocabularyLanguage("", "apple").status, "unknown_language");
  assert.equal(isEnglishPracticeWord("evidence"), true);
  assert.equal(isEnglishPracticeWord("桜"), false);

  // ==========================================
  // 2. AUDIO VALIDATION
  // ==========================================
  const validWav = createTestWavBuffer({ durationMs: 600, sampleRate: 16000 });
  const validCheck = validatePronunciationAudioBuffer(validWav, "audio/wav");
  assert.equal(validCheck.ok, true);
  if (validCheck.ok) {
    assert.equal(validCheck.sampleRate, 16000);
    assert.ok(validCheck.durationMs >= 590 && validCheck.durationMs <= 610);
  }

  const emptyCheck = validatePronunciationAudioBuffer(Buffer.alloc(0), "audio/wav");
  assert.equal(emptyCheck.ok, false);
  if (!emptyCheck.ok) assert.equal(emptyCheck.code, "EMPTY_AUDIO");

  const oversized = Buffer.alloc(MAX_PRONUNCIATION_AUDIO_BYTES + 16);
  const largeCheck = validatePronunciationAudioBuffer(oversized, "audio/wav");
  assert.equal(largeCheck.ok, false);
  if (!largeCheck.ok) {
    assert.equal(largeCheck.code, "AUDIO_TOO_LARGE");
    assert.equal(largeCheck.statusCode, 413);
  }

  const spoofedMime = validatePronunciationAudioBuffer(
    Buffer.from("not-really-wav-content-123456789012345678901234567890"),
    "audio/wav"
  );
  assert.equal(spoofedMime.ok, false);
  if (!spoofedMime.ok) {
    assert.equal(spoofedMime.code, "UNSUPPORTED_AUDIO_FORMAT");
    assert.equal(spoofedMime.statusCode, 415);
  }

  const wrongMime = validatePronunciationAudioBuffer(validWav, "image/png");
  assert.equal(wrongMime.ok, false);
  if (!wrongMime.ok) assert.equal(wrongMime.statusCode, 415);

  const tooShortWav = createTestWavBuffer({ durationMs: 80 });
  const shortCheck = validatePronunciationAudioBuffer(tooShortWav, "audio/wav");
  assert.equal(shortCheck.ok, false);
  if (!shortCheck.ok) assert.equal(shortCheck.code, "AUDIO_TOO_SHORT");

  const tooLongWav = createTestWavBuffer({ durationMs: 11000 });
  const longCheck = validatePronunciationAudioBuffer(tooLongWav, "audio/wav");
  assert.equal(longCheck.ok, false);
  if (!longCheck.ok) assert.equal(longCheck.code, "AUDIO_TOO_LONG");

  const silentWav = createTestWavBuffer({ durationMs: 600, amplitude: 0 });
  const silentCheck = validatePronunciationAudioBuffer(silentWav, "audio/wav");
  assert.equal(silentCheck.ok, false);
  if (!silentCheck.ok) assert.equal(silentCheck.code, "SILENT_AUDIO");

  // ==========================================
  // 3. PROVIDER NORMALIZATION & EDGE CASES
  // ==========================================
  const nestedAzureSample = {
    RecognitionStatus: "Success",
    DisplayText: "Think.",
    NBest: [
      {
        PronunciationAssessment: {
          AccuracyScore: 82.4,
          FluencyScore: 90.0,
          ProsodyScore: 85.0,
          CompletenessScore: 100.0,
          PronScore: 84.2,
        },
        Words: [
          {
            Word: "think",
            PronunciationAssessment: {
              AccuracyScore: 82,
              ErrorType: "None",
            },
            Syllables: [
              { Syllable: "θɪŋk", Grapheme: "think", AccuracyScore: 82 },
            ],
            Phonemes: [
              {
                Phoneme: "θ",
                PronunciationAssessment: { AccuracyScore: 52, ErrorType: "Mispronunciation" },
                NBestPhonemes: [
                  { Phoneme: "t", Score: 70 },
                  { Phoneme: "θ", Score: 52 },
                ],
              },
              {
                Phoneme: "ɪ",
                PronunciationAssessment: { AccuracyScore: 95, ErrorType: "None" },
              },
              {
                Phoneme: "ŋ",
                PronunciationAssessment: { AccuracyScore: 70, ErrorType: "None" },
                NBestPhonemes: [
                  { Phoneme: "ŋ", Score: 70 },
                  { Phoneme: "n", Score: 65 },
                ],
              },
              {
                Phoneme: "k",
                PronunciationAssessment: { AccuracyScore: 92, ErrorType: "None" },
              },
            ],
          },
        ],
      },
    ],
  };

  const normalizedSingle = normalizeAzurePronunciationResponse(nestedAzureSample, {
    targetText: "think",
    accent: "en-US",
    latencyMs: 210,
  });
  assert.equal(normalizedSingle.assessmentStatus, "assessed");
  assert.equal(normalizedSingle.overallScore, 84);
  assert.equal(normalizedSingle.accuracyScore, 82);
  assert.equal(normalizedSingle.completenessScore, 100);
  // Must NEVER fabricate Fluency or Prosody for isolated single words
  assert.equal(normalizedSingle.fluencyScore, null);
  assert.equal(normalizedSingle.prosodyScore, null);
  assert.equal(normalizedSingle.scoreBand?.label, "Tốt");
  assert.equal(normalizedSingle.phonemeResults.length, 4);
  assert.equal(normalizedSingle.phonemeResults[0].errorType, "Mispronunciation");
  assert.equal(normalizedSingle.phonemeResults[2].isUncertain, true);
  assert.equal(normalizedSingle.phonemeResults[2].errorType, "Uncertain");
  assert.ok(
    normalizedSingle.feedback.phonemeTips.some(
      (t) => t.symbol === "θ" && t.status === "error"
    )
  );
  assert.ok(
    normalizedSingle.feedback.phonemeTips.some(
      (t) => t.symbol === "ŋ" && t.status === "uncertain"
    )
  );

  // Flat Azure format + missing optional fields
  const minimalFlatSample = {
    RecognitionStatus: "Success",
    NBest: [
      {
        Display: "Evidence",
        AccuracyScore: 91,
        PronScore: 91,
        Words: [{ Word: "evidence", AccuracyScore: 91 }],
      },
    ],
  };
  const normalizedMinimal = normalizeAzurePronunciationResponse(minimalFlatSample, {
    targetText: "evidence",
    accent: "en-GB",
  });
  assert.equal(normalizedMinimal.assessmentStatus, "assessed");
  assert.equal(normalizedMinimal.overallScore, 91);
  assert.equal(normalizedMinimal.completenessScore, null);
  assert.equal(normalizedMinimal.syllableResults, null);
  assert.equal(normalizedMinimal.phonemeResults.length, 0);

  // NoMatch / InitialSilenceTimeout
  const noSpeech = normalizeAzurePronunciationResponse(
    { RecognitionStatus: "NoMatch" },
    { targetText: "evidence", accent: "en-US" }
  );
  assert.equal(noSpeech.assessmentStatus, "no_speech");
  assert.equal(noSpeech.overallScore, null);

  // Malformed provider response
  const invalidResp = normalizeAzurePronunciationResponse(null, {
    targetText: "evidence",
    accent: "en-US",
  });
  assert.equal(invalidResp.assessmentStatus, "provider_error");
  assert.equal(invalidResp.overallScore, null);

  // Feedback omission check
  const omissionFeedback = buildPronunciationFeedback({
    targetText: "evidence",
    recognizedText: "eviden",
    overallScore: 68,
    accuracyScore: 72,
    completenessScore: 80,
    isSingleWord: true,
    wordResults: [],
    phonemeResults: [
      { symbol: "s", accuracyScore: 0, errorType: "Omission" },
    ],
    syllableResults: null,
  });
  assert.ok(omissionFeedback.syllableNote?.includes("/s/"));

  // Azure provider HTTP 429, malformed JSON, and Timeout via mocked globalThis.fetch
  const originalFetch = globalThis.fetch;
  const azureProvider = new AzureSpeechPronunciationProvider({
    subscriptionKey: "test-secret-do-not-leak",
    region: "southeastasia",
    timeoutMs: 1500,
  });

  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "rate limited" }), { status: 429 });
    const rateLimitedResult = await azureProvider.assess({
      audioBuffer: validWav,
      mimeType: "audio/wav",
      referenceText: "evidence",
      accent: "en-US",
    });
    assert.equal(rateLimitedResult.assessmentStatus, "provider_error");
    assert.equal(rateLimitedResult.overallScore, null);
    assert.ok(!JSON.stringify(rateLimitedResult).includes("test-secret-do-not-leak"));

    globalThis.fetch = async () =>
      new Response("{invalid-json", { status: 200 });
    const badJsonResult = await azureProvider.assess({
      audioBuffer: validWav,
      mimeType: "audio/wav",
      referenceText: "evidence",
      accent: "en-US",
    });
    assert.equal(badJsonResult.assessmentStatus, "provider_error");

    globalThis.fetch = async () => {
      const err = new Error("Aborted");
      err.name = "TimeoutError";
      throw err;
    };
    const timeoutResult = await azureProvider.assess({
      audioBuffer: validWav,
      mimeType: "audio/wav",
      referenceText: "evidence",
      accent: "en-US",
    });
    assert.equal(timeoutResult.assessmentStatus, "timeout");
    assert.equal(timeoutResult.overallScore, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Unconfigured provider honesty
  const unconfiguredProvider = new UnconfiguredPronunciationProvider();
  const unconfiguredResult = await unconfiguredProvider.assess({
    audioBuffer: validWav,
    mimeType: "audio/wav",
    referenceText: "evidence",
    accent: "en-US",
  });
  assert.equal(unconfiguredResult.assessmentStatus, "unconfigured");
  assert.equal(unconfiguredResult.overallScore, null);
  assert.equal(unconfiguredResult.feedback.headline, UNCONFIGURED_STATUS_MESSAGE);

  // ==========================================
  // 4. SERVICE OWNERSHIP, PRIORITY & SECURITY
  // ==========================================
  setPronunciationPrismaForTesting(createMockPrisma());
  clearPronunciationDedupForTesting();

  try {
    // 4a. Unconfigured by default env (unless Azure env vars set) -> honest unconfigured response
    setPronunciationProviderForTesting(new UnconfiguredPronunciationProvider());
    const metaOwned = await getVocabularyPronunciationMetadataService("user-a", {
      cardId: 10,
      word: "evidence",
    });
    assert.equal(metaOwned.success, true);
    if (metaOwned.success) {
      // Must prioritize UserInventory.aiContent over shared WikiCard.vocabularies
      assert.equal(metaOwned.data.meaning, "bằng chứng (cá nhân hóa)");
      assert.equal(metaOwned.data.ipaAvailable, true);
      assert.equal(metaOwned.data.ipa, "/ˈɛv.ɪ.dəns/");
      assert.equal(metaOwned.data.capabilities.configured, false);
      assert.equal(
        metaOwned.data.capabilities.statusMessage,
        UNCONFIGURED_STATUS_MESSAGE
      );
    }

    // Card 20 has informal Vietnamese hint "[te-lơ-scốp]" -> IPA must NOT be fabricated
    const metaNoIpa = await getVocabularyPronunciationMetadataService("user-a", {
      cardId: 20,
      word: "telescope",
    });
    assert.equal(metaNoIpa.success, true);
    if (metaNoIpa.success) {
      assert.equal(metaNoIpa.data.ipaAvailable, false);
      assert.equal(metaNoIpa.data.ipa, null);
    }

    // Cross-user isolation: user-b does NOT own card 10
    const forbiddenMeta = await getVocabularyPronunciationMetadataService("user-b", {
      cardId: 10,
      word: "evidence",
    });
    assert.equal(forbiddenMeta.success, false);
    if (!forbiddenMeta.success) assert.equal(forbiddenMeta.statusCode, 403);

    // Non-English card words return structured unsupported_language with null score & zero provider calls
    let nonEnglishProviderCalls = 0;
    setPronunciationProviderForTesting({
      name: "spy-provider",
      getSupportedCapabilities: () => azureProvider.getSupportedCapabilities(),
      assess: async () => {
        nonEnglishProviderCalls++;
        throw new Error("Provider MUST NOT be called for non-English/unknown language!");
      },
    });

    const jpAssess = await assessVocabularyPronunciationService("user-a", {
      cardId: 10,
      word: "Sakura",
      accent: "en-US",
      audioBuffer: validWav,
      declaredMime: "audio/wav",
      idempotencyKey: "key-jp-1",
    });
    assert.equal(jpAssess.success, true);
    if (jpAssess.success) {
      assert.equal(jpAssess.data.assessmentStatus, "unsupported_language");
      assert.equal(jpAssess.data.overallScore, null);
      assert.equal(jpAssess.data.feedback.headline, "Chưa hỗ trợ");
    }

    const vnAssess = await assessVocabularyPronunciationService("user-a", {
      cardId: 10,
      word: "xin chào",
      accent: "en-US",
      audioBuffer: validWav,
      declaredMime: "audio/wav",
      idempotencyKey: "key-vn-1",
    });
    assert.equal(vnAssess.success, true);
    if (vnAssess.success) {
      assert.equal(vnAssess.data.assessmentStatus, "unsupported_language");
      assert.equal(vnAssess.data.overallScore, null);
    }

    // Unknown language metadata MUST NOT default to English
    const unknownAssess = await assessVocabularyPronunciationService("user-a", {
      cardId: 10,
      word: "mystery",
      accent: "en-US",
      audioBuffer: validWav,
      declaredMime: "audio/wav",
      idempotencyKey: "key-unknown-1",
    });
    assert.equal(unknownAssess.success, true);
    if (unknownAssess.success) {
      assert.equal(unknownAssess.data.assessmentStatus, "unknown_language");
      assert.equal(unknownAssess.data.overallScore, null);
    }
    assert.equal(nonEnglishProviderCalls, 0);

    setPronunciationProviderForTesting(new UnconfiguredPronunciationProvider());

    // Invalid accent rejected
    const badAccent = await assessVocabularyPronunciationService("user-a", {
      cardId: 10,
      word: "evidence",
      accent: "fr-FR",
      audioBuffer: validWav,
      declaredMime: "audio/wav",
      idempotencyKey: "key-accent-1",
    });
    assert.equal(badAccent.success, false);
    if (!badAccent.success) assert.equal(badAccent.code, "INVALID_ACCENT");

    // Mock configured provider for assess + duplicate idempotency + reference audio
    setPronunciationProviderForTesting({
      name: "mock-azure",
      getSupportedCapabilities: () =>
        azureProvider.getSupportedCapabilities(),
      assess: async (req) =>
        normalizeAzurePronunciationResponse(nestedAzureSample, {
          targetText: req.referenceText,
          accent: req.accent,
          latencyMs: 50,
        }),
      getReferenceAudio: async ({ accent }) => ({
        ok: true,
        audioBuffer: Buffer.from("ID3-MOCK-MP3"),
        contentType: "audio/mpeg",
        accent,
        provider: "mock-azure",
      }),
    });

    const firstAssess = await assessVocabularyPronunciationService("user-a", {
      cardId: 10,
      word: "evidence",
      accent: "en-US",
      audioBuffer: validWav,
      declaredMime: "audio/wav",
      idempotencyKey: "dup-check-1",
    });
    assert.equal(firstAssess.success, true);
    if (firstAssess.success) {
      assert.equal(firstAssess.data.assessmentStatus, "assessed");
      assert.equal(firstAssess.data.overallScore, 84);
      assert.equal(firstAssess.data.fluencyScore, null);
    }

    // Duplicate submission with same idempotencyKey rejected (409)
    const duplicateAssess = await assessVocabularyPronunciationService("user-a", {
      cardId: 10,
      word: "evidence",
      accent: "en-US",
      audioBuffer: validWav,
      declaredMime: "audio/wav",
      idempotencyKey: "dup-check-1",
    });
    assert.equal(duplicateAssess.success, false);
    if (!duplicateAssess.success) {
      assert.equal(duplicateAssess.statusCode, 409);
      assert.equal(duplicateAssess.code, "DUPLICATE_SUBMISSION");
    }

    // Reference audio authorization
    const refDenied = await getReferencePronunciationAudioService("user-b", {
      cardId: 10,
      word: "evidence",
      accent: "en-US",
    });
    assert.equal(refDenied.success, false);
    if (!refDenied.success) assert.equal(refDenied.statusCode, 403);

    const refOk = await getReferencePronunciationAudioService("user-a", {
      cardId: 10,
      word: "evidence",
      accent: "en-GB",
    });
    assert.equal(refOk.success, true);
    if (refOk.success) {
      assert.equal(refOk.contentType, "audio/mpeg");
      assert.equal(refOk.accent, "en-GB");
    }

    // Default provider check when test override cleared and no keys set
    setPronunciationProviderForTesting(null);
    if (!process.env.AZURE_SPEECH_KEY && !process.env.AZURE_SPEECH_REGION) {
      assert.equal(getPronunciationProvider().getSupportedCapabilities().configured, false);
    }
  } finally {
    setPronunciationProviderForTesting(null);
    setPronunciationPrismaForTesting(null);
    clearPronunciationDedupForTesting();
  }

  // ==========================================
  // 5. DISTRIBUTED RATE LIMITING (MOCK REDIS)
  // ==========================================
  const mockRedis = new InMemoryTestRedisClient();
  setRedisClientForTesting(mockRedis);
  try {
    const req = new Request("http://localhost:3000/api/v1/vocabulary/pronunciation/assess", {
      method: "POST",
      headers: { "x-forwarded-for": "10.0.0.5" },
    });
    for (let i = 0; i < 20; i++) {
      const blocked = await enforceApiRateLimit(req, "PRONUNCIATION_ASSESS", "user-rl-test");
      assert.equal(blocked, null);
    }
    const overLimit = await enforceApiRateLimit(req, "PRONUNCIATION_ASSESS", "user-rl-test");
    assert.ok(overLimit !== null);
    assert.equal(overLimit.status, 429);

    // 5b. Unconfigured Redis in non-prod local dev still enforces real rate limit (429 after 20 reqs)
    //     on pronunciation endpoints, while Redis outage & production & auth policies stay fail-closed (503).
    clearLocalDevRateLimitStoreForTesting();
    setRedisClientForTesting(new UnconfiguredRedisClient());
    for (let i = 0; i < 20; i++) {
      const blocked = await enforceApiRateLimit(req, "PRONUNCIATION_ASSESS", "local-dev-user");
      assert.equal(blocked, null);
    }
    const localOverLimit = await enforceApiRateLimit(req, "PRONUNCIATION_ASSESS", "local-dev-user");
    assert.ok(localOverLimit !== null);
    assert.equal(localOverLimit.status, 429);
    const localOverJson = await localOverLimit.json();
    assert.equal(localOverJson.error.code, "RATE_LIMIT_EXCEEDED");

    const authUnconfigured = await enforceApiRateLimit(req, "AUTH_LOGIN", "auth-user");
    assert.ok(authUnconfigured !== null);
    assert.equal(authUnconfigured.status, 503);
    const authJson = await authUnconfigured.json();
    assert.equal(authJson.error.code, "RATE_LIMIT_UNAVAILABLE");

    setRedisClientForTesting(new FailingTestRedisClient());
    const outageBlocked = await enforceApiRateLimit(req, "PRONUNCIATION_ASSESS", "outage-user");
    assert.ok(outageBlocked !== null);
    assert.equal(outageBlocked.status, 503);

    const prevNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      setRedisClientForTesting(new UnconfiguredRedisClient());
      const prodBlocked = await enforceApiRateLimit(req, "PRONUNCIATION_ASSESS", "prod-user");
      assert.ok(prodBlocked !== null);
      assert.equal(prodBlocked.status, 503);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  } finally {
    clearLocalDevRateLimitStoreForTesting();
    setRedisClientForTesting(null);
  }

  // ==========================================
  // 6. STATIC CONTRACT VERIFICATION (ROUTES, UI, CLEANUP)
  // ==========================================
  const rootDir = process.cwd();
  const assessRouteSource = await fs.readFile(
    path.join(rootDir, "src/app/api/v1/vocabulary/pronunciation/assess/route.ts"),
    "utf8"
  );
  assert.ok(assessRouteSource.includes("authenticatePronunciationRequest"));
  assert.ok(assessRouteSource.includes("PRONUNCIATION_ASSESS"));
  assert.ok(assessRouteSource.includes("MAX_PRONUNCIATION_AUDIO_BYTES"));
  assert.ok(!assessRouteSource.includes("formData.get(\"overallScore\")"));

  const recorderSource = await fs.readFile(
    path.join(rootDir, "src/lib/pronunciation/browser-recorder.ts"),
    "utf8"
  );
  assert.ok(recorderSource.includes("track.stop()"));
  assert.ok(recorderSource.includes("URL.revokeObjectURL"));
  assert.ok(recorderSource.includes("encodePcmSamplesToWav"));

  const modalSource = await fs.readFile(
    path.join(
      rootDir,
      "src/components/features/vocabulary/pronunciation-trainer-modal.tsx"
    ),
    "utf8"
  );
  assert.ok(modalSource.includes("Chưa cấu hình dịch vụ đánh giá phát âm"));
  assert.ok(modalSource.includes("Lịch sử tạm thời trong phiên hiện tại"));
  assert.ok(modalSource.includes("Cải thiện +"));
  assert.ok(modalSource.includes("recorderRef.current?.dispose()"));
  assert.ok(modalSource.includes("dark:"));

  const vocabPageSource = await fs.readFile(
    path.join(rootDir, "src/app/(main)/vocabulary/page.tsx"),
    "utf8"
  );
  assert.ok(vocabPageSource.includes("Luyện phát âm"));
  assert.ok(vocabPageSource.includes("PronunciationTrainerModal"));

  const envExampleSource = await fs.readFile(
    path.join(rootDir, ".env.example"),
    "utf8"
  );
  assert.ok(envExampleSource.includes("AZURE_SPEECH_KEY"));
  assert.ok(envExampleSource.includes("AZURE_SPEECH_REGION"));

  console.log("✅ All Pronunciation Trainer tests PASSED!");
}

runTests().catch((err) => {
  console.error("❌ Pronunciation Trainer test suite FAILED:", err);
  process.exit(1);
});
