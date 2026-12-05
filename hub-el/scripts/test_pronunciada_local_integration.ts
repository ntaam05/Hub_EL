import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";

dotenv.config({ path: ".env" });
dotenv.config({ path: ".env.local" });

import {
  getPronunciationProvider,
  PronunciadaPronunciationProvider,
  setPronunciationProviderForTesting,
} from "@/lib/pronunciation";
import {
  assessVocabularyPronunciationService,
  clearPronunciationDedupForTesting,
  PronunciationPrismaSubset,
  setPronunciationPrismaForTesting,
} from "@/services/pronunciation.service";

const AUDIO_DIR = path.resolve(
  process.env.PRONUNCIADA_TEST_AUDIO_DIR?.trim() ||
    path.join(process.cwd(), "scripts", "fixtures", "pronunciada-audio")
);
const SERVER_URL =
  process.env.PRONUNCIADA_SERVER_URL || "http://127.0.0.1:8001";
const INTERNAL_TOKEN = process.env.PRONUNCIADA_INTERNAL_TOKEN || "";

function createNearSilentWavBuffer(durationMs = 800, sampleRate = 16000): Buffer {
  const sampleCount = Math.floor((sampleRate * durationMs) / 1000);
  const dataSize = sampleCount * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(dataSize, 40);
  // Extremely faint noise floor (~ amplitude 6 out of 32767)
  for (let i = 0; i < sampleCount; i++) {
    buf.writeInt16LE(i % 2 === 0 ? 6 : -6, 44 + i * 2);
  }
  return buf;
}

function createMockInventoryPrisma(): PronunciationPrismaSubset {
  const targetWords = ["apple", "book", "think", "three", "school", "float"];
  const extraItems = [
    {
      word: "xin chào",
      meaning: "lời chào",
      pos: "N",
      englishDesc: "Vietnamese greeting.",
      language: "Tiếng Việt",
    },
    {
      word: "ありがとう",
      meaning: "cảm ơn",
      pos: "N",
      englishDesc: "Japanese thank you.",
      language: "Tiếng Nhật",
    },
    {
      word: "你好",
      meaning: "xin chào",
      pos: "N",
      englishDesc: "Chinese greeting.",
      language: "Tiếng Trung",
    },
    {
      word: "mystery",
      meaning: "bí ẩn",
      pos: "N",
      englishDesc: "Unknown language metadata item.",
      language: undefined as unknown as string,
    },
  ];
  return {
    userInventory: {
      findFirst: async ({ where }) => {
        if (where.userId !== "local-dev-user" || where.cardId !== 1) {
          return null;
        }
        return {
          aiContent: JSON.stringify({
            simplifiedText: "Practice apple, book, think, three, school.",
            vocabularies: [
              ...targetWords.map((w) => ({
                word: w,
                meaning: `Nghĩa của ${w}`,
                pos: "N",
                englishDesc: `Example sentence with ${w}.`,
                language: "Tiếng Anh",
              })),
              ...extraItems,
            ],
          }),
          card: {
            id: 1,
            title: "Pronunciada Local Integration Card",
            rarity: "R",
            aiContent: "{}",
            contentText: null,
            vocabularies: [],
          },
        };
      },
    },
  };
}

async function runLiveSidecarTests() {
  if (!INTERNAL_TOKEN) {
    throw new Error(
      "PRONUNCIADA_INTERNAL_TOKEN must be set to run live sidecar integration tests."
    );
  }

  // 1. Verify factory switching behavior without breaking Azure default
  const prevProvider = process.env.PRONUNCIATION_PROVIDER;
  const prevAzKey = process.env.AZURE_SPEECH_KEY;
  const prevAzRegion = process.env.AZURE_SPEECH_REGION;
  const prevToken = process.env.PRONUNCIADA_INTERNAL_TOKEN;

  try {
    setPronunciationProviderForTesting(null);
    delete process.env.PRONUNCIATION_PROVIDER;
    process.env.AZURE_SPEECH_KEY = "dummy-az-key";
    process.env.AZURE_SPEECH_REGION = "southeastasia";
    assert.equal(getPronunciationProvider().name, "azure-speech");

    process.env.PRONUNCIATION_PROVIDER = "pronunciada";
    delete process.env.PRONUNCIADA_INTERNAL_TOKEN;
    assert.equal(getPronunciationProvider().name, "unconfigured");

    process.env.PRONUNCIATION_PROVIDER = "pronunciada";
    process.env.PRONUNCIADA_SERVER_URL = SERVER_URL;
    process.env.PRONUNCIADA_INTERNAL_TOKEN = INTERNAL_TOKEN;
    const activeProvider = getPronunciationProvider();
    assert.equal(activeProvider.name, "pronunciada");
    assert.ok(activeProvider instanceof PronunciadaPronunciationProvider);
    assert.equal(activeProvider.getSupportedCapabilities().configured, true);
  } finally {
    if (prevProvider !== undefined) {
      process.env.PRONUNCIATION_PROVIDER = prevProvider;
    }
    if (prevAzKey !== undefined) process.env.AZURE_SPEECH_KEY = prevAzKey;
    else delete process.env.AZURE_SPEECH_KEY;
    if (prevAzRegion !== undefined) process.env.AZURE_SPEECH_REGION = prevAzRegion;
    else delete process.env.AZURE_SPEECH_REGION;
    if (prevToken !== undefined) {
      process.env.PRONUNCIADA_INTERNAL_TOKEN = prevToken;
    }
  }

  // Ensure active env selects Pronunciada for the live service calls below
  process.env.PRONUNCIATION_PROVIDER = "pronunciada";
  process.env.PRONUNCIADA_SERVER_URL = SERVER_URL;
  process.env.PRONUNCIADA_INTERNAL_TOKEN = INTERNAL_TOKEN;
  process.env.PRONUNCIADA_TIMEOUT_MS = "5000";
  setPronunciationProviderForTesting(null);
  setPronunciationPrismaForTesting(createMockInventoryPrisma());
  clearPronunciationDedupForTesting();

  try {
    // 2. Verify live /health and scorer_load_count == 1
    const healthRes = await fetch(`${SERVER_URL}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      scorer_loaded: boolean;
      scorer_load_count: number;
      cold_load_ms: number;
      auth_configured: boolean;
    };
    assert.equal(healthJson.status, "ok");
    assert.equal(healthJson.scorer_loaded, true);
    assert.equal(healthJson.scorer_load_count, 1);
    assert.equal(healthJson.auth_configured, true);
    console.log("LIVE /health:", JSON.stringify(healthJson));

    // 3. Verify missing/wrong internal token rejected (401)
    const sampleApple = await fs.readFile(path.join(AUDIO_DIR, "apple.wav"));
    const unauthForm = new FormData();
    unauthForm.append(
      "audio",
      new Blob([new Uint8Array(sampleApple)], { type: "audio/wav" }),
      "apple.wav"
    );
    unauthForm.append("text", "apple");
    const unauthRes = await fetch(`${SERVER_URL}/v1/assess`, {
      method: "POST",
      body: unauthForm,
    });
    assert.equal(unauthRes.status, 401);

    // 4. Real WAV assessments via Hub-EL service -> live Python sidecar
    const correctCases = [
      { file: "apple.wav", word: "apple" },
      { file: "book.wav", word: "book" },
      { file: "think.wav", word: "think" },
      { file: "three.wav", word: "three" },
      { file: "school.wav", word: "school" },
    ];

    for (const item of correctCases) {
      const buf = await fs.readFile(path.join(AUDIO_DIR, item.file));
      const res = await assessVocabularyPronunciationService("local-dev-user", {
        cardId: 1,
        word: item.word,
        accent: "en-US",
        audioBuffer: buf,
        declaredMime: "audio/wav",
        idempotencyKey: `live-ok-${item.word}-${Date.now()}`,
      });
      assert.equal(res.success, true, `Expected success for ${item.word}`);
      if (res.success) {
        assert.equal(res.data.assessmentStatus, "assessed");
        assert.ok(
          (res.data.overallScore ?? 0) >= 90,
          `Expected >= 90 for ${item.word}, got ${res.data.overallScore}`
        );
        assert.equal(res.data.scoreBand?.label, "Rất tốt");
        assert.equal(res.data.fluencyScore, null);
        assert.equal(res.data.prosodyScore, null);
        assert.equal(res.data.recognizedText, null);
        console.log(
          `PASS [OK ${item.word}]: overall=${res.data.overallScore}, acc=${res.data.accuracyScore}, comp=${res.data.completenessScore}, ms=${res.data.providerMetadata.latencyMs}, phones=${res.data.phonemeResults.map((p) => `${p.symbol}:${p.accuracyScore}`).join(",")}`
        );
      }
    }

    // 5. Wrong /θ/ -> /s/ (sink.wav -> "think")
    const sinkBuf = await fs.readFile(path.join(AUDIO_DIR, "sink.wav"));
    const sinkRes = await assessVocabularyPronunciationService("local-dev-user", {
      cardId: 1,
      word: "think",
      accent: "en-US",
      audioBuffer: sinkBuf,
      declaredMime: "audio/wav",
      idempotencyKey: `live-sink-${Date.now()}`,
    });
    assert.equal(sinkRes.success, true);
    if (sinkRes.success) {
      assert.equal(sinkRes.data.assessmentStatus, "assessed");
      assert.equal(sinkRes.data.phonemeResults[0]?.symbol, "θ");
      assert.equal(sinkRes.data.phonemeResults[0]?.errorType, "Mispronunciation");
      assert.ok((sinkRes.data.overallScore ?? 100) < 75);
      console.log(
        `PASS [ERR sink->think]: overall=${sinkRes.data.overallScore}, band=${sinkRes.data.scoreBand?.label}, th=${sinkRes.data.phonemeResults[0]?.accuracyScore}, tip=${sinkRes.data.feedback.nextAttemptTips[0]}`
      );
    }

    // 6. Wrong /θ/ -> /t/ (tree.wav -> "three") caught via contrast()
    const treeBuf = await fs.readFile(path.join(AUDIO_DIR, "tree.wav"));
    const treeRes = await assessVocabularyPronunciationService("local-dev-user", {
      cardId: 1,
      word: "three",
      accent: "en-US",
      audioBuffer: treeBuf,
      declaredMime: "audio/wav",
      idempotencyKey: `live-tree-${Date.now()}`,
    });
    assert.equal(treeRes.success, true);
    if (treeRes.success) {
      assert.equal(treeRes.data.assessmentStatus, "assessed");
      assert.equal(treeRes.data.phonemeResults[0]?.symbol, "θ");
      assert.equal(treeRes.data.phonemeResults[0]?.errorType, "Mispronunciation");
      assert.ok((treeRes.data.overallScore ?? 100) < 75);
      console.log(
        `PASS [ERR tree->three]: overall=${treeRes.data.overallScore}, band=${treeRes.data.scoreBand?.label}, th=${treeRes.data.phonemeResults[0]?.accuracyScore}, tip=${treeRes.data.feedback.nextAttemptTips[0]}`
      );
    }

    // 7. Real learner omitted consonant (learner_float_dropped_l.wav -> "float", dropped /l/)
    const floatBuf = await fs.readFile(
      path.join(AUDIO_DIR, "learner_float_dropped_l.wav")
    );
    const floatRes = await assessVocabularyPronunciationService(
      "local-dev-user",
      {
        cardId: 1,
        word: "float",
        accent: "en-US",
        audioBuffer: floatBuf,
        declaredMime: "audio/wav",
        idempotencyKey: `live-float-omit-${Date.now()}`,
      }
    );
    assert.equal(floatRes.success, true);
    if (floatRes.success) {
      assert.equal(floatRes.data.assessmentStatus, "assessed");
      const lPhone = floatRes.data.phonemeResults.find((p) => p.symbol === "l");
      assert.ok(lPhone, "Expected phoneme /l/ in float");
      assert.equal(lPhone.errorType, "Omission");
      assert.ok((floatRes.data.overallScore ?? 100) < 40);
      assert.ok(floatRes.data.feedback.syllableNote?.includes("/l/"));
      console.log(
        `PASS [OMISSION float->float(dropped /l/)]: overall=${floatRes.data.overallScore}, comp=${floatRes.data.completenessScore}, l=${lPhone.accuracyScore}(${lPhone.errorType}), note=${floatRes.data.feedback.syllableNote}`
      );
    }

    // 8. Pure silence & near-silent audio
    const pureSilenceBuf = await fs.readFile(path.join(AUDIO_DIR, "silence.wav"));
    const pureSilenceSvcRes = await assessVocabularyPronunciationService(
      "local-dev-user",
      {
        cardId: 1,
        word: "apple",
        accent: "en-US",
        audioBuffer: pureSilenceBuf,
        declaredMime: "audio/wav",
        idempotencyKey: `live-silence-pure-${Date.now()}`,
      }
    );
    assert.equal(pureSilenceSvcRes.success, false);
    if (!pureSilenceSvcRes.success) {
      assert.equal(pureSilenceSvcRes.code, "SILENT_AUDIO");
      console.log(
        `PASS [SILENCE pure-zero service]: blocked ${pureSilenceSvcRes.statusCode} ${pureSilenceSvcRes.code}`
      );
    }

    const faintSilenceBuf = createNearSilentWavBuffer(800, 16000);
    const faintRes = await assessVocabularyPronunciationService(
      "local-dev-user",
      {
        cardId: 1,
        word: "apple",
        accent: "en-US",
        audioBuffer: faintSilenceBuf,
        declaredMime: "audio/wav",
        idempotencyKey: `live-silence-faint-${Date.now()}`,
      }
    );
    assert.equal(faintRes.success, true);
    if (faintRes.success) {
      assert.equal(faintRes.data.assessmentStatus, "no_speech");
      assert.equal(faintRes.data.overallScore, null);
      console.log(
        `PASS [SILENCE near-silent sidecar]: status=${faintRes.data.assessmentStatus}, headline=${faintRes.data.feedback.headline}`
      );
    }

    // 8b. Multilingual checks (Vietnamese, Japanese, Chinese -> unsupported_language; unknown -> unknown_language)
    for (const nonEn of [
      { word: "xin chào", expectedStatus: "unsupported_language", label: "Vietnamese" },
      { word: "ありがとう", expectedStatus: "unsupported_language", label: "Japanese" },
      { word: "你好", expectedStatus: "unsupported_language", label: "Chinese" },
      { word: "mystery", expectedStatus: "unknown_language", label: "Unknown" },
    ]) {
      const resNonEn = await assessVocabularyPronunciationService(
        "local-dev-user",
        {
          cardId: 1,
          word: nonEn.word,
          accent: "en-US",
          audioBuffer: sampleApple,
          declaredMime: "audio/wav",
          idempotencyKey: `live-lang-${nonEn.label}-${Date.now()}`,
        }
      );
      assert.equal(resNonEn.success, true);
      if (resNonEn.success) {
        assert.equal(resNonEn.data.assessmentStatus, nonEn.expectedStatus);
        assert.equal(resNonEn.data.overallScore, null);
        assert.equal(resNonEn.data.providerMetadata.provider, "none");
        console.log(
          `PASS [LANG ${nonEn.label}]: status=${resNonEn.data.assessmentStatus}, score=${resNonEn.data.overallScore}, headline=${resNonEn.data.feedback.headline}`
        );
      }
    }

    // 9. Confirm Scorer was loaded only ONCE across all requests
    const healthAfter = (await (await fetch(`${SERVER_URL}/health`)).json()) as {
      scorer_load_count: number;
    };
    assert.equal(healthAfter.scorer_load_count, 1);
    console.log(
      `PASS [SCORER SINGLETON]: scorer_load_count=${healthAfter.scorer_load_count}`
    );
  } finally {
    setPronunciationProviderForTesting(null);
    setPronunciationPrismaForTesting(null);
    clearPronunciationDedupForTesting();
  }
}

async function runSidecarDownTest() {
  process.env.PRONUNCIATION_PROVIDER = "pronunciada";
  process.env.PRONUNCIADA_SERVER_URL = SERVER_URL;
  process.env.PRONUNCIADA_INTERNAL_TOKEN = INTERNAL_TOKEN || "down-test-token";
  process.env.PRONUNCIADA_TIMEOUT_MS = "3000";

  setPronunciationProviderForTesting(null);
  setPronunciationPrismaForTesting(createMockInventoryPrisma());
  clearPronunciationDedupForTesting();

  try {
    const sampleBuf = await fs.readFile(path.join(AUDIO_DIR, "apple.wav"));
    const res = await assessVocabularyPronunciationService("local-dev-user", {
      cardId: 1,
      word: "apple",
      accent: "en-US",
      audioBuffer: sampleBuf,
      declaredMime: "audio/wav",
      idempotencyKey: `sidecar-down-${Date.now()}`,
    });
    assert.equal(res.success, true);
    if (res.success) {
      assert.equal(res.data.assessmentStatus, "provider_error");
      assert.equal(res.data.overallScore, null);
      assert.equal(res.data.accuracyScore, null);
      assert.equal(res.data.completenessScore, null);
      assert.ok(res.data.feedback.headline.includes("Không thể kết nối"));
      console.log(
        `PASS [SIDECAR DOWN]: status=${res.data.assessmentStatus}, score=${res.data.overallScore}, headline=${res.data.feedback.headline}`
      );
    }
  } finally {
    setPronunciationProviderForTesting(null);
    setPronunciationPrismaForTesting(null);
    clearPronunciationDedupForTesting();
  }
}

const isSidecarDownMode = process.argv.includes("--sidecar-down");
(isSidecarDownMode ? runSidecarDownTest() : runLiveSidecarTests()).catch(
  (err) => {
    console.error("❌ Pronunciada local integration test FAILED:", err);
    process.exit(1);
  }
);
