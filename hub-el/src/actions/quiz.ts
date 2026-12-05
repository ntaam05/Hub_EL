// src/actions/quiz.ts
"use server";

import { prisma } from "@/lib/prisma";
import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  generateWikiStudyService,
  verifyWikiStudyQuestionService,
  finishWikiStudyService,
  keepWikiCardStarService,
} from "@/services/wiki-study.service";

interface QuizConfig {
  numQs: number;
  types: string[];
  wordMin: number;
  wordMax: number;
  targetLanguage?: string;
  languageLevel?: string;
}

// Chức năng: Tạo bài giảng & câu hỏi AI qua WikiStudyService (luôn ẩn đáp án và giải thích)
export async function generateQuizFromWikiCard(
  userId: string,
  cardId: number,
  config: QuizConfig
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }

    const result = await generateWikiStudyService(
      guard.userId,
      {
        cardId,
        language: config.targetLanguage,
        level: config.languageLevel,
        numQs: config.numQs,
        wordMin: config.wordMin,
        wordMax: config.wordMax,
        quizTypes: config.types,
      },
      { hideAnswers: true }
    );

    if (!result.success) {
      return {
        success: false,
        code: result.error?.code,
        message: result.error?.message || "Không thể tạo bài học AI",
      };
    }

    return {
      success: true,
      data: {
        sessionId: result.data?.sessionId,
        sessionToken: result.data?.sessionToken,
        simplifiedText: result.data?.simplifiedText,
        vocabularies: result.data?.vocabularies,
        quizzes: result.data?.quizzes,
        aiEnergySpent: result.data?.aiEnergySpent,
        remainingEnergy: result.data?.remainingEnergy,
      },
    };
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Lỗi khi gọi AI tạo bài học",
    };
  }
}

// Chức năng: Kiểm tra đáp án 1 câu hỏi phía server khi người dùng nhấn "Xác nhận"
export async function checkWikiQuestionAnswerAction(input: {
  sessionId: string;
  sessionToken?: string;
  questionIndex: number;
  answer: string | number;
}) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }

    const res = await verifyWikiStudyQuestionService(guard.userId, input);
    if (!res.success) {
      return {
        success: false,
        code: res.error?.code,
        message: res.error?.message || "Không thể kiểm tra câu trả lời",
      };
    }

    return {
      success: true,
      data: res.data,
    };
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Lỗi kiểm tra đáp án",
    };
  }
}

// Chức năng: Chấm điểm server-side và lưu kết quả + phần thưởng nguyên tử một lần duy nhất
export async function finishWikiStudyAction(input: {
  sessionId: string;
  sessionToken?: string;
  answers: (string | number)[];
  isTimeout?: boolean;
}) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }

    const res = await finishWikiStudyService(guard.userId, input);
    if (!res.success) {
      return {
        success: false,
        code: res.error?.code,
        message: res.error?.message || "Không thể nộp bài học",
      };
    }

    return {
      success: true,
      data: res.data,
    };
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Lỗi nộp bài học",
    };
  }
}

// ĐÃ VÔ HIỆU HÓA (ISS-13): Không nhận score/isPass từ client
export async function addExpToUser(
  userId?: string,
  cardId?: number,
  correctAnswers?: number,
  isPass?: boolean
) {
  void userId;
  void cardId;
  void correctAnswers;
  void isPass;
  return {
    success: false,
    code: "DEPRECATED_ENDPOINT",
    message: "Luồng chấm điểm client đã bị tắt. Vui lòng sử dụng finishWikiStudyAction.",
  };
}

// Chức năng: Đổi 50 Xu để phục hồi lại sao của thẻ bị đánh rớt từ WikiQuizAttempt thực tế
export async function keepCardStar(
  userId: string,
  cardId: number,
  attemptId?: number
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }
    const authUserId = guard.userId;

    const targetAttempt = attemptId
      ? await prisma.wikiQuizAttempt.findFirst({
          where: { id: attemptId, userId: authUserId, cardId },
        })
      : await prisma.wikiQuizAttempt.findFirst({
          where: { userId: authUserId, cardId },
          orderBy: { createdAt: "desc" },
        });

    if (!targetAttempt) {
      return { success: false, message: "Không tìm thấy lượt làm bài hợp lệ để giữ sao!" };
    }

    const res = await keepWikiCardStarService(authUserId, targetAttempt.id);
    if (res.success) {
      return { success: true, data: res.data, message: "Bảo vệ sao thành công!" };
    }
    return { success: false, message: res.error?.message || "Không thể giữ sao" };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Lỗi máy chủ";
    return { success: false, message: `Lỗi hệ thống: ${message}` };
  }
}

// ĐÃ VÔ HIỆU HÓA (ISS-13): Lịch sử thi chỉ được ghi từ finishWikiStudyService
export async function saveWikiQuizHistory(
  userId?: string,
  cardId?: number,
  score?: number,
  correctCount?: number,
  totalQuizzes?: number,
  userAnswers?: string[],
  lessonSnapshot?: unknown
) {
  void userId;
  void cardId;
  void score;
  void correctCount;
  void totalQuizzes;
  void userAnswers;
  void lessonSnapshot;
  return {
    success: false,
    code: "DEPRECATED_ENDPOINT",
    message: "Luồng lưu lịch sử từ client đã bị tắt. Vui lòng sử dụng finishWikiStudyAction.",
  };
}
