import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/prisma";
import { setPronunciationProviderForTesting } from "@/lib/pronunciation";
import { getUserVocabularyService } from "@/services/vocabulary.service";
import {
  assessVocabularyPronunciationService,
  clearPronunciationDedupForTesting,
  getVocabularyPronunciationMetadataService,
  PronunciationPrismaSubset,
  setPronunciationPrismaForTesting,
} from "@/services/pronunciation.service";

function createWavBuffer(): Buffer {
  const sampleRate = 16000;
  const sampleCount = 8000;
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
  for (let i = 0; i < sampleCount; i++) {
    buf.writeInt16LE(Math.round(5000 * Math.sin((2 * Math.PI * 440 * i) / sampleRate)), 44 + i * 2);
  }
  return buf;
}

async function runTests() {
  console.log("Running Multilingual Vocabulary regression tests...");

  // 1. Mocked getUserVocabularyService test across mixed aiContent + shared WikiCard.vocabularies (> 100 items)
  const originalFindMany = prisma.userInventory.findMany.bind(prisma.userInventory);
  const manyEnglishShared = Array.from({ length: 120 }, (_, i) => ({
    id: 1000 + i,
    cardId: 44,
    word: `alpha_word_${String(i).padStart(3, "0")}`,
    meaning: `meaning ${i}`,
    pos: "n",
    englishDesc: `desc ${i}`,
    language: "Tiếng Anh",
  }));

  (prisma.userInventory as unknown as { findMany: (args: unknown) => Promise<unknown[]> }).findMany = async () => [
    {
      aiContent: JSON.stringify({
        simplifiedText: "Personal AI lesson text with apple and Sakura.",
        vocabularies: [
          {
            word: "apple",
            meaning: "quả táo (AI cá nhân)",
            pos: "n",
            englishDesc: "/ˈæp.əl/\nSweet fruit.",
            language: "en",
          },
        ],
      }),
      card: {
        id: 44,
        title: "Multilingual Test Card",
        rarity: "SR",
        vocabularies: [
          {
            id: 2001,
            cardId: 44,
            word: "apple",
            meaning: "quả táo (shared)",
            pos: "n",
            englishDesc: "shared desc",
            language: "Tiếng Anh",
          },
          {
            id: 2002,
            cardId: 44,
            word: "campagne",
            meaning: "vùng nông thôn",
            pos: "n",
            englishDesc: "[campagne]\nLa campagne est calme.",
            language: "Tiếng Pháp",
          },
          {
            id: 2003,
            cardId: 44,
            word: "影響",
            meaning: "ảnh hưởng",
            pos: "n",
            englishDesc: "[eikyō]\n良い影響を与える。",
            language: "Tiếng Nhật",
          },
          {
            id: 2004,
            cardId: 44,
            word: "Schlacht",
            meaning: "trận chiến",
            pos: "n",
            englishDesc: "[Schlacht]\nEine große Schlacht.",
            language: "Tiếng Đức",
          },
          {
            id: 2005,
            cardId: 44,
            word: "和约",
            meaning: "hiệp ước hòa bình",
            pos: "n",
            englishDesc: "[hé yuē]",
            language: "Tiếng Trung",
          },
          {
            id: 2006,
            cardId: 44,
            word: "투수",
            meaning: "người ném bóng",
            pos: "n",
            englishDesc: "[tusu]",
            language: "Tiếng Hàn",
          },
          ...manyEnglishShared,
        ],
      },
    },
  ];

  try {
    const resAll = await getUserVocabularyService("mock-user", { limit: 5000 });
    assert.equal(resAll.success, true);
    assert.ok(resAll.data);
    // 120 manyEnglishShared + 1 personal apple (deduped against shared apple) + 5 non-English = 126
    assert.equal(resAll.data.pagination.total, 126);
    assert.equal(resAll.data.items.length, 126);

    const personalApple = resAll.data.items.find((x) => x.word === "apple");
    assert.equal(personalApple?.meaning, "quả táo (AI cá nhân)");
    assert.equal(personalApple?.language, "Tiếng Anh");

    for (const lang of ["Tiếng Pháp", "Tiếng Nhật", "Tiếng Đức", "Tiếng Trung", "Tiếng Hàn", "Tiếng Anh"]) {
      const langRes = await getUserVocabularyService("mock-user", { language: lang, limit: 5000 });
      assert.equal(langRes.success, true);
      assert.ok((langRes.data?.items.length ?? 0) >= 1, `Expected items for ${lang}`);
    }
  } finally {
    (prisma.userInventory as unknown as { findMany: typeof originalFindMany }).findMany = originalFindMany;
  }

  // 2. Pronunciation service shared non-English fallback on cards with UserInventory.aiContent
  const mockPronPrisma: PronunciationPrismaSubset = {
    userInventory: {
      findFirst: async ({ where }) => {
        if (where.userId !== "mock-user" || where.cardId !== 44) return null;
        return {
          aiContent: JSON.stringify({
            simplifiedText: "An apple a day.",
            vocabularies: [
              { word: "apple", meaning: "quả táo", pos: "n", englishDesc: "/ˈæp.əl/", language: "Tiếng Anh" },
            ],
          }),
          card: {
            id: 44,
            title: "Multilingual Test Card",
            rarity: "SR",
            aiContent: "{}",
            contentText: null,
            vocabularies: [
              { id: 2002, word: "campagne", meaning: "vùng nông thôn", pos: "n", englishDesc: "[campagne]", language: "Tiếng Pháp" },
            ],
          },
        };
      },
    },
  };

  setPronunciationPrismaForTesting(mockPronPrisma);
  clearPronunciationDedupForTesting();
  let providerCalls = 0;
  setPronunciationProviderForTesting({
    name: "spy",
    getSupportedCapabilities: () => ({
      providerName: "spy",
      configured: true,
      statusMessage: "ready",
      supportedAccents: ["en-US"],
      supportsPhonemeAssessment: true,
      supportsSyllableAssessment: true,
      supportsStressAssessment: true,
      supportsReferenceAudio: false,
      supportsFluencyForSingleWord: false,
      supportsProsodyForSingleWord: false,
      maxAudioBytes: 2 * 1024 * 1024,
      maxDurationSeconds: 10,
      acceptedAudioFormats: ["audio/wav"],
    }),
    assess: async () => {
      providerCalls++;
      throw new Error("Must not call provider for non-English word");
    },
  });

  try {
    const frMeta = await getVocabularyPronunciationMetadataService("mock-user", {
      cardId: 44,
      word: "campagne",
    });
    assert.equal(frMeta.success, true);
    if (frMeta.success) {
      assert.equal(frMeta.data.languageSupportStatus, "unsupported_language");
      assert.equal(frMeta.data.language, "Tiếng Pháp");
    }

    const frAssess = await assessVocabularyPronunciationService("mock-user", {
      cardId: 44,
      word: "campagne",
      accent: "en-US",
      audioBuffer: createWavBuffer(),
      declaredMime: "audio/wav",
      idempotencyKey: "multi-fr-1",
    });
    assert.equal(frAssess.success, true);
    if (frAssess.success) {
      assert.equal(frAssess.data.assessmentStatus, "unsupported_language");
      assert.equal(frAssess.data.overallScore, null);
      assert.equal(frAssess.data.feedback.headline, "Chưa hỗ trợ");
    }
    assert.equal(providerCalls, 0);
  } finally {
    setPronunciationPrismaForTesting(null);
    setPronunciationProviderForTesting(null);
    clearPronunciationDedupForTesting();
  }

  // 3. Static contract assertions for action & page safety
  const rootDir = process.cwd();
  const actionSrc = await fs.readFile(path.join(rootDir, "src/actions/vocabulary.ts"), "utf8");
  assert.ok(actionSrc.includes("limit: 5000"));

  const pageSrc = await fs.readFile(path.join(rootDir, "src/app/(main)/vocabulary/page.tsx"), "utf8");
  assert.ok(pageSrc.includes('status === "unauthenticated"'));
  assert.ok(pageSrc.includes("loadError"));
  assert.ok(pageSrc.includes("normalizeLanguageLabel"));

  console.log("✅ All Multilingual Vocabulary regression tests PASSED!");
}

runTests().catch((err) => {
  console.error("❌ Multilingual Vocabulary test suite FAILED:", err);
  process.exit(1);
});
