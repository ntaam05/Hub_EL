import { isAdaptiveEnabled } from "@/lib/adaptive";
import { apiError, apiOk, guardOfflineRequest, PRACTICE_ERROR_STATUS, readJsonBody, serverError } from "@/services/adaptive/api-helpers";
import { createOfflinePracticePack, PracticeError } from "@/services/adaptive/practice.service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const guard = guardOfflineRequest(req);
  if (guard.response) return guard.response;
  if (!isAdaptiveEnabled()) return apiError(404, "FEATURE_DISABLED", "Tính năng phân tích học tập chưa được bật.");
  const body = (await readJsonBody(req)) ?? {};
  try {
    return apiOk(await createOfflinePracticePack(guard.userId, { topicIds: body.topicIds, size: body.size }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof PracticeError) return apiError(PRACTICE_ERROR_STATUS[error.code] ?? 400, error.code, error.message);
    return serverError("POST /offline/practice-pack", error);
  }
}
