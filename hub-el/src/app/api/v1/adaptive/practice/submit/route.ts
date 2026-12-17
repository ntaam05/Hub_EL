import { apiError, apiOk, guardAdaptiveRequest, PRACTICE_ERROR_STATUS, readJsonBody, serverError } from "@/services/adaptive/api-helpers";
import { PracticeError, submitPractice } from "@/services/adaptive/practice.service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;
  const body = await readJsonBody(req);
  if (!body || typeof body.practiceToken !== "string") return apiError(400, "INVALID_BODY", "Thiếu practiceToken.");
  if (!Array.isArray(body.answers)) return apiError(400, "INVALID_BODY", "answers phải là mảng.");
  try {
    return apiOk(await submitPractice(guard.userId, body.practiceToken, body.answers));
  } catch (error) {
    if (error instanceof PracticeError) return apiError(PRACTICE_ERROR_STATUS[error.code] ?? 400, error.code, error.message);
    return serverError("POST /adaptive/practice/submit", error);
  }
}
