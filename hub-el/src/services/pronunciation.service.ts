import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  classifyVocabularyLanguage,
  extractReliablePhonetics,
  getPronunciationProvider,
  isEnglishPracticeWord,
  NormalizedPronunciationAssessment,
  PronunciationAccent,
  validatePronunciationAudioBuffer,
  VocabularyPronunciationMetadata,
} from "@/lib/pronunciation";

export interface PronunciationPrismaSubset {
  userInventory: {
    findFirst: (args: {
      where: { userId: string; cardId: number };
      include: {
        card: {
          select: {
            id: boolean;
            title: boolean;
            rarity: boolean;
            aiContent: boolean;
            contentText: boolean;
            vocabularies: boolean;
          };
        };
      };
    }) => Promise<OwnedInventoryCardRecord | null>;
  };
}

interface SharedVocabularyRow {
  id: number;
  word: string;
  meaning: string;
  pos: string | null;
  englishDesc: string | null;
  language: string | null;
}

interface OwnedInventoryCardRecord {
  aiContent: string | null;
  card: {
    id: number;
    title: string;
    rarity: string;
    aiContent: string;
    contentText: string | null;
    vocabularies: SharedVocabularyRow[];
  } | null;
}

interface ResolvedOwnedVocabulary {
  vocabId: number;
  cardId: number;
  cardTitle: string;
  word: string;
  meaning: string;
  pos: string | null;
  englishDesc: string | null;
  language: string | null;
  readingSnippet: string | null;
}

type ResolveOutcome =
  | { ok: true; item: ResolvedOwnedVocabulary }
  | { ok: false; statusCode: number; code: string; error: string };

const globalForPronunciationService = globalThis as unknown as {
  __hubelPronunciationPrismaOverride?: PronunciationPrismaSubset | null;
  __hubelPronunciationDedupMap?: Map<string, number>;
  __hubelPronunciationInFlight?: Set<string>;
};

const DEDUP_WINDOW_MS = 15_000;
const DEDUP_MAX_ENTRIES = 500;

export function setPronunciationPrismaForTesting(
  mockPrisma: PronunciationPrismaSubset | null
): void {
  if (mockPrisma === null) {
    delete globalForPronunciationService.__hubelPronunciationPrismaOverride;
    return;
  }
  globalForPronunciationService.__hubelPronunciationPrismaOverride = mockPrisma;
}

export function clearPronunciationDedupForTesting(): void {
  globalForPronunciationService.__hubelPronunciationDedupMap?.clear();
  globalForPronunciationService.__hubelPronunciationInFlight?.clear();
}

function getDb(): PronunciationPrismaSubset {
  return (
    globalForPronunciationService.__hubelPronunciationPrismaOverride ??
    (prisma as unknown as PronunciationPrismaSubset)
  );
}

function getDedupMap(): Map<string, number> {
  if (!globalForPronunciationService.__hubelPronunciationDedupMap) {
    globalForPronunciationService.__hubelPronunciationDedupMap = new Map();
  }
  return globalForPronunciationService.__hubelPronunciationDedupMap;
}

function getInFlightSet(): Set<string> {
  if (!globalForPronunciationService.__hubelPronunciationInFlight) {
    globalForPronunciationService.__hubelPronunciationInFlight = new Set();
  }
  return globalForPronunciationService.__hubelPronunciationInFlight;
}

function pruneDedupMap(map: Map<string, number>, now: number): void {
  for (const [key, expiresAt] of map.entries()) {
    if (expiresAt <= now) {
      map.delete(key);
    }
  }
  while (map.size > DEDUP_MAX_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

function extractSentenceSnippet(
  rawText: string | undefined | null,
  targetWord: string
): string | null {
  if (!rawText || typeof rawText !== "string") return null;
  const cleaned = rawText.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;

  const lowerTarget = targetWord.trim().toLowerCase();
  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  const matching = sentences.find((s) =>
    s.toLowerCase().includes(lowerTarget)
  );
  if (matching) {
    return matching.length > 220 ? `${matching.slice(0, 217)}...` : matching;
  }
  return null;
}

function normalizeAccent(rawAccent?: string | null): PronunciationAccent | null {
  if (!rawAccent || typeof rawAccent !== "string" || !rawAccent.trim()) {
    return "en-US";
  }
  const normalized = rawAccent.trim().toLowerCase();
  if (normalized === "en-us" || normalized === "us") return "en-US";
  if (normalized === "en-gb" || normalized === "uk") return "en-GB";
  return null;
}

/**
 * Verifies user authentication/ownership and resolves the exact target word
 * following Hub-EL's vocabulary source priority:
 * 1. `UserInventory.aiContent` (personal AI lesson vocabularies prioritized first)
 * 2. Shared `WikiCard.vocabularies` on the owned card (fallback when the target word
 *    belongs to an earlier lesson or another language on the same card)
 */
async function resolveOwnedVocabularyItem(
  userId: string,
  params: { cardId: number; word: string; vocabId?: number | null }
): Promise<ResolveOutcome> {
  if (!userId || typeof userId !== "string") {
    return {
      ok: false,
      statusCode: 401,
      code: "UNAUTHORIZED",
      error: "Chưa xác thực người dùng.",
    };
  }

  if (!Number.isInteger(params.cardId) || params.cardId <= 0) {
    return {
      ok: false,
      statusCode: 400,
      code: "INVALID_CARD_ID",
      error: "cardId phải là số nguyên dương hợp lệ.",
    };
  }

  const trimmedWord = typeof params.word === "string" ? params.word.trim() : "";
  if (!trimmedWord || trimmedWord.length > 100) {
    return {
      ok: false,
      statusCode: 400,
      code: "INVALID_WORD",
      error: "Từ vựng mục tiêu không hợp lệ.",
    };
  }

  const owned = await getDb().userInventory.findFirst({
    where: { userId, cardId: params.cardId },
    include: {
      card: {
        select: {
          id: true,
          title: true,
          rarity: true,
          aiContent: true,
          contentText: true,
          vocabularies: true,
        },
      },
    },
  });

  if (!owned || !owned.card) {
    return {
      ok: false,
      statusCode: 403,
      code: "FORBIDDEN",
      error: "Bạn không sở hữu thẻ bài chứa từ vựng này.",
    };
  }

  const card = owned.card;
  const sharedVocabs = Array.isArray(card.vocabularies) ? card.vocabularies : [];
  const targetLower = trimmedWord.toLowerCase();

  let personalSimplifiedText: string | null = null;
  let sharedSimplifiedText: string | null = null;
  let resolvedItem: ResolvedOwnedVocabulary | null = null;

  if (owned.aiContent && owned.aiContent !== "Chưa generate") {
    try {
      const parsed = JSON.parse(owned.aiContent) as {
        simplifiedText?: unknown;
        language?: unknown;
        vocabularies?: Array<{
          word?: unknown;
          meaning?: unknown;
          pos?: unknown;
          englishDesc?: unknown;
          language?: unknown;
        }>;
      };

      const lessonLanguage =
        typeof parsed?.language === "string" && parsed.language.trim()
          ? parsed.language.trim()
          : null;

      if (typeof parsed?.simplifiedText === "string") {
        personalSimplifiedText = parsed.simplifiedText;
      }

      if (Array.isArray(parsed?.vocabularies) && parsed.vocabularies.length > 0) {
        const foundIdx = parsed.vocabularies.findIndex(
          (pv) =>
            typeof pv?.word === "string" &&
            typeof pv?.meaning === "string" &&
            pv.word.trim().toLowerCase() === targetLower
        );

        if (foundIdx !== -1) {
          const pv = parsed.vocabularies[foundIdx];
          const pvWord = String(pv.word).trim();
          const matchedShared = sharedVocabs.find(
            (sv) => sv.word.trim().toLowerCase() === pvWord.toLowerCase()
          );
          const itemLanguage =
            (typeof pv.language === "string" && pv.language.trim()) ||
            lessonLanguage ||
            (typeof matchedShared?.language === "string" &&
            matchedShared.language.trim()
              ? matchedShared.language.trim()
              : null);

          resolvedItem = {
            vocabId: matchedShared
              ? matchedShared.id
              : card.id * 10000 + foundIdx + 1,
            cardId: card.id,
            cardTitle: card.title,
            word: pvWord,
            meaning: String(pv.meaning).trim(),
            pos: typeof pv.pos === "string" ? pv.pos : null,
            englishDesc:
              typeof pv.englishDesc === "string" ? pv.englishDesc : null,
            language: itemLanguage,
            readingSnippet: extractSentenceSnippet(personalSimplifiedText, pvWord),
          };
        }
      }
    } catch {
      // Ignore malformed personal JSON and fall back cleanly below
    }
  }

  if (card.aiContent && card.aiContent !== "Chưa generate") {
    try {
      const parsedCardAi = JSON.parse(card.aiContent) as {
        simplifiedText?: unknown;
      };
      if (typeof parsedCardAi?.simplifiedText === "string") {
        sharedSimplifiedText = parsedCardAi.simplifiedText;
      }
    } catch {
      // Ignore malformed shared JSON
    }
  }

  if (!resolvedItem && sharedVocabs.length > 0) {
    const sharedMatch =
      sharedVocabs.find((sv) => sv.word.trim().toLowerCase() === targetLower) ||
      (typeof params.vocabId === "number" && Number.isInteger(params.vocabId)
        ? sharedVocabs.find((sv) => sv.id === params.vocabId)
        : undefined);

    if (sharedMatch && sharedMatch.word.trim().toLowerCase() === targetLower) {
      resolvedItem = {
        vocabId: sharedMatch.id,
        cardId: card.id,
        cardTitle: card.title,
        word: sharedMatch.word.trim(),
        meaning: sharedMatch.meaning,
        pos: sharedMatch.pos || null,
        englishDesc: sharedMatch.englishDesc || null,
        language:
          typeof sharedMatch.language === "string" && sharedMatch.language.trim()
            ? sharedMatch.language.trim()
            : null,
        readingSnippet:
          extractSentenceSnippet(personalSimplifiedText, sharedMatch.word) ||
          extractSentenceSnippet(sharedSimplifiedText, sharedMatch.word),
      };
    }
  }

  if (!resolvedItem) {
    return {
      ok: false,
      statusCode: 404,
      code: "VOCABULARY_NOT_FOUND",
      error: "Không tìm thấy từ vựng này trong thẻ bài của bạn.",
    };
  }

  return { ok: true, item: resolvedItem };
}

export async function getVocabularyPronunciationMetadataService(
  userId: string,
  params: { cardId: number; word: string; vocabId?: number | null }
): Promise<
  | { success: true; data: VocabularyPronunciationMetadata }
  | { success: false; statusCode: number; code: string; error: string }
> {
  const resolved = await resolveOwnedVocabularyItem(userId, params);
  if (!resolved.ok) {
    return {
      success: false,
      statusCode: resolved.statusCode,
      code: resolved.code,
      error: resolved.error,
    };
  }

  const item = resolved.item;
  const langCheck = classifyVocabularyLanguage(item.language, item.word);
  const isEnglishEligible =
    langCheck.status === "supported" && isEnglishPracticeWord(item.word);
  const phonetics = extractReliablePhonetics(item.englishDesc);
  const capabilities = getPronunciationProvider().getSupportedCapabilities();

  return {
    success: true,
    data: {
      vocabId: item.vocabId,
      cardId: item.cardId,
      cardTitle: item.cardTitle,
      word: item.word,
      meaning: item.meaning,
      pos: item.pos,
      language: item.language,
      isEnglishEligible,
      languageSupportStatus: langCheck.status,
      languageSupportMessage: langCheck.message,
      contextSentence: phonetics.contextSentence,
      readingSnippet: item.readingSnippet,
      ipa: phonetics.ipa,
      ipaAvailable: phonetics.ipaAvailable,
      ipaSource: phonetics.ipaSource,
      syllables: phonetics.syllables,
      primaryStressIndex: phonetics.primaryStressIndex,
      rawPhoneticHint: phonetics.rawPhoneticHint,
      capabilities,
    },
  };
}

export async function assessVocabularyPronunciationService(
  userId: string,
  input: {
    cardId: number;
    word: string;
    vocabId?: number | null;
    accent?: string | null;
    audioBuffer: Buffer;
    declaredMime?: string | null;
    idempotencyKey?: string | null;
  }
): Promise<
  | { success: true; data: NormalizedPronunciationAssessment }
  | { success: false; statusCode: number; code: string; error: string }
> {
  const resolved = await resolveOwnedVocabularyItem(userId, {
    cardId: input.cardId,
    word: input.word,
    vocabId: input.vocabId,
  });

  if (!resolved.ok) {
    return {
      success: false,
      statusCode: resolved.statusCode,
      code: resolved.code,
      error: resolved.error,
    };
  }

  const accent = normalizeAccent(input.accent);
  if (!accent) {
    return {
      success: false,
      statusCode: 400,
      code: "INVALID_ACCENT",
      error: "Giọng mẫu không hợp lệ. Chỉ hỗ trợ en-US hoặc en-GB.",
    };
  }

  const item = resolved.item;
  const langCheck = classifyVocabularyLanguage(item.language, item.word);
  if (langCheck.status !== "supported") {
    const isSingleWord =
      item.word.trim().split(/\s+/).filter(Boolean).length <= 1;
    return {
      success: true,
      data: {
        assessmentStatus: langCheck.status,
        overallScore: null,
        accuracyScore: null,
        completenessScore: null,
        fluencyScore: null,
        prosodyScore: null,
        scoreBand: null,
        recognizedText: null,
        targetText: item.word,
        accent,
        isSingleWord,
        wordResults: [],
        phonemeResults: [],
        syllableResults: null,
        feedback: {
          headline:
            langCheck.status === "unknown_language"
              ? "Chưa xác định được ngôn ngữ"
              : "Chưa hỗ trợ",
          summary:
            langCheck.message ||
            "Ngôn ngữ này hiện chưa được hỗ trợ đánh giá phát âm.",
          syllableNote: null,
          stressNote: null,
          phonemeTips: [],
          nextAttemptTips: [
            "Hiện tại hệ thống chỉ hỗ trợ đánh giá phát âm tiếng Anh.",
          ],
        },
        providerMetadata: {
          provider: "none",
          configured: true,
          recognitionStatus: langCheck.status,
        },
      },
    };
  }

  const audioValidation = validatePronunciationAudioBuffer(
    input.audioBuffer,
    input.declaredMime
  );
  if (!audioValidation.ok) {
    return {
      success: false,
      statusCode: audioValidation.statusCode,
      code: audioValidation.code,
      error: audioValidation.message,
    };
  }

  // Enforce idempotency / anti-duplicate submission lock
  const cleanIdempotency = input.idempotencyKey?.trim();
  const dedupDigest = cleanIdempotency
    ? `idem:${cleanIdempotency}`
    : `sha:${crypto.createHash("sha256").update(input.audioBuffer).digest("hex").slice(0, 24)}`;
  const dedupKey = `${userId}:${item.cardId}:${item.word.toLowerCase()}:${accent}:${dedupDigest}`;

  const now = Date.now();
  const dedupMap = getDedupMap();
  const inFlightSet = getInFlightSet();
  pruneDedupMap(dedupMap, now);

  if (inFlightSet.has(dedupKey) || (cleanIdempotency && (dedupMap.get(dedupKey) ?? 0) > now)) {
    return {
      success: false,
      statusCode: 409,
      code: "DUPLICATE_SUBMISSION",
      error: "Yêu cầu đánh giá đang được xử lý hoặc bị gửi trùng lặp.",
    };
  }

  inFlightSet.add(dedupKey);
  if (cleanIdempotency) {
    dedupMap.set(dedupKey, now + DEDUP_WINDOW_MS);
  }

  try {
    const provider = getPronunciationProvider();
    const assessment = await provider.assess({
      audioBuffer: input.audioBuffer,
      mimeType: audioValidation.mimeType,
      referenceText: item.word,
      accent,
      durationMs: audioValidation.durationMs,
    });

    return {
      success: true,
      data: assessment,
    };
  } finally {
    inFlightSet.delete(dedupKey);
    // Audio buffer is never persisted to disk or logged; references go out of scope here.
  }
}

export async function getReferencePronunciationAudioService(
  userId: string,
  params: { cardId: number; word: string; vocabId?: number | null; accent?: string | null }
): Promise<
  | { success: true; audioBuffer: Buffer; contentType: string; accent: PronunciationAccent; provider: string }
  | { success: false; statusCode: number; code: string; error: string }
> {
  const resolved = await resolveOwnedVocabularyItem(userId, {
    cardId: params.cardId,
    word: params.word,
    vocabId: params.vocabId,
  });
  if (!resolved.ok) {
    return {
      success: false,
      statusCode: resolved.statusCode,
      code: resolved.code,
      error: resolved.error,
    };
  }

  const item = resolved.item;
  const langCheck = classifyVocabularyLanguage(item.language, item.word);
  if (langCheck.status !== "supported") {
    return {
      success: false,
      statusCode: 400,
      code:
        langCheck.status === "unknown_language"
          ? "UNKNOWN_LANGUAGE"
          : "UNSUPPORTED_LANGUAGE",
      error:
        langCheck.message ||
        "Chỉ hỗ trợ phát âm mẫu máy chủ cho từ vựng tiếng Anh.",
    };
  }

  const accent = normalizeAccent(params.accent);
  if (!accent) {
    return {
      success: false,
      statusCode: 400,
      code: "INVALID_ACCENT",
      error: "Giọng mẫu không hợp lệ. Chỉ hỗ trợ en-US hoặc en-GB.",
    };
  }

  const provider = getPronunciationProvider();
  if (!provider.getReferenceAudio) {
    return {
      success: false,
      statusCode: 503,
      code: "UNCONFIGURED",
      error: "Chưa cấu hình dịch vụ phát âm mẫu từ máy chủ.",
    };
  }

  const result = await provider.getReferenceAudio({
    text: item.word,
    accent,
  });

  if (!result.ok) {
    return {
      success: false,
      statusCode: result.code === "UNCONFIGURED" ? 503 : result.code === "TIMEOUT" ? 504 : 502,
      code: result.code,
      error: result.message,
    };
  }

  return {
    success: true,
    audioBuffer: result.audioBuffer,
    contentType: result.contentType,
    accent: result.accent,
    provider: result.provider,
  };
}
