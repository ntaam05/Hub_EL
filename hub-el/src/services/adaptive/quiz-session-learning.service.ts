import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isAdaptiveEnabled, LEARNING_SOURCE, normalizeDifficulty, normalizeTopicName, OPTION_LETTERS, sanitizeTopicHints } from "@/lib/adaptive";
import { callGeminiJson } from "./insight.service";
import { recordLearningEvents, type LearningAnswer, type TopicSessionChange } from "./mastery.service";
import { attachQuestionBank, prepareAdaptiveQuizContext, QUESTION_SOURCE, type AdaptiveQuizContext } from "./question-bank.service";

const MAX_QUESTIONS = 50;
const MAX_ID_LENGTH = 50;
const MAX_PROMPT_TEXT = 300;
const RECEIPT_OP = "QUIZ_SESSION";
const PENDING = "PENDING";

export interface QuizSessionLearningInput {
  userId: string;
  sessionId: string;
  youtubeVideoId: string;
  questions: unknown;
  verifiedAnswers: unknown;
  defaultDifficulty?: number;
}

export type QuizSessionLearningResult =
  | { status: "DISABLED" | "ALREADY_RECORDED" | "NO_ANSWERS" }
  | { status: "RECORDED"; recorded: number; aiTopics: boolean; changes: TopicSessionChange[] };

interface SessionQuestion {
  id: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  difficulty: number;
  topic: string | null;
}

interface SessionAnswer {
  question: SessionQuestion;
  selectedIndex: number;
}

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const letterIndex = (v: unknown) => OPTION_LETTERS.indexOf(text(v).toUpperCase() as (typeof OPTION_LETTERS)[number]);
const validId = (v: unknown) => {
  const id = text(v);
  return id && id.length <= MAX_ID_LENGTH ? id : null;
};

export function parseSessionQuestions(raw: unknown, defaultDifficulty?: number): SessionQuestion[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: SessionQuestion[] = [];
  for (const item of raw.slice(0, MAX_QUESTIONS)) {
    if (!item || typeof item !== "object") continue;
    const q = item as Record<string, unknown>;
    const id = validId(q.id);
    const questionText = text(q.questionText);
    const options = OPTION_LETTERS.map((l) => text(q[`option${l}`]));
    const correctIndex = letterIndex(q.correctAnswer);
    if (!id || seen.has(id) || !questionText || options.some((o) => !o) || correctIndex < 0) continue;
    seen.add(id);
    result.push({
      id,
      questionText,
      options,
      correctIndex,
      explanation: text(q.explanation) || null,
      difficulty: normalizeDifficulty(typeof q.difficultyLevel === "number" ? q.difficultyLevel : defaultDifficulty),
      topic: normalizeTopicName(q.topic),
    });
  }
  return result;
}

export function matchSessionAnswers(questions: SessionQuestion[], raw: unknown): SessionAnswer[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map(questions.map((q) => [q.id, q]));
  const used = new Set<string>();
  const result: SessionAnswer[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const question = byId.get(text(a.questionId));
    const selectedIndex = letterIndex(a.selectedOption);
    if (!question || used.has(question.id) || selectedIndex < 0) continue;
    used.add(question.id);
    if (typeof a.isCorrect === "boolean" && a.isCorrect !== (selectedIndex === question.correctIndex)) {
      console.warn(`[adaptive] quiz-session: isCorrect lệch với đáp án của câu ${question.id}, dùng kết quả tự chấm`);
    }
    result.push({ question, selectedIndex });
  }
  return result;
}

export function buildTopicClassifierPrompt(questions: SessionQuestion[], topicHints: string[]): string {
  const hints = sanitizeTopicHints(topicHints);
  const list = questions.map((q, i) => `${i + 1}. ${q.questionText.slice(0, MAX_PROMPT_TEXT)}`).join("\n");
  return `Bạn phân loại câu hỏi trắc nghiệm theo chủ đề kiến thức.

Với mỗi câu hỏi dưới đây, cho biết tên ngắn gọn (2-6 từ) của chủ đề kiến thức cụ thể mà câu hỏi kiểm tra (ví dụ: "Con trỏ C++", "Thì hiện tại hoàn thành", "Định luật Ohm").
${hints.length ? `Ưu tiên dùng ĐÚNG NGUYÊN VĂN một tên trong danh sách chủ đề đã có: ${hints.map((h) => `"${h}"`).join(", ")}. Chỉ đặt tên mới khi không có tên nào phù hợp.\n` : ""}
Câu hỏi:
${list}

Chỉ trả về JSON: {"topics": ["chủ đề câu 1", "chủ đề câu 2", ...]} với đúng ${questions.length} phần tử theo thứ tự.`;
}

export async function classifyTopics(questions: SessionQuestion[], ctx: AdaptiveQuizContext): Promise<(string | null)[]> {
  const raw = await callGeminiJson(buildTopicClassifierPrompt(questions, ctx.topicHints));
  const topics = raw && typeof raw === "object" ? (raw as { topics?: unknown }).topics : null;
  if (!Array.isArray(topics)) throw new Error("Phản hồi phân loại chủ đề không hợp lệ");
  return questions.map((_, i) => normalizeTopicName(topics[i]));
}

async function claimReceipt(userId: string, sessionId: string): Promise<boolean> {
  try {
    await prisma.syncReceipt.create({ data: { clientOpId: `qsession:${sessionId}`, userId, opType: RECEIPT_OP, resultJson: PENDING } });
    return true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

export async function recordQuizSessionLearning(input: QuizSessionLearningInput): Promise<QuizSessionLearningResult> {
  if (!isAdaptiveEnabled()) return { status: "DISABLED" };
  const sessionId = validId(input.sessionId);
  const youtubeVideoId = validId(input.youtubeVideoId);
  if (!sessionId || !youtubeVideoId || !text(input.userId)) throw new Error("Thiếu userId, sessionId hoặc youtubeVideoId");

  const answers = matchSessionAnswers(parseSessionQuestions(input.questions, input.defaultDifficulty), input.verifiedAnswers);
  if (answers.length === 0) return { status: "NO_ANSWERS" };
  if (!(await claimReceipt(input.userId, sessionId))) return { status: "ALREADY_RECORDED" };

  let recorded = false;
  try {
    const ctx = await prepareAdaptiveQuizContext(youtubeVideoId, QUESTION_SOURCE.VIDEO);
    const questions = answers.map((a) => a.question);
    let aiTopics = false;
    if (questions.some((q) => !q.topic)) {
      try {
        const topics = await classifyTopics(questions, ctx);
        questions.forEach((q, i) => {
          q.topic = q.topic ?? topics[i];
        });
        aiTopics = true;
      } catch (error) {
        console.warn("[adaptive] quiz-session: phân loại chủ đề thất bại, dùng chủ đề mặc định:", error instanceof Error ? error.message : error);
      }
    }

    const bankIdByQuestion = new Map<string, number>();
    const byDifficulty = new Map<number, SessionQuestion[]>();
    for (const q of questions) byDifficulty.set(q.difficulty, [...(byDifficulty.get(q.difficulty) ?? []), q]);
    for (const [difficulty, group] of byDifficulty) {
      const raw = group.map((q) => ({
        questionText: q.questionText,
        options: q.options,
        correctAnswer: OPTION_LETTERS[q.correctIndex],
        explanation: q.explanation,
        topic: q.topic,
      }));
      const enriched = await attachQuestionBank(raw, ctx, { sourceType: QUESTION_SOURCE.VIDEO, sourceRefId: youtubeVideoId, difficulty });
      enriched.forEach((item, i) => {
        const id = (item as { questionId?: unknown }).questionId;
        if (typeof id === "number") bankIdByQuestion.set(group[i].id, id);
      });
    }

    const bankRows = await prisma.questionBankItem.findMany({
      where: { id: { in: [...bankIdByQuestion.values()] } },
      select: { id: true, topicId: true },
    });
    const topicByBankId = new Map(bankRows.map((r) => [r.id, r.topicId]));
    const learning: LearningAnswer[] = [];
    for (const a of answers) {
      const questionId = bankIdByQuestion.get(a.question.id);
      const topicId = questionId === undefined ? null : topicByBankId.get(questionId);
      if (questionId === undefined || !topicId) continue;
      learning.push({ topicId, questionId, isCorrect: a.selectedIndex === a.question.correctIndex, difficulty: a.question.difficulty });
    }

    const changes = await recordLearningEvents({
      userId: input.userId,
      sessionId: `qs-${sessionId}`,
      source: LEARNING_SOURCE.VIDEO_QUIZ,
      answers: learning,
    });
    recorded = true;
    await prisma.syncReceipt.update({
      where: { clientOpId: `qsession:${sessionId}` },
      data: { resultJson: JSON.stringify({ recorded: learning.length, aiTopics }) },
    });
    return { status: "RECORDED", recorded: learning.length, aiTopics, changes };
  } catch (error) {
    if (!recorded) await prisma.syncReceipt.deleteMany({ where: { clientOpId: `qsession:${sessionId}`, resultJson: PENDING } }).catch(() => undefined);
    throw error;
  }
}

export async function recordQuizSessionLearningSafely(input: QuizSessionLearningInput): Promise<QuizSessionLearningResult | null> {
  try {
    return await recordQuizSessionLearning(input);
  } catch (error) {
    console.error("[adaptive] quiz-session:", error);
    return null;
  }
}
