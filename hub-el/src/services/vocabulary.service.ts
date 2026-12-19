// src/services/vocabulary.service.ts
import { prisma } from "@/lib/prisma";

export interface VocabularyItem {
  id: number;
  word: string;
  meaning: string;
  pronunciation?: string | null;
  pos?: string | null;
  englishDesc?: string | null;
  language?: string | null;
  cardId: number;
  cardTitle: string;
  rarity?: string;
  createdAt?: Date;
}

const CANONICAL_VOCAB_LANGUAGE_MAP: Array<[string, string[]]> = [
  ["Tiếng Anh", ["en", "en-us", "en-gb", "en_us", "en_gb", "english", "tieng anh", "tiếng anh"]],
  ["Tiếng Nhật", ["ja", "jp", "ja-jp", "japanese", "tieng nhat", "tiếng nhật"]],
  ["Tiếng Hàn", ["ko", "kr", "ko-kr", "korean", "tieng han", "tiếng hàn"]],
  ["Tiếng Trung", ["zh", "cn", "zh-cn", "zh-tw", "chinese", "tieng trung", "tiếng trung"]],
  ["Tiếng Pháp", ["fr", "fr-fr", "french", "tieng phap", "tiếng pháp"]],
  ["Tiếng Đức", ["de", "de-de", "german", "tieng duc", "tiếng đức"]],
];

function normalizeVocabularyLanguage(raw?: string | null): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "Tiếng Anh";
  const lower = trimmed.toLowerCase();
  for (const [canonical, aliases] of CANONICAL_VOCAB_LANGUAGE_MAP) {
    if (aliases.includes(lower)) return canonical;
  }
  return trimmed;
}

function buildVocabDedupKey(word: string, language: string): string {
  return `${word.trim().toLowerCase()}|${normalizeVocabularyLanguage(language).toLowerCase()}`;
}

export async function getUserVocabularyService(
  userId: string,
  options?: {
    search?: string;
    language?: string;
    sort?: "asc" | "desc";
    page?: number;
    limit?: number;
  }
) {
  try {
    if (!userId) {
      return { success: false, error: "Chưa xác thực người dùng." };
    }

    const {
      search = "",
      language = "",
      sort = "asc",
      page = 1,
      limit = 50,
    } = options || {};

    // 1. Chỉ lấy các thẻ bài mà user đang sở hữu trong kho đồ (Đảm bảo User Isolation)
    const inventory = await prisma.userInventory.findMany({
      where: { userId },
      select: {
        aiContent: true,
        card: {
          select: {
            id: true,
            title: true,
            rarity: true,
            vocabularies: true,
          },
        },
      },
    });

    const allVocabs: VocabularyItem[] = [];

    inventory.forEach((item) => {
      if (!item.card) return;
      const cardVocabs = item.card.vocabularies || [];
      const seenWordLangKeys = new Set<string>();

      if (item.aiContent && item.aiContent !== "Chưa generate") {
        try {
          const parsed = JSON.parse(item.aiContent) as {
            language?: string;
            vocabularies?: Array<{
              word?: string;
              meaning?: string;
              pos?: string;
              englishDesc?: string;
              language?: string;
            }>;
          };
          const lessonLanguage =
            typeof parsed?.language === "string" && parsed.language.trim()
              ? parsed.language.trim()
              : null;

          if (Array.isArray(parsed?.vocabularies) && parsed.vocabularies.length > 0) {
            parsed.vocabularies.forEach((pv, idx) => {
              if (!pv?.word || !pv?.meaning) return;
              const pvWordLower = pv.word.trim().toLowerCase();
              const pvLangNormalized = pv.language?.trim()
                ? normalizeVocabularyLanguage(pv.language)
                : null;
              const matched =
                (pvLangNormalized
                  ? cardVocabs.find(
                      (cv) =>
                        cv.word.trim().toLowerCase() === pvWordLower &&
                        normalizeVocabularyLanguage(cv.language) === pvLangNormalized
                    )
                  : undefined) ||
                cardVocabs.find((cv) => cv.word.trim().toLowerCase() === pvWordLower);

              const resolvedLanguage = normalizeVocabularyLanguage(
                pv.language?.trim() || lessonLanguage || matched?.language || "Tiếng Anh"
              );
              const dedupKey = buildVocabDedupKey(pv.word, resolvedLanguage);
              if (seenWordLangKeys.has(dedupKey)) return;
              seenWordLangKeys.add(dedupKey);

              allVocabs.push({
                id: matched ? matched.id : item.card.id * 10000 + idx + 1,
                word: pv.word,
                meaning: pv.meaning,
                pronunciation: null,
                pos: pv.pos || null,
                englishDesc: pv.englishDesc || null,
                language: resolvedLanguage,
                cardId: item.card.id,
                cardTitle: item.card.title,
                rarity: item.card.rarity,
              });
            });
          }
        } catch {
          // Fallback to shared vocabularies below
        }
      }

      if (cardVocabs.length > 0) {
        cardVocabs.forEach((v) => {
          if (!v.word || !v.meaning) return;
          const resolvedLanguage = normalizeVocabularyLanguage(v.language || "Tiếng Anh");
          const dedupKey = buildVocabDedupKey(v.word, resolvedLanguage);
          if (seenWordLangKeys.has(dedupKey)) return;
          seenWordLangKeys.add(dedupKey);

          allVocabs.push({
            id: v.id,
            word: v.word,
            meaning: v.meaning,
            pronunciation: null,
            pos: v.pos || null,
            englishDesc: v.englishDesc || null,
            language: resolvedLanguage,
            cardId: item.card.id,
            cardTitle: item.card.title,
            rarity: item.card.rarity,
          });
        });
      }
    });

    // 2. Lọc theo từ khóa tìm kiếm (search)
    let filtered = allVocabs;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (v) =>
          v.word.toLowerCase().includes(q) ||
          v.meaning.toLowerCase().includes(q) ||
          v.cardTitle.toLowerCase().includes(q)
      );
    }

    // 3. Lọc theo ngôn ngữ nếu có
    if (language.trim() && language !== "Tất cả" && language !== "ALL") {
      const langLower = language.trim().toLowerCase();
      filtered = filtered.filter((v) => {
        const itemLang = (v.language || "tiếng anh").toLowerCase();
        if (itemLang === langLower) return true;
        if (langLower.includes("anh") && (itemLang === "en" || itemLang.includes("english") || itemLang.includes("tiếng anh"))) return true;
        if (langLower.includes("nhật") && (itemLang === "ja" || itemLang.includes("japanese") || itemLang.includes("tiếng nhật"))) return true;
        if (langLower.includes("hàn") && (itemLang === "ko" || itemLang.includes("korean") || itemLang.includes("tiếng hàn"))) return true;
        if (langLower.includes("trung") && (itemLang === "zh" || itemLang.includes("chinese") || itemLang.includes("tiếng trung"))) return true;
        if (langLower.includes("pháp") && (itemLang === "fr" || itemLang.includes("french") || itemLang.includes("tiếng pháp"))) return true;
        if (langLower.includes("đức") && (itemLang === "de" || itemLang.includes("german") || itemLang.includes("tiếng đức"))) return true;
        const text = `${v.word} ${v.meaning} ${v.cardTitle}`.toLowerCase();
        return text.includes(langLower);
      });
    }

    // 4. Sắp xếp thứ tự A-Z hoặc Z-A
    filtered.sort((a, b) => {
      const cmp = a.word.localeCompare(b.word);
      return sort === "desc" ? -cmp : cmp;
    });

    // 5. Phân trang
    const total = filtered.length;
    const safePage = Math.max(1, Number.isFinite(page) ? page : 1);
    const safeLimit = Math.max(1, Math.min(5000, Number.isFinite(limit) ? limit : 50));
    const totalPages = Math.ceil(total / safeLimit) || 1;
    const startIndex = (safePage - 1) * safeLimit;
    const pagedData = filtered.slice(startIndex, startIndex + safeLimit);

    return {
      success: true,
      data: {
        items: pagedData,
        pagination: {
          total,
          page: safePage,
          limit: safeLimit,
          totalPages,
          hasNextPage: safePage < totalPages,
          hasPrevPage: safePage > 1,
        },
      },
    };
  } catch (error: any) {
    console.error("LỖI GET VOCABULARY SERVICE:", error);
    return {
      success: false,
      error: error.message || "Lỗi hệ thống khi tải từ vựng.",
    };
  }
}

export async function getVocabularyDetailService(
  userId: string,
  vocabId: number
) {
  try {
    const vocab = await prisma.vocabulary.findUnique({
      where: { id: vocabId },
      include: {
        card: {
          select: {
            id: true,
            title: true,
            rarity: true,
            imageUrl: true,
          },
        },
      },
    });

    if (!vocab) {
      return { success: false, error: "Từ vựng không tồn tại." };
    }

    // Kiểm tra xem user có sở hữu thẻ chứa từ vựng này không
    const owned = await prisma.userInventory.findFirst({
      where: { userId, cardId: vocab.cardId },
    });

    if (!owned) {
      return {
        success: false,
        error: "Bạn chưa mở khóa thẻ bài chứa từ vựng này.",
      };
    }

    return {
      success: true,
      data: {
        id: vocab.id,
        word: vocab.word,
        meaning: vocab.meaning,
        pronunciation: null,
        pos: vocab.pos || null,
        englishDesc: vocab.englishDesc || null,
        language: vocab.language || "Tiếng Anh",
        cardId: vocab.card.id,
        cardTitle: vocab.card.title,
        rarity: vocab.card.rarity,
        imageUrl: vocab.card.imageUrl,
      },
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi tra cứu chi tiết từ vựng.",
    };
  }
}

export async function getVocabularyContextService(
  userId: string,
  cardId: number,
  targetWord: string
) {
  try {
    if (!userId) {
      return { success: false, error: "Chưa xác thực người dùng." };
    }

    // Kiểm tra quyền sở hữu thẻ
    const owned = await prisma.userInventory.findFirst({
      where: { userId, cardId },
      include: {
        card: {
          include: {
            attempts: {
              where: { userId },
              orderBy: { createdAt: "desc" },
              take: 5,
            },
          },
        },
      },
    });

    if (!owned || !owned.card) {
      return {
        success: false,
        error: "Bạn không sở hữu thẻ bài này để xem ngữ cảnh bài học.",
      };
    }

    const card = owned.card;
    let foundText = "";
    const searchTarget = targetWord.trim().toLowerCase();

    // 1. Tìm trong bài học cá nhân (UserInventory.aiContent), fallback sang bài chung (card.aiContent)
    try {
      const rawPersonal = owned.aiContent;
      if (rawPersonal && rawPersonal !== "Chưa generate") {
        const ai = JSON.parse(rawPersonal);
        if (
          ai.simplifiedText &&
          ai.simplifiedText.toLowerCase().includes(searchTarget)
        ) {
          foundText = ai.simplifiedText;
        }
      }
      if (!foundText && card.aiContent && card.aiContent !== "Chưa generate") {
        const ai = JSON.parse(card.aiContent);
        if (
          ai.simplifiedText &&
          ai.simplifiedText.toLowerCase().includes(searchTarget)
        ) {
          foundText = ai.simplifiedText;
        }
      }
    } catch {
      // Ignore malformed JSON in aiContent
    }

    // 2. Nếu bài mới nhất không có, lục lại lịch sử attempts (lessonSnapshot.simplifiedText)
    if (!foundText && card.attempts && card.attempts.length > 0) {
      for (const att of card.attempts) {
        if (!att.lessonSnapshot) continue;
        try {
          const snapshot = JSON.parse(att.lessonSnapshot) as {
            simplifiedText?: unknown;
            passageText?: unknown;
          };
          const candidate =
            typeof snapshot?.simplifiedText === "string"
              ? snapshot.simplifiedText
              : typeof snapshot?.passageText === "string"
                ? snapshot.passageText
                : "";
          if (candidate && candidate.toLowerCase().includes(searchTarget)) {
            foundText = candidate;
            break;
          }
        } catch {
          // Ignore malformed JSON in historical lessonSnapshot
        }
      }
    }

    // 3. Nếu vẫn không thấy, dùng contentText gốc của thẻ bài Wiki
    if (!foundText && card.contentText) {
      foundText = card.contentText;
    }

    return {
      success: true,
      data: {
        cardId: card.id,
        cardTitle: card.title,
        rarity: card.rarity,
        targetWord,
        simplifiedText: foundText,
        found: foundText.toLowerCase().includes(searchTarget),
      },
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi lấy ngữ cảnh bài học từ vựng.",
    };
  }
}

