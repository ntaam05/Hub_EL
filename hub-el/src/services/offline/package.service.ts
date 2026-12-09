import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { isAdaptiveEnabled, MASTERY_STATUS } from "@/lib/adaptive";
import { getUserVocabularyService } from "@/services/vocabulary.service";

export const UNGENERATED_LESSON = "Chưa generate";
export const CHOICE_QUIZ_TYPES = new Set(["multiple_choice", "guess_meaning", "true_false", "main_idea", "inference"]);
const MAX_VOCAB_PAGES = 60;
const VOCAB_PAGE_SIZE = 100;
const MAX_LESSON_QUIZZES = 50;
const MAX_LESSON_VOCAB = 200;
const MAX_TEXT = 20000;
const MAX_SHORT = 1000;

export type OfflineAnswerMode = "CHOICE" | "TEXT";

export interface OfflineLessonQuiz {
  type: string;
  answerMode: OfflineAnswerMode;
  targetWord: string | null;
  question: string;
  options: string[];
  correctAnswers: string[];
  explanation: string;
}

export interface OfflineLessonVocabulary {
  word: string;
  pos: string | null;
  meaning: string;
  englishDesc: string | null;
  language: string | null;
}

export interface OfflineLesson {
  simplifiedText: string;
  vocabularies: OfflineLessonVocabulary[];
  quizzes: OfflineLessonQuiz[];
}

export interface OfflineWikiCardMeta {
  cardId: number;
  title: string;
  rarity: string;
  imageUrl: string | null;
  totalStars: number;
  currentStar: number;
  isCompleted: boolean;
  hasLesson: boolean;
  version: string | null;
}

export interface OfflineWikiPackage extends OfflineWikiCardMeta {
  lesson: OfflineLesson;
}

export interface OfflineVocabularyItem {
  id: number;
  word: string;
  meaning: string;
  pos: string | null;
  englishDesc: string | null;
  language: string | null;
  cardId: number;
  cardTitle: string;
}

export interface OfflineVocabularyPackage {
  version: string;
  count: number;
  items: OfflineVocabularyItem[];
}

export interface OfflineManifest {
  generatedAt: string;
  wikiCards: OfflineWikiCardMeta[];
  vocabulary: { count: number; version: string };
  practice: { available: boolean };
}

const str = (v: unknown, max = MAX_SHORT): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

export function versionOf(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

export function parseLesson(raw: string | null | undefined): OfflineLesson | null {
  if (!raw || raw === UNGENERATED_LESSON) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const obj = parsed as Record<string, unknown>;
  const simplifiedText = str(obj.simplifiedText, MAX_TEXT);
  if (!simplifiedText) return null;

  const vocabularies: OfflineLessonVocabulary[] = (Array.isArray(obj.vocabularies) ? obj.vocabularies : [])
    .slice(0, MAX_LESSON_VOCAB)
    .flatMap((v) => {
      const item = (v ?? {}) as Record<string, unknown>;
      const word = str(item.word);
      const meaning = str(item.meaning);
      return word && meaning ? [{ word, meaning, pos: str(item.pos), englishDesc: str(item.englishDesc, MAX_TEXT), language: str(item.language) }] : [];
    });

  const quizzes: OfflineLessonQuiz[] = (Array.isArray(obj.quizzes) ? obj.quizzes : [])
    .slice(0, MAX_LESSON_QUIZZES)
    .flatMap((q) => {
      const item = (q ?? {}) as Record<string, unknown>;
      const question = str(item.question, MAX_TEXT);
      const type = str(item.type) ?? "multiple_choice";
      const options = (Array.isArray(item.options) ? item.options : []).map((o) => str(o)).filter((o): o is string => o !== null);
      const rawCorrect = Array.isArray(item.correctAnswers) ? item.correctAnswers : [item.correctAnswers];
      const correctAnswers = rawCorrect.map((a) => str(typeof a === "number" ? String(a) : a)).filter((a): a is string => a !== null);
      if (!question || correctAnswers.length === 0) return [];
      const answerMode: OfflineAnswerMode = CHOICE_QUIZ_TYPES.has(type) ? "CHOICE" : "TEXT";
      if (answerMode === "CHOICE") {
        const lowered = new Set(options.map((o) => o.toLowerCase()));
        if (options.length < 2 || !correctAnswers.some((a) => lowered.has(a.toLowerCase()))) return [];
      }
      return [{ type, answerMode, targetWord: str(item.targetWord), question, options, correctAnswers, explanation: str(item.explanation, MAX_TEXT) ?? "" }];
    });

  return { simplifiedText, vocabularies, quizzes };
}

export function gradeLessonAnswer(quiz: Pick<OfflineLessonQuiz, "answerMode" | "options" | "correctAnswers">, answer: unknown): boolean {
  let text = "";
  if (typeof answer === "number" && quiz.answerMode === "CHOICE" && quiz.options[answer] !== undefined) text = quiz.options[answer];
  else if (answer !== null && answer !== undefined) text = String(answer);
  const normalized = text.trim().toLowerCase();
  return normalized !== "" && quiz.correctAnswers.some((a) => a.trim().toLowerCase() === normalized);
}

async function ownedCards(userId: string, cardId?: number) {
  return prisma.userInventory.findMany({
    where: { userId, ...(cardId !== undefined ? { cardId } : {}) },
    orderBy: { acquiredAt: "desc" },
    select: {
      currentStar: true,
      isCompleted: true,
      card: { select: { id: true, title: true, rarity: true, imageUrl: true, totalStars: true, aiContent: true } },
    },
  });
}

type OwnedCard = Awaited<ReturnType<typeof ownedCards>>[number];

function lessonOf(row: OwnedCard): OfflineLesson | null {
  return parseLesson(row.card.aiContent);
}

function toMeta(row: OwnedCard, lesson: OfflineLesson | null): OfflineWikiCardMeta {
  return {
    cardId: row.card.id,
    title: row.card.title,
    rarity: row.card.rarity,
    imageUrl: row.card.imageUrl,
    totalStars: row.card.totalStars,
    currentStar: row.currentStar,
    isCompleted: row.isCompleted,
    hasLesson: lesson !== null,
    version: lesson ? versionOf(lesson) : null,
  };
}

function toPackage(row: OwnedCard): OfflineWikiPackage {
  const lesson = lessonOf(row);
  return { ...toMeta(row, lesson), lesson: lesson ?? { simplifiedText: "", vocabularies: [], quizzes: [] } };
}

export async function getOfflineWikiPackage(userId: string, cardId: number): Promise<OfflineWikiPackage | null> {
  const [row] = await ownedCards(userId, cardId);
  return row ? toPackage(row) : null;
}

export async function getOfflineVocabulary(userId: string): Promise<OfflineVocabularyPackage> {
  const items: OfflineVocabularyItem[] = [];
  for (let page = 1; page <= MAX_VOCAB_PAGES; page++) {
    const res = await getUserVocabularyService(userId, { page, limit: VOCAB_PAGE_SIZE, sort: "asc" });
    if (!res.success || !res.data) throw new Error(typeof res.error === "string" ? res.error : "Không tải được từ vựng.");
    for (const v of res.data.items) {
      items.push({
        id: v.id,
        word: v.word,
        meaning: v.meaning,
        pos: v.pos ?? null,
        englishDesc: v.englishDesc ?? null,
        language: v.language ?? null,
        cardId: v.cardId,
        cardTitle: v.cardTitle,
      });
    }
    if (page >= res.data.pagination.totalPages) break;
  }
  return { version: versionOf(items), count: items.length, items };
}

export async function getOfflineManifest(userId: string, now = Date.now()): Promise<OfflineManifest> {
  const [rows, vocabulary, hasWeakTopic] = await Promise.all([
    ownedCards(userId),
    getOfflineVocabulary(userId),
    isAdaptiveEnabled()
      ? prisma.userTopicMastery.count({ where: { userId, status: { in: [MASTERY_STATUS.WEAK, MASTERY_STATUS.LEARNING] } } }).then((n) => n > 0)
      : Promise.resolve(false),
  ]);
  return {
    generatedAt: new Date(now).toISOString(),
    wikiCards: rows.map((r) => toMeta(r, lessonOf(r))),
    vocabulary: { count: vocabulary.count, version: vocabulary.version },
    practice: { available: hasWeakTopic },
  };
}
