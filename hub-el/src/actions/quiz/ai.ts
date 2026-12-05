"use server";

import { auth } from "@/lib/auth";
import {
  answerQuizQuestionService,
  generateNextAdaptiveQuestionService,
  getQuizSessionDetailService,
  startVideoQuizSessionService,
} from "@/services/quiz.service";

export async function startQuizSessionAction(input: {
  videoId: string;
  count?: number;
  adaptive?: boolean;
}) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return {
      success: false as const,
      code: "UNAUTHORIZED",
      error: "Vui lòng đăng nhập để sử dụng tính năng AI!",
    };
  }

  return startVideoQuizSessionService({
    userId,
    videoId: input.videoId,
    count: input.count,
    adaptive: input.adaptive,
  });
}

export async function answerQuizQuestionAction(input: {
  sessionId: string;
  questionId: string;
  selectedOption: string;
}) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return {
      success: false as const,
      code: "UNAUTHORIZED",
      error: "Vui lòng đăng nhập để trả lời câu hỏi!",
    };
  }

  return answerQuizQuestionService({
    userId,
    sessionId: input.sessionId,
    questionId: input.questionId,
    selectedOption: input.selectedOption,
  });
}

export async function nextQuizSessionQuestionAction(input: { sessionId: string }) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return {
      success: false as const,
      code: "UNAUTHORIZED",
      error: "Vui lòng đăng nhập để tạo câu hỏi tiếp theo!",
    };
  }

  return generateNextAdaptiveQuestionService({
    userId,
    sessionId: input.sessionId,
  });
}

export async function getQuizSessionAction(sessionId: string) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return {
      success: false as const,
      code: "UNAUTHORIZED",
      error: "Vui lòng đăng nhập để xem phiên làm bài!",
    };
  }

  return getQuizSessionDetailService({
    userId,
    sessionId,
  });
}
