import { isAdaptiveEnabled } from "@/lib/adaptive";
import { PracticeError, submitPractice } from "@/services/adaptive/practice.service";

export const SYNC_MAX_OPERATIONS = 20;
export const SYNC_OPERATION_TYPES = ["PRACTICE_RESULT"] as const;
const MAX_OP_ID = 64;

export type SyncOperationType = (typeof SYNC_OPERATION_TYPES)[number];
export type SyncStatus = "APPLIED" | "DUPLICATE" | "REJECTED" | "RETRY";

export interface SyncOperationResult {
  opId: string;
  status: SyncStatus;
  code?: string;
  message?: string;
  result?: {
    correctCount: number;
    totalQuestions: number;
    scorePercent: number;
    changes: { topicId: number; name: string; scoreBefore: number; scoreAfter: number; statusAfter: string }[];
  };
}

export interface SyncResponse {
  serverTime: string;
  results: SyncOperationResult[];
}

export class SyncRequestError extends Error {
  constructor(public code: "INVALID_BODY" | "TOO_MANY_OPERATIONS", message: string) {
    super(message);
  }
}

const PERMANENT_PRACTICE_ERRORS = new Set(["INVALID_TOKEN", "TOKEN_EXPIRED", "INVALID_TIME", "NO_TOPICS", "NO_QUESTIONS"]);

function reject(opId: string, code: string, message: string): SyncOperationResult {
  return { opId, status: "REJECTED", code, message };
}

async function applyPracticeResult(userId: string, opId: string, op: Record<string, unknown>, now: number): Promise<SyncOperationResult> {
  if (!isAdaptiveEnabled()) return { opId, status: "RETRY", code: "FEATURE_DISABLED", message: "Tính năng phân tích học tập đang tắt." };
  const completedAt = typeof op.completedAt === "string" ? new Date(op.completedAt) : new Date(NaN);
  if (Number.isNaN(completedAt.getTime())) return reject(opId, "INVALID_TIME", "Thiếu hoặc sai thời điểm làm bài.");
  if (!Array.isArray(op.answers)) return reject(opId, "INVALID_BODY", "Thiếu danh sách câu trả lời.");
  try {
    const result = await submitPractice(userId, op.packToken, op.answers, { completedAt, now });
    return {
      opId,
      status: result.alreadySubmitted ? "DUPLICATE" : "APPLIED",
      result: {
        correctCount: result.correctCount,
        totalQuestions: result.totalQuestions,
        scorePercent: result.scorePercent,
        changes: result.changes.map((c) => ({ topicId: c.topicId, name: c.name, scoreBefore: c.scoreBefore, scoreAfter: c.scoreAfter, statusAfter: c.statusAfter })),
      },
    };
  } catch (error) {
    if (error instanceof PracticeError) {
      if (PERMANENT_PRACTICE_ERRORS.has(error.code)) return reject(opId, error.code, error.message);
      return { opId, status: "RETRY", code: error.code, message: error.message };
    }
    console.error("[offline] sync PRACTICE_RESULT:", error);
    return { opId, status: "RETRY", code: "INTERNAL_ERROR", message: "Máy chủ tạm thời không xử lý được, sẽ thử lại sau." };
  }
}

export async function processOfflineSync(userId: string, body: unknown, now = Date.now()): Promise<SyncResponse> {
  const operations = body && typeof body === "object" ? (body as { operations?: unknown }).operations : undefined;
  if (!Array.isArray(operations)) throw new SyncRequestError("INVALID_BODY", "Thiếu danh sách thao tác cần đồng bộ.");
  if (operations.length > SYNC_MAX_OPERATIONS) {
    throw new SyncRequestError("TOO_MANY_OPERATIONS", `Mỗi lần đồng bộ tối đa ${SYNC_MAX_OPERATIONS} thao tác.`);
  }

  const results: SyncOperationResult[] = [];
  const seen = new Set<string>();
  for (const raw of operations) {
    const op = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const opId = typeof op.opId === "string" ? op.opId.trim() : "";
    if (!opId || opId.length > MAX_OP_ID) {
      results.push(reject(opId.slice(0, MAX_OP_ID), "INVALID_OP_ID", "Mã thao tác không hợp lệ."));
      continue;
    }
    if (seen.has(opId)) {
      results.push({ opId, status: "DUPLICATE", code: "DUPLICATE_IN_BATCH", message: "Thao tác bị gửi lặp trong cùng lần đồng bộ." });
      continue;
    }
    seen.add(opId);
    if (op.type === "PRACTICE_RESULT") results.push(await applyPracticeResult(userId, opId, op, now));
    else results.push(reject(opId, "UNSUPPORTED_TYPE", "Loại thao tác không được hỗ trợ."));
  }
  return { serverTime: new Date(now).toISOString(), results };
}
