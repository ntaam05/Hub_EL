"use server";

import { auth } from "@/lib/auth";
import { requireActiveUserAction } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { computePlaylistGrade } from "@/services/learning.service";
import {
  QUIZ_SESSION_MODE,
  QUIZ_SESSION_STATUS,
  createQuizSessionService,
  parseStoredQuestionsStrict,
  resolveSessionState,
  saveGeneratedQuestionsToSessionService,
  validateOptionKey,
  type VerifiedQuizAnswer,
} from "@/services/quiz-session.service";
import {
  finalizeAndSubmitQuizSessionService,
  getUserQuizHistoryService,
} from "@/services/quiz.service";
import { updateTaskProgressService } from "@/services/video-actions.service";
import { recordQuizSessionLearningSafely } from "@/services/adaptive/quiz-session-learning.service";

export async function getUserQuizHistoryAction() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return { success: false as const, error: "Vui lòng đăng nhập để xem lịch sử" };
  }

  return getUserQuizHistoryService(userId);
}

export async function submitQuizSessionAction(data: {
  sessionId: string;
  videoTitle?: string;
  channelName?: string;
  answers?: Array<{ questionId: string; selectedOption: string }>;
}) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return {
      success: false as const,
      code: "UNAUTHORIZED",
      error: "Vui lòng đăng nhập để nộp bài!",
    };
  }

  return finalizeAndSubmitQuizSessionService({
    userId,
    sessionId: data.sessionId,
    videoTitle: data.videoTitle,
    channelName: data.channelName,
    answers: data.answers,
  });
}

/**
 * Luồng nộp bài cũ tin tưởng điểm số/câu hỏi từ client đã bị vô hiệu hóa hoàn toàn
 * trong ISS-LEARNING-01 Phase 2. Mọi bài thi video phải đi qua QuizSession server-side.
 */
export async function saveQuizAttemptAction() {
  return {
    success: false as const,
    code: "LEGACY_FLOW_DISABLED",
    error: "Luồng nộp bài cũ dựa trên dữ liệu client đã bị vô hiệu hóa. Vui lòng dùng QuizSession.",
  };
}

export async function generateTopicReviewAction(data: { topic: string }) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, error: guard.error };
    }
    const userId = guard.userId;

    const playlistId = typeof data.topic === "string" ? data.topic.trim() : "";
    if (!playlistId) {
      return { success: false as const, error: "Thiếu mã khóa học!" };
    }

    const playlist = await prisma.favoritePlaylist.findFirst({
      where: { playlistId, userId },
    });
    if (!playlist) {
      return { success: false as const, error: "Bạn chưa lưu khóa học này!" };
    }

    const videoUrls = playlist.videoIds
      ? playlist.videoIds
          .split(",")
          .map((id) => id.trim())
          .filter((id) => id !== "")
      : [];

    const videos = await prisma.video.findMany({
      where: { youtubeUrl: { in: videoUrls } },
      select: { id: true },
    });
    const videoIds = videos.map((v) => v.id);

    const pastAttempts = await prisma.quizAttempt.findMany({
      where: { userId, videoId: { in: videoIds } },
      select: { questionsData: true },
    });

    const questionPool: any[] = [];
    pastAttempts.forEach((attempt) => {
      if (attempt.questionsData) {
        try {
          const qs =
            typeof attempt.questionsData === "string"
              ? JSON.parse(attempt.questionsData)
              : attempt.questionsData;
          if (Array.isArray(qs)) questionPool.push(...qs);
        } catch {
          // ignore malformed legacy snapshot
        }
      }
    });

    questionPool.sort(() => 0.5 - Math.random());

    const finalQuizzes = questionPool.slice(0, 30).map((q) => {
      const optA = String(q.optionA || (q.options && q.options[0]) || "A").replace(/^[A-D]\.\s*/, "").trim() || "A";
      const optB = String(q.optionB || (q.options && q.options[1]) || "B").replace(/^[A-D]\.\s*/, "").trim() || "B";
      const optC = String(q.optionC || (q.options && q.options[2]) || "C").replace(/^[A-D]\.\s*/, "").trim() || "C";
      const optD = String(q.optionD || (q.options && q.options[3]) || "D").replace(/^[A-D]\.\s*/, "").trim() || "D";

      let correct = String(q.correctAnswer || q.answer || "A").trim();
      if (correct.startsWith("A.") || correct === optA) correct = "A";
      else if (correct.startsWith("B.") || correct === optB) correct = "B";
      else if (correct.startsWith("C.") || correct === optC) correct = "C";
      else if (correct.startsWith("D.") || correct === optD) correct = "D";
      else if (["A", "B", "C", "D"].includes(correct[0])) correct = correct[0];
      else correct = "A";

      return {
        questionText: String(q.questionText || q.question || "Câu hỏi ôn tập").trim() || "Câu hỏi ôn tập",
        optionA: optA,
        optionB: optB,
        optionC: optC,
        optionD: optD,
        correctAnswer: correct,
        explanation: String(q.explanation || "Kiến thức đã học trong khóa.").trim() || "Kiến thức đã học trong khóa.",
      };
    });

    if (finalQuizzes.length === 0) {
      return { success: true as const, sessionId: null, data: [] };
    }

    const sessionRes = await createQuizSessionService({
      userId,
      youtubeVideoId: `playlist:${playlistId}`,
      mode: QUIZ_SESSION_MODE.STANDARD,
      targetCount: finalQuizzes.length,
    });
    if (!sessionRes.success) {
      return { success: false as const, error: sessionRes.error };
    }

    const savedRes = await saveGeneratedQuestionsToSessionService({
      sessionId: sessionRes.data.id,
      userId,
      questions: finalQuizzes,
      expectedCount: finalQuizzes.length,
    });
    if (!savedRes.success) {
      return { success: false as const, error: savedRes.error };
    }

    return {
      success: true as const,
      sessionId: sessionRes.data.id,
      data: savedRes.data.questions,
    };
  } catch {
    return { success: false as const, error: "Lỗi trích xuất dữ liệu." };
  }
}

export async function submitTopicReviewSessionAction(data: {
  sessionId: string;
  playlistId: string;
  answers: Array<{ questionId: string; selectedOption: string }>;
  isTimeout?: boolean;
}) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, error: guard.error };
    }
    const userId = guard.userId;
    const sessionId = typeof data.sessionId === "string" ? data.sessionId.trim() : "";
    const playlistId = typeof data.playlistId === "string" ? data.playlistId.trim() : "";
    if (!sessionId || !playlistId) {
      return { success: false as const, error: "Thiếu thông tin phiên thi tổng kết!" };
    }

    let adaptiveReviewPayload: {
      questions: ReturnType<typeof parseStoredQuestionsStrict>;
      verifiedAnswers: Array<{
        questionId: string;
        selectedOption: string;
        correctAnswer: string;
        isCorrect: boolean;
        answeredAt: string;
      }>;
    } | null = null;

    const txResult = await prisma.$transaction(async (tx) => {
      const initialSession = await tx.quizSession.findUnique({ where: { id: sessionId } });
      if (!initialSession || initialSession.userId !== userId) {
        return { success: false as const, error: "Không tìm thấy phiên làm bài hợp lệ!" };
      }
      if (initialSession.youtubeVideoId !== `playlist:${playlistId}`) {
        return { success: false as const, error: "Phiên thi không khớp với khóa học!" };
      }

      const now = new Date();
      const resolved = await resolveSessionState(tx, initialSession, now);
      if (resolved.state === "SUBMITTED") {
        return { success: false as const, error: "Bài thi này đã được nộp trước đó!" };
      }
      if (resolved.state === "EXPIRED") {
        return { success: false as const, error: "Phiên làm bài đã hết hạn!" };
      }
      if (resolved.state !== "ACTIVE") {
        return { success: false as const, error: "Xung đột trạng thái phiên làm bài!" };
      }

      const session = resolved.session;
      const questions = parseStoredQuestionsStrict(session.questionsJson);
      if (questions.length === 0) {
        return { success: false as const, error: "Đề thi không có câu hỏi hợp lệ!" };
      }

      const answerMap = new Map<string, "A" | "B" | "C" | "D">();
      if (Array.isArray(data.answers)) {
        for (const item of data.answers) {
          const qId = typeof item?.questionId === "string" ? item.questionId.trim() : "";
          const opt = validateOptionKey(item?.selectedOption);
          if (qId && opt && !answerMap.has(qId)) {
            answerMap.set(qId, opt);
          }
        }
      }

      if (!data.isTimeout && answerMap.size === 0) {
        return { success: false as const, error: "Vui lòng chọn ít nhất một đáp án trước khi nộp!" };
      }

      let correctCount = 0;
      const verifiedAnswers: VerifiedQuizAnswer[] = [];
      const reviewItems: Array<{
        questionId: string;
        selectedOption: string | null;
        correctAnswer: string;
        explanation: string;
        isCorrect: boolean;
      }> = [];

      for (const q of questions) {
        const selected = answerMap.get(q.id) ?? null;
        const isCorrect = selected !== null && selected === q.correctAnswer;
        if (isCorrect) correctCount++;

        if (selected !== null) {
          verifiedAnswers.push({
            questionId: q.id,
            selectedOption: selected,
            isCorrect,
            correctAnswer: q.correctAnswer,
            explanation: q.explanation,
            answeredAt: now.toISOString(),
          });
        }
        reviewItems.push({
          questionId: q.id,
          selectedOption: selected,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          isCorrect,
        });
      }

      const updatedSession = await tx.quizSession.updateMany({
        where: {
          id: sessionId,
          userId,
          status: QUIZ_SESSION_STATUS.ACTIVE,
          expiresAt: { gt: now },
          version: session.version,
        },
        data: {
          status: QUIZ_SESSION_STATUS.SUBMITTED,
          submittedAt: now,
          verifiedAnswersJson: JSON.stringify(verifiedAnswers),
          correctCount,
          version: { increment: 1 },
        },
      });
      if (updatedSession.count !== 1) {
        return { success: false as const, error: "Phiên thi đã được nộp trước đó!" };
      }

      const score = Math.round((correctCount / questions.length) * 100);
      const grade = computePlaylistGrade(score);

      await tx.favoritePlaylist.updateMany({
        where: { userId, playlistId },
        data: { summaryScore: score },
      });

      adaptiveReviewPayload = {
        questions,
        verifiedAnswers,
      };

      return {
        success: true as const,
        data: {
          score,
          correct: correctCount,
          total: questions.length,
          grade,
          reviewItems,
        },
      };
    });

    if (txResult.success) {
      updateTaskProgressService(userId, "QUIZ_ATTEMPT", txResult.data.total).catch(() => {});
      if (txResult.data.correct > 0) {
        updateTaskProgressService(userId, "QUIZ_CORRECT", txResult.data.correct).catch(() => {});
      }
      if (adaptiveReviewPayload) {
        const reviewPayload = adaptiveReviewPayload as {
          questions: ReturnType<typeof parseStoredQuestionsStrict>;
          verifiedAnswers: Array<{
            questionId: string;
            selectedOption: string;
            correctAnswer: string;
            isCorrect: boolean;
            answeredAt: string;
          }>;
        };
        await recordQuizSessionLearningSafely({
          userId,
          sessionId,
          youtubeVideoId: `playlist:${playlistId}`,
          questions: reviewPayload.questions,
          verifiedAnswers: reviewPayload.verifiedAnswers,
          defaultDifficulty: 3,
        });
      }
    }

    return txResult;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Lỗi máy chủ";
    return { success: false as const, error: message };
  }
}

export async function saveSummaryScoreAction(playlistId?: string, score?: number) {
  void playlistId;
  void score;
  return {
    success: false as const,
    code: "LEGACY_FLOW_DISABLED" as const,
    error: "Luồng lưu điểm trực tiếp từ client đã bị vô hiệu hóa. Vui lòng dùng submitTopicReviewSessionAction.",
  };
}
