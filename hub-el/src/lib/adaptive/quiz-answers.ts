import { OPTION_LETTERS } from "./question-parser";

export interface QuizAnswerPayload {
  questionId: number;
  selectedIndex: number | null;
}

const MAX_ANSWERS = 100;

function toSelectedIndex(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value !== "string") return null;
  const letter = value.trim().toUpperCase();
  const index = OPTION_LETTERS.indexOf(letter as (typeof OPTION_LETTERS)[number]);
  return index >= 0 ? index : null;
}

export function buildQuizAnswers(quizzes: unknown, userAnswers: unknown): QuizAnswerPayload[] | undefined {
  if (!Array.isArray(quizzes)) return undefined;
  const chosen = (userAnswers && typeof userAnswers === "object" ? userAnswers : {}) as Record<string, unknown>;
  const answers: QuizAnswerPayload[] = [];
  quizzes.forEach((q, i) => {
    const questionId = (q as { questionId?: unknown } | null)?.questionId;
    if (typeof questionId !== "number" || !Number.isInteger(questionId) || questionId <= 0) return;
    answers.push({ questionId, selectedIndex: toSelectedIndex(chosen[i]) });
  });
  return answers.length > 0 ? answers.slice(0, MAX_ANSWERS) : undefined;
}
