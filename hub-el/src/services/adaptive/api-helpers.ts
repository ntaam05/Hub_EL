import { NextResponse } from "next/server";
import { authenticateApiRequest } from "@/lib/api-auth";
import { isAdaptiveEnabled, isOfflineEnabled } from "@/lib/adaptive";

export function apiOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ success: true, data }, init);
}

export function apiError(status: number, code: string, message: string) {
  return NextResponse.json({ success: false, error: { code, message } }, { status });
}

export function serverError(scope: string, error: unknown) {
  console.error(`[adaptive] ${scope}:`, error);
  return apiError(500, "INTERNAL_ERROR", "Lỗi máy chủ khi xử lý dữ liệu học tập.");
}

export type AdaptiveGuard = { userId: string; response: null } | { userId: null; response: NextResponse };

export function guardAdaptiveRequest(req: Request): AdaptiveGuard {
  if (!isAdaptiveEnabled()) {
    return { userId: null, response: apiError(404, "FEATURE_DISABLED", "Tính năng phân tích học tập chưa được bật.") };
  }
  const auth = authenticateApiRequest(req);
  if (auth.errorResponse) return { userId: null, response: auth.errorResponse };
  return { userId: auth.userId, response: null };
}

export function guardOfflineRequest(req: Request): AdaptiveGuard {
  if (!isOfflineEnabled()) {
    return { userId: null, response: apiError(404, "FEATURE_DISABLED", "Tính năng học offline chưa được bật.") };
  }
  const auth = authenticateApiRequest(req);
  if (auth.errorResponse) return { userId: null, response: auth.errorResponse };
  return { userId: auth.userId, response: null };
}

export function parsePositiveInt(value: string | null | undefined): number | null | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export const PRACTICE_ERROR_STATUS: Record<string, number> = {
  NO_TOPICS: 422,
  NO_QUESTIONS: 422,
  INVALID_TOKEN: 400,
  TOKEN_EXPIRED: 410,
  IN_PROGRESS: 409,
  CONFIG_ERROR: 500,
  INVALID_TIME: 400,
};

export async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
