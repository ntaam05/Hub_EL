import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { gradeAnswers, isAdaptiveEnabled, LEARNING_SOURCE, type GradableQuestion } from "@/lib/adaptive";
import { QUESTION_SOURCE } from "./question-bank.service";
import { recordLearningEvents, type TopicSessionChange } from "./mastery.service";

const MAX_ANSWERS = 100;
const DEFAULT_OPTIONS_COUNT = 4;

export interface VideoQuizRecordInput {
  userId: string;
  videoId: string;
  answers: unknown;
  clientCorrectCount: number;
  clientTotal: number;
}

export interface VideoQuizRecordResult {
  sessionId: string;
  correctCount: number;
  totalQuestions: number;
  matchesClient: boolean;
  changes: TopicSessionChange[];
}

function extractQuestionIds(answers: unknown): number[] {
  if (!Array.isArray(answers)) return [];
  const ids = new Set<number>();
  for (const a of answers.slice(0, MAX_ANSWERS)) {
    const raw = (a as { questionId?: unknown } | null)?.questionId;
    const id = typeof raw === "number" ? raw : Number(raw);
    if (Number.isInteger(id) && id > 0) ids.add(id);
  }
  return [...ids];
}

function optionsCountOf(optionsJson: string): number {
  try {
    const parsed: unknown = JSON.parse(optionsJson);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed.length : DEFAULT_OPTIONS_COUNT;
  } catch {
    return DEFAULT_OPTIONS_COUNT;
  }
}

function belongsToVideo(sourceRefId: string, videoId: string): boolean {
  return sourceRefId.length > 0 && (sourceRefId === videoId || videoId.includes(sourceRefId));
}

export async function recordVideoQuiz(input: VideoQuizRecordInput): Promise<VideoQuizRecordResult | null> {
  if (!isAdaptiveEnabled() || !input.userId || typeof input.videoId !== "string" || !input.videoId) return null;
  const ids = extractQuestionIds(input.answers);
  if (ids.length === 0) return null;

  const items = await prisma.questionBankItem.findMany({
    where: { id: { in: ids }, sourceType: QUESTION_SOURCE.VIDEO },
    select: { id: true, sourceRefId: true, topicId: true, difficulty: true, correctIndex: true, optionsJson: true },
  });
  const questions: GradableQuestion[] = items
    .filter((item) => belongsToVideo(item.sourceRefId, input.videoId))
    .map((item) => ({
      id: item.id,
      correctIndex: item.correctIndex,
      optionsCount: optionsCountOf(item.optionsJson),
      topicId: item.topicId,
      difficulty: item.difficulty,
    }));
  if (questions.length === 0) return null;

  const grading = gradeAnswers(questions, (input.answers as unknown[]).slice(0, MAX_ANSWERS));
  const sessionId = `vq-${randomUUID()}`;
  const answeredAt = new Date();
  const learningAnswers = grading.results
    .filter((r) => r.topicId !== null)
    .map((r) => ({
      topicId: r.topicId as number,
      questionId: r.questionId,
      difficulty: r.difficulty,
      isCorrect: r.isCorrect,
      answeredAt,
    }));

  const changes =
    learningAnswers.length > 0
      ? await recordLearningEvents({ userId: input.userId, sessionId, source: LEARNING_SOURCE.VIDEO_QUIZ, answers: learningAnswers })
      : [];

  const matchesClient = grading.totalQuestions === input.clientTotal && grading.correctCount === input.clientCorrectCount;
  if (!matchesClient) {
    console.warn("[adaptive] video quiz grading mismatch", {
      sessionId,
      videoId: input.videoId,
      server: { correct: grading.correctCount, total: grading.totalQuestions },
      client: { correct: input.clientCorrectCount, total: input.clientTotal },
    });
  }

  return { sessionId, correctCount: grading.correctCount, totalQuestions: grading.totalQuestions, matchesClient, changes };
}

export async function recordVideoQuizSafely(input: VideoQuizRecordInput): Promise<VideoQuizRecordResult | null> {
  try {
    return await recordVideoQuiz(input);
  } catch (error) {
    console.error("[adaptive] recordVideoQuiz:", error);
    return null;
  }
}
