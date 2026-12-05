import "server-only";

import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  validateGeneratedQuizQuestions,
  type GeneratedQuizQuestion,
  type QuizOptionKey,
} from "@/lib/quiz/gemini";

export const QUIZ_SESSION_STATUS = {
  ACTIVE: "ACTIVE",
  SUBMITTED: "SUBMITTED",
  EXPIRED: "EXPIRED",
} as const;

export type QuizSessionStatus =
  (typeof QUIZ_SESSION_STATUS)[keyof typeof QUIZ_SESSION_STATUS];

export const QUIZ_SESSION_MODE = {
  STANDARD: "STANDARD",
  ADAPTIVE: "ADAPTIVE",
} as const;

export type QuizSessionMode =
  (typeof QUIZ_SESSION_MODE)[keyof typeof QUIZ_SESSION_MODE];

export const DEFAULT_QUIZ_SESSION_TTL_MS = 30 * 60 * 1000;
const MIN_QUIZ_SESSION_TTL_MS = 60 * 1000;
const MAX_QUIZ_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_QUIZ_QUESTIONS = 50;

const VALID_OPTIONS = new Set<string>(["A", "B", "C", "D"]);

export interface StoredQuizQuestion extends GeneratedQuizQuestion {
  id: string;
  difficultyLevel?: number;
  createdAt: string;
}

export interface ClientQuizQuestion {
  id: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  difficultyLevel?: number;
}

export interface VerifiedQuizAnswer {
  questionId: string;
  selectedOption: QuizOptionKey;
  isCorrect: boolean;
  correctAnswer: QuizOptionKey;
  explanation: string;
  answeredAt: string;
}

export interface ClientQuizSessionView {
  id: string;
  youtubeVideoId: string;
  videoId: number | null;
  status: QuizSessionStatus;
  mode: QuizSessionMode;
  targetCount: number;
  currentDifficulty: number;
  questions: ClientQuizQuestion[];
  answeredItems: VerifiedQuizAnswer[];
  answeredCount: number;
  correctCount: number;
  expiresAt: Date;
  submittedAt: Date | null;
  createdAt: Date;
}

export type QuizSessionRecord = {
  id: string;
  userId: string;
  videoId: number | null;
  youtubeVideoId: string;
  status: string;
  mode: string;
  targetCount: number;
  currentDifficulty: number;
  questionsJson: string;
  verifiedAnswersJson: string;
  correctCount: number;
  version: number;
  expiresAt: Date;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type ServiceResult<T> =
  | { success: true; data: T }
  | {
      success: false;
      error: string;
      code?: string;
      answeredCount?: number;
      totalQuestions?: number;
    };

export class CorruptedSessionDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CorruptedSessionDataError";
  }
}

export function normalizeNonEmptyId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} không hợp lệ hoặc bị rỗng`);
  }
  return value.trim();
}

const ISO_DATETIME_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](\d{2}):(\d{2}))$/;

function requireValidIsoTimestamp(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.length === 0 || value.trim().length === 0) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} không hợp lệ hoặc bị rỗng`);
  }
  if (value !== value.trim()) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} chứa khoảng trắng thừa không hợp lệ`);
  }

  const match = ISO_DATETIME_REGEX.exec(value);
  if (!match) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} không đúng định dạng ngày giờ hợp lệ`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const tz = match[8];

  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} chứa giá trị ngày giờ không hợp lệ`);
  }

  if (tz !== "Z") {
    const tzHour = Number(match[9]);
    const tzMinute = Number(match[10]);
    if (tzHour > 23 || tzMinute > 59) {
      throw new CorruptedSessionDataError(`Trường ${fieldName} chứa múi giờ không hợp lệ`);
    }
  }

  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    calendarCheck.getUTCFullYear() !== year ||
    calendarCheck.getUTCMonth() !== month - 1 ||
    calendarCheck.getUTCDate() !== day
  ) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} chứa ngày không tồn tại trên lịch`);
  }

  const parsedMs = Date.parse(value);
  if (!Number.isFinite(parsedMs)) {
    throw new CorruptedSessionDataError(`Trường ${fieldName} không thể parse thành timestamp hợp lệ`);
  }

  return value;
}

export function clampDifficulty(level: unknown): number {
  const numeric = typeof level === "number" && Number.isFinite(level) ? Math.round(level) : 2;
  return Math.max(1, Math.min(5, numeric));
}

export function validateOptionKey(value: unknown): QuizOptionKey | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return VALID_OPTIONS.has(trimmed) ? (trimmed as QuizOptionKey) : null;
}

function extractYoutubeVideoIdFromUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (!trimmed.includes("/") && !trimmed.includes("?")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const vParam = parsed.searchParams.get("v");
    if (vParam && vParam.trim().length > 0) return vParam.trim();

    if (parsed.hostname.includes("youtu.be")) {
      const seg = parsed.pathname.split("/").filter(Boolean)[0];
      return seg ? seg.trim() : null;
    }

    const parts = parsed.pathname.split("/").filter(Boolean);
    const markerIdx = parts.findIndex((p) => p === "embed" || p === "shorts" || p === "live");
    if (markerIdx !== -1 && parts[markerIdx + 1]) {
      return parts[markerIdx + 1].trim();
    }
  } catch {
    return null;
  }

  return null;
}

function doesYoutubeUrlMatchVideoId(youtubeUrl: string, youtubeVideoId: string): boolean {
  const normalizedUrl = youtubeUrl.trim();
  const normalizedTarget = youtubeVideoId.trim();
  if (!normalizedUrl || !normalizedTarget) return false;
  if (normalizedUrl === normalizedTarget) return true;

  const extractedFromDb = extractYoutubeVideoIdFromUrl(normalizedUrl);
  const extractedFromInput = extractYoutubeVideoIdFromUrl(normalizedTarget);
  return (
    extractedFromDb !== null &&
    extractedFromInput !== null &&
    extractedFromDb === extractedFromInput
  );
}

export function parseStoredQuestionsStrict(rawJson: string): StoredQuizQuestion[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new CorruptedSessionDataError("questionsJson không phải JSON hợp lệ");
  }

  if (!Array.isArray(parsed)) {
    throw new CorruptedSessionDataError("questionsJson phải là mảng câu hỏi");
  }

  const seenIds = new Set<string>();
  return parsed.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new CorruptedSessionDataError(`Câu hỏi #${idx + 1} trong session không hợp lệ`);
    }

    const id = requireNonEmptyString(item.id, `questions[${idx}].id`);
    if (seenIds.has(id)) {
      throw new CorruptedSessionDataError(`Phát hiện id câu hỏi trùng lặp trong session: ${id}`);
    }
    seenIds.add(id);

    const questionText = requireNonEmptyString(item.questionText, `questions[${idx}].questionText`);
    const optionA = requireNonEmptyString(item.optionA, `questions[${idx}].optionA`);
    const optionB = requireNonEmptyString(item.optionB, `questions[${idx}].optionB`);
    const optionC = requireNonEmptyString(item.optionC, `questions[${idx}].optionC`);
    const optionD = requireNonEmptyString(item.optionD, `questions[${idx}].optionD`);
    if (typeof item.explanation !== "string" || item.explanation.trim().length === 0) {
      throw new CorruptedSessionDataError(`Trường questions[${idx}].explanation không hợp lệ hoặc bị rỗng`);
    }
    const explanation = item.explanation;
    const correctAnswer = validateOptionKey(item.correctAnswer);
    if (!correctAnswer) {
      throw new CorruptedSessionDataError(`questions[${idx}].correctAnswer không hợp lệ`);
    }
    const createdAt = requireNonEmptyString(item.createdAt, `questions[${idx}].createdAt`);

    let difficultyLevel: number | undefined;
    if (item.difficultyLevel !== undefined) {
      if (
        typeof item.difficultyLevel !== "number" ||
        !Number.isInteger(item.difficultyLevel) ||
        item.difficultyLevel < 1 ||
        item.difficultyLevel > 5
      ) {
        throw new CorruptedSessionDataError(`questions[${idx}].difficultyLevel không hợp lệ`);
      }
      difficultyLevel = item.difficultyLevel;
    }

    return {
      id,
      questionText,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer,
      explanation,
      createdAt,
      ...(difficultyLevel !== undefined ? { difficultyLevel } : {}),
    };
  });
}

export function parseVerifiedAnswersStrict(
  rawJson: string,
  questions: StoredQuizQuestion[]
): VerifiedQuizAnswer[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new CorruptedSessionDataError("verifiedAnswersJson không phải JSON hợp lệ");
  }

  if (!Array.isArray(parsed)) {
    throw new CorruptedSessionDataError("verifiedAnswersJson phải là mảng câu trả lời");
  }

  const questionMap = new Map(questions.map((q) => [q.id, q]));
  const seenQuestionIds = new Set<string>();

  return parsed.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw new CorruptedSessionDataError(`verifiedAnswers[${idx}] không hợp lệ`);
    }

    const questionId = requireNonEmptyString(item.questionId, `verifiedAnswers[${idx}].questionId`);
    if (seenQuestionIds.has(questionId)) {
      throw new CorruptedSessionDataError(
        `verifiedAnswers chứa trùng lặp cho câu hỏi ${questionId}`
      );
    }
    seenQuestionIds.add(questionId);

    const question = questionMap.get(questionId);
    if (!question) {
      throw new CorruptedSessionDataError(
        `verifiedAnswers[${idx}] tham chiếu câu hỏi không tồn tại trong session: ${questionId}`
      );
    }

    const selectedOption = validateOptionKey(item.selectedOption);
    const correctAnswer = validateOptionKey(item.correctAnswer);
    if (!selectedOption || !correctAnswer) {
      throw new CorruptedSessionDataError(`verifiedAnswers[${idx}] có lựa chọn hoặc đáp án sai`);
    }

    if (typeof item.isCorrect !== "boolean") {
      throw new CorruptedSessionDataError(`verifiedAnswers[${idx}].isCorrect phải là boolean`);
    }

    if (
      correctAnswer !== question.correctAnswer ||
      item.isCorrect !== (selectedOption === question.correctAnswer)
    ) {
      throw new CorruptedSessionDataError(
        `verifiedAnswers[${idx}] không nhất quán với đáp án chuẩn trên server`
      );
    }

    if (typeof item.explanation !== "string" || item.explanation.trim().length === 0) {
      throw new CorruptedSessionDataError(
        `verifiedAnswers[${idx}].explanation rỗng hoặc không phải chuỗi`
      );
    }
    if (item.explanation !== question.explanation) {
      throw new CorruptedSessionDataError(
        `verifiedAnswers[${idx}].explanation không khớp với câu hỏi gốc`
      );
    }

    const answeredAt = requireValidIsoTimestamp(
      item.answeredAt,
      `verifiedAnswers[${idx}].answeredAt`
    );

    return {
      questionId,
      selectedOption,
      isCorrect: item.isCorrect,
      correctAnswer,
      explanation: item.explanation,
      answeredAt,
    };
  });
}

export function toClientQuizQuestion(q: StoredQuizQuestion): ClientQuizQuestion {
  return {
    id: q.id,
    questionText: q.questionText,
    optionA: q.optionA,
    optionB: q.optionB,
    optionC: q.optionC,
    optionD: q.optionD,
    ...(q.difficultyLevel !== undefined ? { difficultyLevel: q.difficultyLevel } : {}),
  };
}

function toClientQuizSessionView(session: QuizSessionRecord): ClientQuizSessionView {
  const storedQuestions = parseStoredQuestionsStrict(session.questionsJson);
  const verifiedAnswers = parseVerifiedAnswersStrict(session.verifiedAnswersJson, storedQuestions);

  return {
    id: session.id,
    youtubeVideoId: session.youtubeVideoId,
    videoId: session.videoId,
    status: (session.status as QuizSessionStatus) || QUIZ_SESSION_STATUS.ACTIVE,
    mode: (session.mode as QuizSessionMode) || QUIZ_SESSION_MODE.STANDARD,
    targetCount: session.targetCount,
    currentDifficulty: session.currentDifficulty,
    questions: storedQuestions.map(toClientQuizQuestion),
    answeredItems: verifiedAnswers,
    answeredCount: verifiedAnswers.length,
    correctCount: session.correctCount,
    expiresAt: session.expiresAt,
    submittedAt: session.submittedAt,
    createdAt: session.createdAt,
  };
}

export type ResolvedSessionState =
  | { state: "ACTIVE"; session: QuizSessionRecord }
  | { state: "SUBMITTED"; session: QuizSessionRecord }
  | { state: "EXPIRED"; session: QuizSessionRecord }
  | { state: "NOT_FOUND" }
  | { state: "CONCURRENT_CONFLICT" };

/**
 * Kiểm tra trạng thái & thời hạn session; nếu ACTIVE nhưng đã quá hạn sẽ cố gắng
 * chuyển EXPIRED nguyên tử, kiểm tra updateMany.count và đọc lại DB nếu xảy ra race.
 */
export async function resolveSessionState(
  tx: Pick<typeof prisma, "quizSession">,
  session: QuizSessionRecord,
  now: Date
): Promise<ResolvedSessionState> {
  if (session.status === QUIZ_SESSION_STATUS.SUBMITTED) {
    return { state: "SUBMITTED", session };
  }
  if (session.status === QUIZ_SESSION_STATUS.EXPIRED) {
    return { state: "EXPIRED", session };
  }
  if (session.status !== QUIZ_SESSION_STATUS.ACTIVE) {
    return { state: "CONCURRENT_CONFLICT" };
  }
  if (session.expiresAt > now) {
    return { state: "ACTIVE", session };
  }

  const expiredUpdate = await tx.quizSession.updateMany({
    where: {
      id: session.id,
      userId: session.userId,
      status: QUIZ_SESSION_STATUS.ACTIVE,
      expiresAt: { lte: now },
      version: session.version,
    },
    data: {
      status: QUIZ_SESSION_STATUS.EXPIRED,
      version: { increment: 1 },
    },
  });

  if (expiredUpdate.count === 1) {
    return {
      state: "EXPIRED",
      session: {
        ...session,
        status: QUIZ_SESSION_STATUS.EXPIRED,
        version: session.version + 1,
      },
    };
  }

  // Không cập nhật được -> đọc lại trạng thái mới nhất trong DB
  const latest = await tx.quizSession.findUnique({ where: { id: session.id } });
  if (!latest) {
    return { state: "NOT_FOUND" };
  }
  if (latest.status === QUIZ_SESSION_STATUS.SUBMITTED) {
    return { state: "SUBMITTED", session: latest };
  }
  if (latest.status === QUIZ_SESSION_STATUS.EXPIRED) {
    return { state: "EXPIRED", session: latest };
  }
  if (latest.status === QUIZ_SESSION_STATUS.ACTIVE && latest.expiresAt > now) {
    return { state: "ACTIVE", session: latest };
  }

  return { state: "CONCURRENT_CONFLICT" };
}

export function handleSessionError<T>(error: unknown): ServiceResult<T> {
  if (error instanceof CorruptedSessionDataError) {
    return {
      success: false,
      error: "Dữ liệu phiên làm bài không hợp lệ hoặc bị hỏng",
      code: "CORRUPTED_SESSION_DATA",
    };
  }
  const message = error instanceof Error ? error.message : "Lỗi máy chủ";
  return { success: false, error: message, code: "SERVER_ERROR" };
}

/**
 * Tạo một QuizSession mới thuộc về user đã xác thực.
 * Nếu truyền videoId !== null thì xác minh bản ghi Video tồn tại và khớp youtubeVideoId.
 */
export async function createQuizSessionService(input: {
  userId: string;
  youtubeVideoId: string;
  videoId?: number | null;
  mode?: QuizSessionMode;
  targetCount?: number;
  currentDifficulty?: number;
  ttlMs?: number;
}): Promise<ServiceResult<ClientQuizSessionView>> {
  const userId = normalizeNonEmptyId(input.userId);
  const youtubeVideoId = normalizeNonEmptyId(input.youtubeVideoId);

  if (!userId) {
    return { success: false, error: "Chưa đăng nhập", code: "UNAUTHORIZED" };
  }
  if (!youtubeVideoId) {
    return { success: false, error: "Thiếu mã video", code: "INVALID_INPUT" };
  }

  const mode = input.mode ?? QUIZ_SESSION_MODE.STANDARD;
  if (mode !== QUIZ_SESSION_MODE.STANDARD && mode !== QUIZ_SESSION_MODE.ADAPTIVE) {
    return { success: false, error: "Chế độ quiz không hợp lệ", code: "INVALID_INPUT" };
  }

  const targetCount = input.targetCount ?? 5;
  if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > MAX_QUIZ_QUESTIONS) {
    return { success: false, error: "Số lượng câu hỏi không hợp lệ", code: "INVALID_INPUT" };
  }

  const rawTtl = input.ttlMs ?? DEFAULT_QUIZ_SESSION_TTL_MS;
  if (
    typeof rawTtl !== "number" ||
    !Number.isFinite(rawTtl) ||
    rawTtl < MIN_QUIZ_SESSION_TTL_MS ||
    rawTtl > MAX_QUIZ_SESSION_TTL_MS
  ) {
    return { success: false, error: "Thời hạn phiên không hợp lệ", code: "INVALID_INPUT" };
  }

  const videoId =
    input.videoId === undefined || input.videoId === null
      ? null
      : Number.isInteger(input.videoId) && input.videoId > 0
        ? input.videoId
        : undefined;
  if (videoId === undefined) {
    return { success: false, error: "videoId không hợp lệ", code: "INVALID_INPUT" };
  }

  try {
    if (videoId !== null) {
      const videoRecord = await prisma.video.findUnique({
        where: { id: videoId },
        select: { id: true, youtubeUrl: true },
      });

      if (!videoRecord) {
        return { success: false, error: "Video không tồn tại", code: "VIDEO_NOT_FOUND" };
      }

      if (!doesYoutubeUrlMatchVideoId(videoRecord.youtubeUrl, youtubeVideoId)) {
        return {
          success: false,
          error: "videoId và youtubeVideoId không tương ứng",
          code: "VIDEO_MISMATCH",
        };
      }
    }

    const expiresAt = new Date(Date.now() + rawTtl);
    const created = await prisma.quizSession.create({
      data: {
        userId,
        videoId,
        youtubeVideoId,
        status: QUIZ_SESSION_STATUS.ACTIVE,
        mode,
        targetCount,
        currentDifficulty: clampDifficulty(input.currentDifficulty),
        questionsJson: "[]",
        verifiedAnswersJson: "[]",
        correctCount: 0,
        expiresAt,
      },
    });

    return { success: true, data: toClientQuizSessionView(created) };
  } catch (error: unknown) {
    return handleSessionError(error);
  }
}

/**
 * Kiểm tra tồn tại, quyền sở hữu, trạng thái và thời hạn của QuizSession.
 * Luôn trả dữ liệu an toàn (không bao gồm correctAnswer).
 */
export async function getQuizSessionForUserService(
  sessionId: string,
  userId: string
): Promise<ServiceResult<ClientQuizSessionView>> {
  const cleanSessionId = normalizeNonEmptyId(sessionId);
  const cleanUserId = normalizeNonEmptyId(userId);

  if (!cleanUserId) {
    return { success: false, error: "Chưa đăng nhập", code: "UNAUTHORIZED" };
  }
  if (!cleanSessionId) {
    return { success: false, error: "Thiếu mã phiên làm bài", code: "INVALID_INPUT" };
  }

  try {
    return await prisma.$transaction(async (tx): Promise<ServiceResult<ClientQuizSessionView>> => {
      const session = await tx.quizSession.findUnique({
        where: { id: cleanSessionId },
      });

      if (!session) {
        return { success: false, error: "Phiên làm bài không tồn tại", code: "NOT_FOUND" };
      }
      if (session.userId !== cleanUserId) {
        return {
          success: false,
          error: "Không có quyền truy cập phiên làm bài này",
          code: "FORBIDDEN",
        };
      }

      const resolved = await resolveSessionState(tx, session, new Date());
      if (resolved.state === "NOT_FOUND") {
        return { success: false, error: "Phiên làm bài không tồn tại", code: "NOT_FOUND" };
      }
      if (resolved.state === "CONCURRENT_CONFLICT") {
        return {
          success: false,
          error: "Phiên làm bài đang được cập nhật đồng thời, vui lòng thử lại",
          code: "CONCURRENT_CONFLICT",
        };
      }

      return { success: true, data: toClientQuizSessionView(resolved.session) };
    });
  } catch (error: unknown) {
    return handleSessionError(error);
  }
}

/**
 * Kiểm tra nhanh xem phiên của đúng user đã được nộp (SUBMITTED) hay chưa.
 */
export async function isQuizSessionSubmittedService(
  sessionId: string,
  userId: string
): Promise<
  ServiceResult<{
    status: QuizSessionStatus;
    isSubmitted: boolean;
    submittedAt: Date | null;
  }>
> {
  const sessionRes = await getQuizSessionForUserService(sessionId, userId);
  if (!sessionRes.success) return sessionRes;

  return {
    success: true,
    data: {
      status: sessionRes.data.status,
      isSubmitted: sessionRes.data.status === QUIZ_SESSION_STATUS.SUBMITTED,
      submittedAt: sessionRes.data.submittedAt,
    },
  };
}

/**
 * Validate và lưu bộ câu hỏi AI sinh ra vào QuizSession đang ACTIVE.
 * Chỉ trả danh sách câu hỏi đã loại bỏ correctAnswer cho client.
 */
export async function saveGeneratedQuestionsToSessionService(input: {
  sessionId: string;
  userId: string;
  questions: unknown;
  expectedCount: number;
  questionIds?: string[];
  difficultyLevel?: number;
}): Promise<ServiceResult<{ questions: ClientQuizQuestion[]; totalQuestions: number }>> {
  const cleanSessionId = normalizeNonEmptyId(input.sessionId);
  const cleanUserId = normalizeNonEmptyId(input.userId);

  if (!cleanUserId) {
    return { success: false, error: "Chưa đăng nhập", code: "UNAUTHORIZED" };
  }
  if (!cleanSessionId) {
    return { success: false, error: "Thiếu mã phiên làm bài", code: "INVALID_INPUT" };
  }

  let validatedQuestions: GeneratedQuizQuestion[];
  try {
    validatedQuestions = validateGeneratedQuizQuestions(input.questions, input.expectedCount);
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "Dữ liệu câu hỏi không hợp lệ",
      code: "INVALID_AI_DATA",
    };
  }

  if (input.questionIds !== undefined) {
    if (!Array.isArray(input.questionIds) || input.questionIds.length !== validatedQuestions.length) {
      return { success: false, error: "Danh sách ID câu hỏi không khớp", code: "INVALID_INPUT" };
    }
  }

  const batchIds = new Set<string>();
  const nowIso = new Date().toISOString();
  const difficulty =
    input.difficultyLevel !== undefined ? clampDifficulty(input.difficultyLevel) : undefined;

  const newStoredQuestions: StoredQuizQuestion[] = [];
  for (let i = 0; i < validatedQuestions.length; i++) {
    const rawId = input.questionIds ? normalizeNonEmptyId(input.questionIds[i]) : randomUUID();
    if (!rawId) {
      return { success: false, error: "ID câu hỏi không được rỗng", code: "INVALID_INPUT" };
    }
    if (batchIds.has(rawId)) {
      return { success: false, error: "Phát hiện ID câu hỏi bị trùng lặp", code: "DUPLICATE_QUESTION_ID" };
    }
    batchIds.add(rawId);

    newStoredQuestions.push({
      id: rawId,
      ...validatedQuestions[i],
      ...(difficulty !== undefined ? { difficultyLevel: difficulty } : {}),
      createdAt: nowIso,
    });
  }

  try {
    return await prisma.$transaction(async (tx) => {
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
      if (resolved.state === "CONCURRENT_CONFLICT") {
        return {
          success: false,
          error: "Phiên làm bài đã thay đổi bởi yêu cầu khác, vui lòng thử lại",
          code: "CONCURRENT_CONFLICT",
        };
      }

      const session = resolved.session;
      const existingQuestions = parseStoredQuestionsStrict(session.questionsJson);
      parseVerifiedAnswersStrict(session.verifiedAnswersJson, existingQuestions);

      const existingIds = new Set(existingQuestions.map((q) => q.id));
      for (const q of newStoredQuestions) {
        if (existingIds.has(q.id)) {
          return {
            success: false,
            error: "Câu hỏi bị trùng ID trong phiên làm bài",
            code: "DUPLICATE_QUESTION_ID",
          };
        }
      }

      if (existingQuestions.length + newStoredQuestions.length > session.targetCount) {
        return {
          success: false,
          error: "Số lượng câu hỏi vượt quá giới hạn của phiên",
          code: "QUESTION_LIMIT_EXCEEDED",
        };
      }

      const mergedQuestions = [...existingQuestions, ...newStoredQuestions];

      const updated = await tx.quizSession.updateMany({
        where: {
          id: cleanSessionId,
          userId: cleanUserId,
          status: QUIZ_SESSION_STATUS.ACTIVE,
          expiresAt: { gt: now },
          version: session.version,
        },
        data: {
          questionsJson: JSON.stringify(mergedQuestions),
          ...(difficulty !== undefined ? { currentDifficulty: difficulty } : {}),
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        return {
          success: false,
          error: "Phiên làm bài đã thay đổi bởi yêu cầu khác, vui lòng thử lại",
          code: "CONCURRENT_CONFLICT",
        };
      }

      return {
        success: true,
        data: {
          questions: newStoredQuestions.map(toClientQuizQuestion),
          totalQuestions: mergedQuestions.length,
        },
      };
    });
  } catch (error: unknown) {
    return handleSessionError(error);
  }
}

/**
 * Xác minh một câu trả lời dựa trên đáp án chuẩn lưu trên server và ghi nhận nguyên tử.
 * Không tin tưởng đáp án đúng từ client.
 */
export async function recordVerifiedQuizAnswerService(input: {
  sessionId: string;
  userId: string;
  questionId: string;
  selectedOption: unknown;
}): Promise<
  ServiceResult<{
    questionId: string;
    selectedOption: QuizOptionKey;
    isCorrect: boolean;
    correctAnswer: QuizOptionKey;
    explanation: string;
    answeredCount: number;
    correctCount: number;
    totalQuestionsLoaded: number;
    targetCount: number;
    nextDifficulty: number;
    idempotentReplay: boolean;
  }>
> {
  const cleanSessionId = normalizeNonEmptyId(input.sessionId);
  const cleanUserId = normalizeNonEmptyId(input.userId);
  const cleanQuestionId = normalizeNonEmptyId(input.questionId);
  const selectedOption = validateOptionKey(input.selectedOption);

  if (!cleanUserId) {
    return { success: false, error: "Chưa đăng nhập", code: "UNAUTHORIZED" };
  }
  if (!cleanSessionId || !cleanQuestionId || !selectedOption) {
    return {
      success: false,
      error: "Dữ liệu câu trả lời không hợp lệ",
      code: "INVALID_INPUT",
    };
  }

  try {
    return await prisma.$transaction(async (tx) => {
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
      if (resolved.state === "CONCURRENT_CONFLICT") {
        return {
          success: false,
          error: "Phiên làm bài đã thay đổi bởi yêu cầu khác, vui lòng thử lại",
          code: "CONCURRENT_CONFLICT",
        };
      }

      const session = resolved.session;
      const questions = parseStoredQuestionsStrict(session.questionsJson);
      const question = questions.find((q) => q.id === cleanQuestionId);
      if (!question) {
        return {
          success: false,
          error: "Câu hỏi không thuộc phiên làm bài này",
          code: "QUESTION_NOT_IN_SESSION",
        };
      }

      const existingAnswers = parseVerifiedAnswersStrict(session.verifiedAnswersJson, questions);
      const existingAnswer = existingAnswers.find((a) => a.questionId === cleanQuestionId);
      if (existingAnswer) {
        if (existingAnswer.selectedOption === selectedOption) {
          return {
            success: true,
            data: {
              questionId: cleanQuestionId,
              selectedOption: existingAnswer.selectedOption,
              isCorrect: existingAnswer.isCorrect,
              correctAnswer: existingAnswer.correctAnswer,
              explanation: existingAnswer.explanation,
              answeredCount: existingAnswers.length,
              correctCount: session.correctCount,
              totalQuestionsLoaded: questions.length,
              targetCount: session.targetCount,
              nextDifficulty: session.currentDifficulty,
              idempotentReplay: true,
            },
          };
        }
        return {
          success: false,
          error: "Câu hỏi này đã được xác minh câu trả lời trước đó",
          code: "ALREADY_ANSWERED",
        };
      }

      const isCorrect = selectedOption === question.correctAnswer;
      const nextDifficulty =
        session.mode === QUIZ_SESSION_MODE.ADAPTIVE
          ? isCorrect
            ? Math.min(5, session.currentDifficulty + 1)
            : Math.max(1, session.currentDifficulty - 1)
          : session.currentDifficulty;

      const verifiedAnswer: VerifiedQuizAnswer = {
        questionId: cleanQuestionId,
        selectedOption,
        isCorrect,
        correctAnswer: question.correctAnswer,
        explanation: question.explanation,
        answeredAt: now.toISOString(),
      };

      const nextAnswers = [...existingAnswers, verifiedAnswer];
      const nextCorrectCount = nextAnswers.filter((a) => a.isCorrect).length;

      const updated = await tx.quizSession.updateMany({
        where: {
          id: cleanSessionId,
          userId: cleanUserId,
          status: QUIZ_SESSION_STATUS.ACTIVE,
          expiresAt: { gt: now },
          version: session.version,
        },
        data: {
          verifiedAnswersJson: JSON.stringify(nextAnswers),
          correctCount: nextCorrectCount,
          currentDifficulty: nextDifficulty,
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        return {
          success: false,
          error: "Phiên làm bài đã thay đổi bởi yêu cầu khác, vui lòng thử lại",
          code: "CONCURRENT_CONFLICT",
        };
      }

      return {
        success: true,
        data: {
          questionId: cleanQuestionId,
          selectedOption,
          isCorrect,
          correctAnswer: question.correctAnswer,
          explanation: question.explanation,
          answeredCount: nextAnswers.length,
          correctCount: nextCorrectCount,
          totalQuestionsLoaded: questions.length,
          targetCount: session.targetCount,
          nextDifficulty,
          idempotentReplay: false,
        },
      };
    });
  } catch (error: unknown) {
    return handleSessionError(error);
  }
}

/**
 * Chốt nộp bài (ACTIVE -> SUBMITTED) nguyên tử, xác minh toàn bộ đáp án trên server.
 */
export async function submitQuizSessionService(input: {
  sessionId: string;
  userId: string;
  answers?: Array<{ questionId: string; selectedOption: unknown }>;
}): Promise<
  ServiceResult<{
    sessionId: string;
    status: typeof QUIZ_SESSION_STATUS.SUBMITTED;
    correctCount: number;
    totalQuestions: number;
    submittedAt: Date;
    verifiedAnswers: VerifiedQuizAnswer[];
  }>
> {
  const cleanSessionId = normalizeNonEmptyId(input.sessionId);
  const cleanUserId = normalizeNonEmptyId(input.userId);

  if (!cleanUserId) {
    return { success: false, error: "Chưa đăng nhập", code: "UNAUTHORIZED" };
  }
  if (!cleanSessionId) {
    return { success: false, error: "Thiếu mã phiên làm bài", code: "INVALID_INPUT" };
  }

  try {
    return await prisma.$transaction(async (tx) => {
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
      if (resolved.state === "CONCURRENT_CONFLICT") {
        return {
          success: false,
          error: "Phiên làm bài đã được nộp hoặc hết hạn trước đó",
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

      const correctCount = verifiedAnswers.filter((a) => a.isCorrect).length;

      const updated = await tx.quizSession.updateMany({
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
          verifiedAnswersJson: JSON.stringify(verifiedAnswers),
          correctCount,
          version: { increment: 1 },
        },
      });

      if (updated.count !== 1) {
        return {
          success: false,
          error: "Phiên làm bài đã được nộp hoặc hết hạn trước đó",
          code: "CONCURRENT_CONFLICT",
        };
      }

      return {
        success: true,
        data: {
          sessionId: cleanSessionId,
          status: QUIZ_SESSION_STATUS.SUBMITTED,
          correctCount,
          totalQuestions: questions.length,
          submittedAt: now,
          verifiedAnswers,
        },
      };
    });
  } catch (error: unknown) {
    return handleSessionError(error);
  }
}
