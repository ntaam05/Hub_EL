import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { applyExpAndRewardsInTx, getMaxEnergy } from "@/lib/leveling";
import { generateQuizService, type QuizOptionKey } from "@/lib/quiz/gemini";
import { recordQuizSessionLearningSafely } from "@/services/adaptive/quiz-session-learning.service";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import { getVideoContext } from "@/lib/video/youtube";
import {
  QUIZ_SESSION_MODE,
  QUIZ_SESSION_STATUS,
  clampDifficulty,
  createQuizSessionService,
  getQuizSessionForUserService,
  handleSessionError,
  isPlainObject,
  normalizeNonEmptyId,
  parseStoredQuestionsStrict,
  parseVerifiedAnswersStrict,
  recordVerifiedQuizAnswerService,
  resolveSessionState,
  saveGeneratedQuestionsToSessionService,
  toClientQuizQuestion,
  validateOptionKey,
  type ClientQuizQuestion,
  type ServiceResult,
  type StoredQuizQuestion,
  type VerifiedQuizAnswer,
} from "@/services/quiz-session.service";

const VIDEO_CONTEXT_TTL_MS = 30 * 60 * 1000;
const MAX_VIDEO_QUIZ_COUNT = 20;
const MAX_DEADLOCK_RETRIES = 3;

const videoContextCache = new Map<string, { context: string; expiresAt: number }>();

function getDifficultyDescription(level: number): string {
  switch (Math.max(1, Math.min(5, level))) {
    case 1:
      return "Mức 1 - Rất dễ (nhận biết cơ bản, hỏi trực tiếp khái niệm rõ ràng nhất trong bài)";
    case 2:
      return "Mức 2 - Tương đối dễ (kiến thức nền tảng, hiểu trực tiếp từ nội dung bài học)";
    case 3:
      return "Mức 3 - Trung bình (hiểu và áp dụng đơn giản vào ví dụ ngắn)";
    case 4:
      return "Mức 4 - Khá khó (phân tích tình huống, tìm lỗi hoặc chi tiết dễ nhầm lẫn)";
    case 5:
      return "Mức 5 - Khó / Nâng cao (tổng hợp kiến thức, suy luận sâu, bài tập phức tạp)";
    default:
      return "Mức 2 - Tương đối dễ";
  }
}

async function getCachedVideoContext(videoId: string): Promise<string | null> {
  const cached = videoContextCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.context;
  }
  const context = await getVideoContext(videoId);
  if (context && context.trim() !== "") {
    videoContextCache.set(videoId, {
      context,
      expiresAt: Date.now() + VIDEO_CONTEXT_TTL_MS,
    });
  }
  return context;
}

export function getVnDateParts(date: Date = new Date()): {
  vnDate: Date;
  startOfDayUtc: Date;
} {
  const vnDate = new Date(date.toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const startOfDayUtc = new Date(
    Date.UTC(vnDate.getFullYear(), vnDate.getMonth(), vnDate.getDate())
  );
  return { vnDate, startOfDayUtc };
}

async function acquireUserQuizLockInTx(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const rawCapable = tx as Prisma.TransactionClient & {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  if (typeof rawCapable.$queryRaw === "function") {
    await rawCapable.$queryRaw`SELECT id FROM users WITH (UPDLOCK, ROWLOCK) WHERE id = ${userId}`;
  }
}

function isRetryableDeadlockError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const errObj = error as { code?: string; message?: string };
  if (errObj.code === "P2034") return true;
  const msg = (errObj.message || "").toLowerCase();
  return msg.includes("deadlock") || msg.includes("1205");
}

async function withDeadlockRetry<T>(fn: () => Promise<T>): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      attempt++;
      if (!isRetryableDeadlockError(error) || attempt >= MAX_DEADLOCK_RETRIES) {
        throw error;
      }
      await new Promise((r) => setTimeout(r, 20 * attempt));
    }
  }
}

async function incrementDailyTaskProgressInTx(
  tx: Prisma.TransactionClient,
  userId: string,
  taskType: string,
  amount: number,
  startOfToday: Date
): Promise<void> {
  if (amount <= 0) return;
  const taskProgress = await tx.userTaskProgress.findFirst({
    where: {
      userId,
      assignedDate: { gte: startOfToday },
      isClaimed: false,
      task: { taskType },
    },
    include: { task: true },
  });

  if (taskProgress && taskProgress.current < taskProgress.task.target) {
    await tx.userTaskProgress.updateMany({
      where: {
        id: taskProgress.id,
        userId,
        isClaimed: false,
        current: { lt: taskProgress.task.target },
      },
      data: { current: { increment: amount } },
    });
  }
}

async function resolveOrCreateVideoRecordInTx(
  tx: Prisma.TransactionClient,
  input: {
    sessionVideoId: number | null;
    youtubeVideoId: string;
    videoTitle?: string;
    channelName?: string;
  }
): Promise<{ id: number; youtubeUrl: string }> {
  if (input.sessionVideoId !== null) {
    const byId = await tx.video.findUnique({
      where: { id: input.sessionVideoId },
      select: { id: true, youtubeUrl: true },
    });
    if (byId) return byId;
  }

  const candidateUrls = [
    input.youtubeVideoId,
    `https://www.youtube.com/watch?v=${input.youtubeVideoId}`,
    `https://youtu.be/${input.youtubeVideoId}`,
  ];

  const existing = await tx.video.findFirst({
    where: { youtubeUrl: { in: candidateUrls } },
    select: { id: true, youtubeUrl: true },
  });
  if (existing) return existing;

  try {
    return await tx.video.create({
      data: {
        youtubeUrl: input.youtubeVideoId,
        title: input.videoTitle?.trim() || "Video không xác định",
        channelName: input.channelName?.trim() || "Kênh Ẩn Danh",
        thumbnail: "",
        duration: 0,
      },
      select: { id: true, youtubeUrl: true },
    });
  } catch (error: unknown) {
    if ((error as { code?: string })?.code === "P2002") {
      const concurrent = await tx.video.findFirst({
        where: { youtubeUrl: { in: candidateUrls } },
        select: { id: true, youtubeUrl: true },
      });
      if (concurrent) return concurrent;
    }
    throw error;
  }
}

async function refundReservedQuizSessionEnergy(
  sessionId: string,
  userId: string,
  energyCost: number
): Promise<void> {
  if (energyCost <= 0) return;

  await prisma.$transaction(async (tx) => {
    await acquireUserQuizLockInTx(tx, userId);

    const closed = await tx.quizSession.updateMany({
      where: {
        id: sessionId,
        userId,
        status: QUIZ_SESSION_STATUS.ACTIVE,
        questionsJson: "[]",
        version: 0,
      },
      data: {
        status: QUIZ_SESSION_STATUS.EXPIRED,
        version: { increment: 1 },
      },
    });

    if (closed.count !== 1) {
      return;
    }

    await tx.user.update({
      where: { id: userId },
      data: { aiTokens: { increment: energyCost } },
    });

    const stats = await tx.userStats.findUnique({
      where: { userId },
      select: { totalAiEnergySpent: true },
    });
    if (stats) {
      const nextSpent = Math.max(0, stats.totalAiEnergySpent - energyCost);
      await tx.userStats.update({
        where: { userId },
        data: { totalAiEnergySpent: nextSpent },
      });
    }
  });
}

export async function startVideoQuizSessionService(input: {
  userId: string;
  videoId: string;
  count?: number;
  adaptive?: boolean;
}): Promise<
  ServiceResult<{
    sessionId: string;
    videoId: string;
    mode: typeof QUIZ_SESSION_MODE.ADAPTIVE | typeof QUIZ_SESSION_MODE.STANDARD;
    status: typeof QUIZ_SESSION_STATUS.ACTIVE;
    questionCount: number;
    totalCount: number;
    difficultyLevel: number;
    energyCost: number;
    remainingEnergy: number;
    expiresAt: Date;
    questions: ClientQuizQuestion[];
  }>
> {
  const userId = normalizeNonEmptyId(input.userId);
  const youtubeVideoId = normalizeNonEmptyId(input.videoId);
  if (!userId) {
    return { success: false, error: "Vui lòng đăng nhập để sử dụng tính năng AI!", code: "UNAUTHORIZED" };
  }
  if (!youtubeVideoId) {
    return { success: false, error: "Thiếu mã video!", code: "INVALID_INPUT" };
  }

  const rawCount = input.count ?? 5;
  const count = Math.trunc(Number(rawCount));
  if (!Number.isInteger(count) || count < 1 || count > MAX_VIDEO_QUIZ_COUNT) {
    return { success: false, error: "Số lượng câu hỏi không hợp lệ (1-20).", code: "INVALID_INPUT" };
  }

  const adaptive = Boolean(input.adaptive);
  const mode = adaptive ? QUIZ_SESSION_MODE.ADAPTIVE : QUIZ_SESSION_MODE.STANDARD;

  // 1. Reserve năng lượng & kiểm tra ngày mới (chỉ hồi khi diffDays > 0)
  let energyCost = count;
  let remainingEnergy = 0;

  try {
    const reserveResult = await prisma.$transaction(async (tx) => {
      await acquireUserQuizLockInTx(tx, userId);

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          aiTokens: true,
          lastStudyDate: true,
          lastDailyCoinGrant: true,
          level: true,
          isPro: true,
          premiumExpiresAt: true,
          gracePeriodEndsAt: true,
        },
      });
      if (!user) {
        return { success: false as const, error: "Tài khoản không tồn tại.", code: "USER_NOT_FOUND" };
      }

      const now = new Date();
      let isPro = user.isPro;
      if (isPro && user.premiumExpiresAt && user.premiumExpiresAt < now) {
        isPro = false;
      }

      energyCost = isPro ? Math.max(1, Math.ceil(count * 0.7)) : count;

      const { startOfDayUtc: todayUtc } = getVnDateParts(now);
      const lastRefillStamp = user.lastDailyCoinGrant ?? user.lastStudyDate;
      let diffDays = 0;
      if (lastRefillStamp) {
        const { startOfDayUtc: lastDayUtc } = getVnDateParts(new Date(lastRefillStamp));
        diffDays = Math.floor((todayUtc.getTime() - lastDayUtc.getTime()) / (1000 * 60 * 60 * 24));
      }

      const maxEnergy = getMaxEnergy(user.level || 1, isPro);
      let currentEnergy = user.aiTokens || 0;
      let shouldStampRefill = false;

      if (!lastRefillStamp || diffDays > 0) {
        currentEnergy = Math.max(currentEnergy, maxEnergy);
        shouldStampRefill = true;
      }

      if (currentEnergy < energyCost) {
        return {
          success: false as const,
          error: `Bạn không đủ năng lượng! Cần ${energyCost}⚡ để tạo ${count} câu hỏi.`,
          code: "INSUFFICIENT_ENERGY",
        };
      }

      remainingEnergy = currentEnergy - energyCost;

      await tx.user.update({
        where: { id: userId },
        data: {
          aiTokens: remainingEnergy,
          ...(shouldStampRefill ? { lastDailyCoinGrant: now } : {}),
          stats: {
            upsert: {
              update: { totalAiEnergySpent: { increment: energyCost } },
              create: { totalAiEnergySpent: energyCost },
            },
          },
        },
      });

      return { success: true as const, remainingEnergy, energyCost };
    });

    if (!reserveResult.success) {
      return reserveResult;
    }
  } catch (error) {
    return handleSessionError(error);
  }

  // Tạo QuizSession neo idempotency cho refund
  const createdSession = await createQuizSessionService({
    userId,
    youtubeVideoId,
    mode,
    targetCount: count,
    currentDifficulty: 2,
  });

  if (!createdSession.success) {
    // Rollback năng lượng trực tiếp nếu tạo session thất bại
    await prisma
      .$transaction(async (tx) => {
        await acquireUserQuizLockInTx(tx, userId);
        await tx.user.update({
          where: { id: userId },
          data: { aiTokens: { increment: energyCost } },
        });
        const stats = await tx.userStats.findUnique({
          where: { userId },
          select: { totalAiEnergySpent: true },
        });
        if (stats) {
          await tx.userStats.update({
            where: { userId },
            data: { totalAiEnergySpent: Math.max(0, stats.totalAiEnergySpent - energyCost) },
          });
        }
      })
      .catch(() => {});
    return createdSession;
  }

  const sessionId = createdSession.data.id;

  // 2. Lấy context & gọi Gemini ngoài DB transaction
  let rawQuizResult: unknown;
  try {
    const videoContext = await getCachedVideoContext(youtubeVideoId);
    if (!videoContext || videoContext.trim() === "") {
      await refundReservedQuizSessionEnergy(sessionId, userId, energyCost);
      return {
        success: false,
        error: "Không thể trích xuất nội dung từ Video này. Đã hoàn trả năng lượng!",
        code: "VIDEO_CONTENT_UNAVAILABLE",
      };
    }

    const initialDifficulty = 2;
    const generateCount = adaptive ? 1 : count;
    const difficultyText = adaptive ? getDifficultyDescription(initialDifficulty) : "vừa";
    rawQuizResult = await generateQuizService(videoContext, generateCount, difficultyText);
  } catch {
    await refundReservedQuizSessionEnergy(sessionId, userId, energyCost);
    return {
      success: false,
      error: "Lỗi Server hoặc AI đang quá tải. Đã hoàn trả năng lượng!",
      code: "AI_UNAVAILABLE",
    };
  }

  // 3. Validate & lưu câu hỏi vào QuizSession (không trả correctAnswer)
  const expectedCount = adaptive ? 1 : count;
  const savedQuestions = await saveGeneratedQuestionsToSessionService({
    sessionId,
    userId,
    questions: rawQuizResult,
    expectedCount,
    difficultyLevel: 2,
  });

  if (!savedQuestions.success) {
    await refundReservedQuizSessionEnergy(sessionId, userId, energyCost);
    return savedQuestions;
  }

  // Cộng tiến độ DailyTask SPEND_ENERGY trên server sau khi tạo câu hỏi thành công
  const { startOfDayUtc: startOfToday } = getVnDateParts();
  await prisma
    .$transaction((tx) => incrementDailyTaskProgressInTx(tx, userId, "SPEND_ENERGY", energyCost, startOfToday))
    .catch(() => {});

  return {
    success: true,
    data: {
      sessionId,
      videoId: youtubeVideoId,
      mode,
      status: QUIZ_SESSION_STATUS.ACTIVE,
      questionCount: savedQuestions.data.questions.length,
      totalCount: count,
      difficultyLevel: 2,
      energyCost,
      remainingEnergy,
      expiresAt: createdSession.data.expiresAt,
      questions: savedQuestions.data.questions,
    },
  };
}

export async function answerQuizQuestionService(input: {
  userId: string;
  sessionId: string;
  questionId: string;
  selectedOption: unknown;
}): Promise<
  ServiceResult<{
    sessionId: string;
    questionId: string;
    selectedOption: QuizOptionKey;
    isCorrect: boolean;
    correctAnswer: QuizOptionKey;
    explanation: string;
    answeredCount: number;
    totalQuestionsLoaded: number;
    targetCount: number;
    nextDifficulty: number;
    idempotentReplay: boolean;
  }>
> {
  const res = await recordVerifiedQuizAnswerService({
    sessionId: input.sessionId,
    userId: input.userId,
    questionId: input.questionId,
    selectedOption: input.selectedOption,
  });

  if (!res.success) return res;
  return {
    success: true,
    data: {
      sessionId: input.sessionId.trim(),
      ...res.data,
    },
  };
}

export async function generateNextAdaptiveQuestionService(input: {
  userId: string;
  sessionId: string;
}): Promise<
  ServiceResult<{
    sessionId: string;
    difficultyLevel: number;
    totalQuestionsLoaded: number;
    targetCount: number;
    question: ClientQuizQuestion;
  }>
> {
  const userId = normalizeNonEmptyId(input.userId);
  const sessionId = normalizeNonEmptyId(input.sessionId);
  if (!userId) {
    return { success: false, error: "Vui lòng đăng nhập để sử dụng tính năng AI!", code: "UNAUTHORIZED" };
  }
  if (!sessionId) {
    return { success: false, error: "Thiếu mã phiên làm bài!", code: "INVALID_INPUT" };
  }

  let youtubeVideoId = "";
  let difficultyLevel = 2;
  let targetCount = 5;
  let previousTexts: string[] = [];

  try {
    const checkRes = await prisma.$transaction(async (tx) => {
      const initialSession = await tx.quizSession.findUnique({ where: { id: sessionId } });
      if (!initialSession) {
        return { success: false as const, error: "Phiên làm bài không tồn tại", code: "NOT_FOUND" };
      }
      if (initialSession.userId !== userId) {
        return {
          success: false as const,
          error: "Không có quyền truy cập phiên làm bài này",
          code: "FORBIDDEN",
        };
      }

      const resolved = await resolveSessionState(tx, initialSession, new Date());
      if (resolved.state === "SUBMITTED") {
        return { success: false as const, error: "Phiên làm bài đã được nộp", code: "ALREADY_SUBMITTED" };
      }
      if (resolved.state === "EXPIRED") {
        return { success: false as const, error: "Phiên làm bài đã hết hạn", code: "SESSION_EXPIRED" };
      }
      if (resolved.state !== "ACTIVE") {
        return { success: false as const, error: "Xung đột trạng thái phiên làm bài", code: "CONCURRENT_CONFLICT" };
      }

      const session = resolved.session;
      if (session.mode !== QUIZ_SESSION_MODE.ADAPTIVE) {
        return { success: false as const, error: "Phiên này không ở chế độ Adaptive", code: "INVALID_MODE" };
      }

      const questions = parseStoredQuestionsStrict(session.questionsJson);
      const verifiedAnswers = parseVerifiedAnswersStrict(session.verifiedAnswersJson, questions);

      if (questions.length === 0) {
        return { success: false as const, error: "Phiên làm bài chưa có câu hỏi đầu tiên", code: "NO_QUESTIONS" };
      }
      if (questions.length >= session.targetCount) {
        return {
          success: false as const,
          error: "Đã tạo đủ số lượng câu hỏi của phiên",
          code: "QUESTION_LIMIT_EXCEEDED",
        };
      }

      const lastQuestion = questions[questions.length - 1];
      if (!verifiedAnswers.some((a) => a.questionId === lastQuestion.id)) {
        return {
          success: false as const,
          error: "Vui lòng trả lời câu hỏi hiện tại trước khi tạo câu tiếp theo",
          code: "PREVIOUS_QUESTION_UNANSWERED",
        };
      }

      return {
        success: true as const,
        youtubeVideoId: session.youtubeVideoId,
        difficultyLevel: clampDifficulty(session.currentDifficulty),
        targetCount: session.targetCount,
        previousTexts: questions.map((q) => q.questionText),
      };
    });

    if (!checkRes.success) return checkRes;
    youtubeVideoId = checkRes.youtubeVideoId;
    difficultyLevel = checkRes.difficultyLevel;
    targetCount = checkRes.targetCount;
    previousTexts = checkRes.previousTexts;
  } catch (error) {
    return handleSessionError(error);
  }

  let rawNext: unknown;
  try {
    const videoContext = await getCachedVideoContext(youtubeVideoId);
    if (!videoContext || videoContext.trim() === "") {
      return {
        success: false,
        error: "Không thể trích xuất nội dung từ Video này.",
        code: "VIDEO_CONTENT_UNAVAILABLE",
      };
    }

    rawNext = await generateQuizService(
      videoContext,
      1,
      getDifficultyDescription(difficultyLevel),
      previousTexts
    );
  } catch {
    return {
      success: false,
      error: "Lỗi Server hoặc AI đang quá tải.",
      code: "AI_UNAVAILABLE",
    };
  }

  const saved = await saveGeneratedQuestionsToSessionService({
    sessionId,
    userId,
    questions: rawNext,
    expectedCount: 1,
    difficultyLevel,
  });

  if (!saved.success) return saved;
  const question = saved.data.questions[0];
  if (!question) {
    return { success: false, error: "AI không trả về câu hỏi hợp lệ.", code: "INVALID_AI_DATA" };
  }

  return {
    success: true,
    data: {
      sessionId,
      difficultyLevel,
      totalQuestionsLoaded: saved.data.totalQuestions,
      targetCount,
      question,
    },
  };
}

export async function getQuizSessionDetailService(input: {
  userId: string;
  sessionId: string;
}) {
  return getQuizSessionForUserService(input.sessionId, input.userId);
}

export async function finalizeAndSubmitQuizSessionService(input: {
  userId: string;
  sessionId: string;
  videoTitle?: string;
  channelName?: string;
  answers?: Array<{ questionId: string; selectedOption: unknown }>;
}): Promise<
  ServiceResult<{
    sessionId: string;
    attemptId: number;
    status: typeof QUIZ_SESSION_STATUS.SUBMITTED;
    score: number;
    correctCount: number;
    totalQuizzes: number;
    newlyCorrected: number;
    earnedXP: number;
    earnedCoins: number;
    newLevel: number;
    hasLeveledUp: boolean;
    verifiedAnswers: VerifiedQuizAnswer[];
  }>
> {
  const cleanUserId = normalizeNonEmptyId(input.userId);
  const cleanSessionId = normalizeNonEmptyId(input.sessionId);

  if (!cleanUserId) {
    return { success: false, error: "Chưa đăng nhập", code: "UNAUTHORIZED" };
  }
  if (!cleanSessionId) {
    return { success: false, error: "Thiếu mã phiên làm bài", code: "INVALID_INPUT" };
  }

  try {
    let adaptivePayload: {
      youtubeVideoId: string;
      questions: StoredQuizQuestion[];
      verifiedAnswers: VerifiedQuizAnswer[];
      defaultDifficulty: number;
    } | null = null;

    const txResult = await withDeadlockRetry(() =>
      prisma.$transaction(async (tx) => {
        // Khóa tuần tự theo dòng User (UPDLOCK, ROWLOCK) để hai QuizSession khác nhau
        // của cùng (userId, videoId) không đọc/tính trùng newlyCorrected hoặc chèn 2 QuizAttempt.
        await acquireUserQuizLockInTx(tx, cleanUserId);

        const initialSession = await tx.quizSession.findUnique({ where: { id: cleanSessionId } });
        if (!initialSession) {
          return { success: false, error: "Phiên làm bài không tồn tại", code: "NOT_FOUND" };
        }
        if (initialSession.userId !== cleanUserId) {
          return {
            success: false,
            error: "Không có quyền truy cập phiên làm bài này",
            code: "FORBIDDEN",
          };
        }

        const now = new Date();
        const resolved = await resolveSessionState(tx, initialSession, now);
        if (resolved.state === "NOT_FOUND") {
          return { success: false, error: "Phiên làm bài không tồn tại", code: "NOT_FOUND" };
        }
        if (resolved.state === "SUBMITTED") {
          return { success: false, error: "Phiên làm bài đã được nộp", code: "ALREADY_SUBMITTED" };
        }
        if (resolved.state === "EXPIRED") {
          return { success: false, error: "Phiên làm bài đã hết hạn", code: "SESSION_EXPIRED" };
        }
        if (resolved.state !== "ACTIVE") {
          return {
            success: false,
            error: "Phiên làm bài đã bị thay đổi trước đó",
            code: "CONCURRENT_CONFLICT",
          };
        }

        const session = resolved.session;
        const questions = parseStoredQuestionsStrict(session.questionsJson);
        if (questions.length === 0) {
          return {
            success: false,
            error: "Phiên làm bài chưa có câu hỏi hợp lệ",
            code: "NO_QUESTIONS",
          };
        }

        const existingVerified = parseVerifiedAnswersStrict(session.verifiedAnswersJson, questions);
        const questionMap = new Map(questions.map((q) => [q.id, q]));
        const mergedAnswersMap = new Map<string, VerifiedQuizAnswer>();
        for (const existing of existingVerified) {
          mergedAnswersMap.set(existing.questionId, existing);
        }

        if (input.answers !== undefined) {
          if (!Array.isArray(input.answers)) {
            return { success: false, error: "Danh sách câu trả lời không hợp lệ", code: "INVALID_INPUT" };
          }
          const submittedIds = new Set<string>();
          for (const item of input.answers) {
            if (!isPlainObject(item)) {
              return {
                success: false,
                error: "Câu trả lời chứa cấu trúc không hợp lệ",
                code: "INVALID_INPUT",
              };
            }
            const qId = normalizeNonEmptyId(item.questionId);
            const opt = validateOptionKey(item.selectedOption);
            if (!qId || !opt) {
              return {
                success: false,
                error: "Câu trả lời chứa questionId hoặc lựa chọn không hợp lệ",
                code: "INVALID_INPUT",
              };
            }
            if (submittedIds.has(qId)) {
              return {
                success: false,
                error: "Phát hiện trả lời trùng lặp cho cùng một câu hỏi",
                code: "DUPLICATE_ANSWER",
              };
            }
            submittedIds.add(qId);

            const question = questionMap.get(qId);
            if (!question) {
              return {
                success: false,
                error: "Câu trả lời không thuộc câu hỏi trong phiên làm bài",
                code: "QUESTION_NOT_IN_SESSION",
              };
            }

            if (!mergedAnswersMap.has(qId)) {
              mergedAnswersMap.set(qId, {
                questionId: qId,
                selectedOption: opt,
                isCorrect: opt === question.correctAnswer,
                correctAnswer: question.correctAnswer,
                explanation: question.explanation,
                answeredAt: now.toISOString(),
              });
            }
          }
        }

        if (session.mode === QUIZ_SESSION_MODE.ADAPTIVE && questions.length < session.targetCount) {
          return {
            success: false,
            error: `Chưa hoàn thành đủ số câu hỏi (${mergedAnswersMap.size}/${session.targetCount})`,
            code: "INCOMPLETE_ANSWERS",
            answeredCount: mergedAnswersMap.size,
            totalQuestions: session.targetCount,
          };
        }

        const verifiedAnswers = Array.from(mergedAnswersMap.values());
        const allQuestionsAnswered = questions.every((q) => mergedAnswersMap.has(q.id));
        if (!allQuestionsAnswered || verifiedAnswers.length < questions.length) {
          return {
            success: false,
            error: `Chưa trả lời đủ tất cả câu hỏi (${verifiedAnswers.length}/${questions.length})`,
            code: "INCOMPLETE_ANSWERS",
            answeredCount: verifiedAnswers.length,
            totalQuestions: questions.length,
          };
        }

        const serverCorrectCount = verifiedAnswers.filter((a) => a.isCorrect).length;
        const totalQuizzes = questions.length;

        // 1. Tìm hoặc tạo Video chính xác, rồi chốt trạng thái QuizSession nguyên tử
        const videoRecord = await resolveOrCreateVideoRecordInTx(tx, {
          sessionVideoId: session.videoId,
          youtubeVideoId: session.youtubeVideoId,
          videoTitle: input.videoTitle,
          channelName: input.channelName,
        });

        const updatedSession = await tx.quizSession.updateMany({
          where: {
            id: cleanSessionId,
            userId: cleanUserId,
            status: QUIZ_SESSION_STATUS.ACTIVE,
            expiresAt: { gt: now },
            version: session.version,
          },
          data: {
            status: QUIZ_SESSION_STATUS.SUBMITTED,
            submittedAt: now,
            videoId: videoRecord.id,
            verifiedAnswersJson: JSON.stringify(verifiedAnswers),
            correctCount: serverCorrectCount,
            version: { increment: 1 },
          },
        });

        if (updatedSession.count !== 1) {
          return {
            success: false,
            error: "Phiên làm bài đã được nộp hoặc hết hạn trước đó",
            code: "CONCURRENT_CONFLICT",
          };
        }

        // 2. Lưu QuizAttempt theo Phương án A (1 bản ghi cho mỗi userId, videoId)
        const questionsSnapshot = questions.map((q: StoredQuizQuestion) => ({
          id: q.id,
          questionText: q.questionText,
          optionA: q.optionA,
          optionB: q.optionB,
          optionC: q.optionC,
          optionD: q.optionD,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          ...(q.difficultyLevel !== undefined ? { difficultyLevel: q.difficultyLevel } : {}),
        }));
        const serializedQuestions = JSON.stringify(questionsSnapshot);

        const existingAttempt = await tx.quizAttempt.findFirst({
          where: { userId: cleanUserId, videoId: videoRecord.id },
          orderBy: { createdAt: "desc" },
        });

        let attemptId: number;
        let newlyCorrected = 0;
        let isNewQuiz = false;

        if (existingAttempt) {
          newlyCorrected = Math.max(0, serverCorrectCount - existingAttempt.correctCount);
          const updatedAttempt = await tx.quizAttempt.update({
            where: { id: existingAttempt.id },
            data: {
              quizSessionId: cleanSessionId,
              score: serverCorrectCount,
              correctCount: Math.max(serverCorrectCount, existingAttempt.correctCount),
              totalQuizzes,
              questionsData: serializedQuestions,
              createdAt: now,
            },
            select: { id: true },
          });
          attemptId = updatedAttempt.id;
        } else {
          newlyCorrected = serverCorrectCount;
          isNewQuiz = true;
          const createdAttempt = await tx.quizAttempt.create({
            data: {
              userId: cleanUserId,
              videoId: videoRecord.id,
              quizSessionId: cleanSessionId,
              score: serverCorrectCount,
              correctCount: serverCorrectCount,
              totalQuizzes,
              questionsData: serializedQuestions,
            },
            select: { id: true },
          });
          attemptId = createdAttempt.id;
        }

        // 3. Cập nhật UserProgress nguyên tử (xác định isNewVideo chính xác)
        const claimedProgress = await tx.userProgress.updateMany({
          where: {
            userId: cleanUserId,
            videoId: videoRecord.id,
            isCompleted: false,
          },
          data: { isCompleted: true, updatedAt: now },
        });

        let isNewVideo = claimedProgress.count === 1;
        if (!isNewVideo) {
          const existingProgress = await tx.userProgress.findUnique({
            where: { userId_videoId: { userId: cleanUserId, videoId: videoRecord.id } },
            select: { isCompleted: true },
          });
          if (!existingProgress) {
            try {
              await tx.userProgress.create({
                data: { userId: cleanUserId, videoId: videoRecord.id, isCompleted: true },
              });
              isNewVideo = true;
            } catch (err: unknown) {
              if ((err as { code?: string })?.code === "P2002") {
                const retry = await tx.userProgress.updateMany({
                  where: { userId: cleanUserId, videoId: videoRecord.id, isCompleted: false },
                  data: { isCompleted: true, updatedAt: now },
                });
                isNewVideo = retry.count === 1;
              } else {
                throw err;
              }
            }
          }
        }

        // 4. Tính Streak theo múi giờ Asia/Ho_Chi_Minh & thưởng XP/Xu
        const userRecord = await tx.user.findUnique({
          where: { id: cleanUserId },
          select: {
            currentStreak: true,
            highestStreak: true,
            lastStudyDate: true,
            streakFreezes: true,
          },
        });
        if (!userRecord) {
          return { success: false, error: "Không tìm thấy người dùng", code: "USER_NOT_FOUND" };
        }

        const { startOfDayUtc: todayUtc } = getVnDateParts(now);
        const lastMidnightMs = userRecord.lastStudyDate
          ? getVnDateParts(new Date(userRecord.lastStudyDate)).startOfDayUtc.getTime()
          : 0;
        const diffDays = lastMidnightMs
          ? Math.floor((todayUtc.getTime() - lastMidnightMs) / (1000 * 60 * 60 * 24))
          : 0;

        let newStreak = userRecord.currentStreak || 0;
        const freezes = userRecord.streakFreezes || 0;
        let savedLostStreak: number | null = null;
        let shouldClearLostStreak = false;

        if (!userRecord.lastStudyDate) {
          newStreak = 1;
        } else if (diffDays === 1) {
          newStreak += 1;
          shouldClearLostStreak = true;
        } else if (diffDays > 1) {
          // Không tự động trừ lượt khôi phục; lưu lại chuỗi cũ để user chủ động bấm "Khôi phục Streak"
          if (userRecord.currentStreak > 0) {
            savedLostStreak = userRecord.currentStreak;
          }
          newStreak = 1;
        }
        // diffDays === 0 (bao gồm ngày vừa khôi phục streak): giữ nguyên currentStreak, không tăng thêm trong ngày hôm đó!

        if (savedLostStreak !== null) {
          await tx.$executeRaw`
            UPDATE users SET lostStreak = ${savedLostStreak} WHERE id = ${cleanUserId}
          `;
        } else if (shouldClearLostStreak) {
          await tx.$executeRaw`
            UPDATE users SET lostStreak = 0 WHERE id = ${cleanUserId} AND ISNULL(lostStreak, 0) > 0
          `;
        }

        const streakMultiplier = newStreak >= 3 ? 1.2 : 1;
        const baseXP = Math.round(newlyCorrected * 70 * streakMultiplier);
        const baseCoins = newlyCorrected * 7;

        const additionalQuizAttempts = isNewQuiz
          ? totalQuizzes
          : Math.max(0, totalQuizzes - (existingAttempt?.totalQuizzes || 0));

        const rewardRes = await applyExpAndRewardsInTx(tx, cleanUserId, baseXP, baseCoins, {
          currentStreak: newStreak,
          highestStreak: Math.max(userRecord.highestStreak || 0, newStreak),
          lastStudyDate: now,
          streakFreezes: freezes,
          stats: {
            upsert: {
              update: {
                ...(additionalQuizAttempts > 0 ? { totalQuizAttempts: { increment: additionalQuizAttempts } } : {}),
                ...(newlyCorrected > 0 ? { correctQuizAnswers: { increment: newlyCorrected } } : {}),
                ...(isNewVideo ? { totalVideoWatched: { increment: 1 } } : {}),
              },
              create: {
                totalQuizAttempts: additionalQuizAttempts,
                correctQuizAnswers: newlyCorrected,
                totalVideoWatched: isNewVideo ? 1 : 0,
              },
            },
          },
        });

        // 5. Cập nhật DailyStat & DailyTask chuẩn giờ Asia/Ho_Chi_Minh
        await tx.dailyStat.upsert({
          where: { userId_date: { userId: cleanUserId, date: todayUtc } },
          update: {
            xpGained: { increment: rewardRes.finalExp },
            correctAnswers: { increment: newlyCorrected },
            quizAttempts: { increment: additionalQuizAttempts },
          },
          create: {
            userId: cleanUserId,
            date: todayUtc,
            xpGained: rewardRes.finalExp,
            studySeconds: 0,
            correctAnswers: newlyCorrected,
            quizAttempts: additionalQuizAttempts,
          },
        });

        await incrementDailyTaskProgressInTx(tx, cleanUserId, "DO_QUIZ", 1, todayUtc);
        await incrementDailyTaskProgressInTx(tx, cleanUserId, "QUIZ_ATTEMPT", totalQuizzes, todayUtc);
        if (serverCorrectCount > 0) {
          await incrementDailyTaskProgressInTx(
            tx,
            cleanUserId,
            "QUIZ_CORRECT",
            serverCorrectCount,
            todayUtc
          );
        }

        adaptivePayload = {
          youtubeVideoId: session.youtubeVideoId,
          questions,
          verifiedAnswers,
          defaultDifficulty: session.currentDifficulty || 3,
        };

        return {
          success: true,
          data: {
            sessionId: cleanSessionId,
            attemptId,
            status: QUIZ_SESSION_STATUS.SUBMITTED,
            score: serverCorrectCount,
            correctCount: serverCorrectCount,
            totalQuizzes,
            newlyCorrected,
            earnedXP: rewardRes.finalExp,
            earnedCoins: rewardRes.finalCoins,
            newLevel: rewardRes.newLevel,
            hasLeveledUp: rewardRes.hasLeveledUp,
            userStats: rewardRes.userStats,
            verifiedAnswers,
          },
        };
      })
    );

    if (txResult.success && adaptivePayload) {
      const payload = adaptivePayload as {
        youtubeVideoId: string;
        questions: StoredQuizQuestion[];
        verifiedAnswers: VerifiedQuizAnswer[];
        defaultDifficulty: number;
      };
      await recordQuizSessionLearningSafely({
        userId: cleanUserId,
        sessionId: cleanSessionId,
        youtubeVideoId: payload.youtubeVideoId,
        questions: payload.questions,
        verifiedAnswers: payload.verifiedAnswers,
        defaultDifficulty: payload.defaultDifficulty,
      });
    }

    if (txResult.success && txResult.data) {
      const d = txResult.data;
      if (d.earnedCoins > 0 || d.earnedXP > 0) {
        await createNotificationSafely({
          userId: cleanUserId,
          category: NOTIFICATION_CATEGORY.REWARD,
          type: "QUIZ_REWARD",
          title: `Hoàn thành bài Quiz (+${d.earnedCoins} xu)`,
          message: `Bạn đạt ${d.correctCount}/${d.totalQuizzes} câu đúng và nhận được +${d.earnedCoins} xu, +${d.earnedXP} XP.`,
          actionUrl: "/insights",
          metadata: { earnedCoins: d.earnedCoins, earnedXP: d.earnedXP, score: d.correctCount, total: d.totalQuizzes },
        });
      }
      if (d.hasLeveledUp) {
        await createNotificationSafely({
          userId: cleanUserId,
          category: NOTIFICATION_CATEGORY.LEARNING,
          type: "LEVEL_UP",
          title: `Chúc mừng thăng cấp ${d.newLevel}!`,
          message: `Bạn vừa đạt Cấp ${d.newLevel}. Tiếp tục duy trì phong độ học tập nhé!`,
          actionUrl: "/dashboard",
          metadata: { level: d.newLevel },
        });
      }
    }

    return txResult as ServiceResult<{
      sessionId: string;
      attemptId: number;
      status: "SUBMITTED";
      score: number;
      correctCount: number;
      totalQuizzes: number;
      newlyCorrected: number;
      earnedXP: number;
      earnedCoins: number;
      newLevel: number;
      hasLeveledUp: boolean;
      userStats?: unknown;
      verifiedAnswers: VerifiedQuizAnswer[];
    }>;
  } catch (error) {
    return handleSessionError(error);
  }
}

export async function getUserQuizHistoryService(userId: string) {
  try {
    const cleanUserId = normalizeNonEmptyId(userId);
    if (!cleanUserId) {
      return { success: false as const, error: "Vui lòng đăng nhập để xem lịch sử" };
    }

    const history = await prisma.quizAttempt.findMany({
      where: { userId: cleanUserId },
      include: {
        video: {
          select: { title: true, thumbnail: true, youtubeUrl: true, channelName: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return { success: true as const, data: history };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Lỗi máy chủ";
    return { success: false as const, error: message };
  }
}

export function stripQuestionAnswersForClient(questions: StoredQuizQuestion[]): ClientQuizQuestion[] {
  return questions.map(toClientQuizQuestion);
}
