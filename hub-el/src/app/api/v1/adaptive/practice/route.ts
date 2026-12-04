import { apiError, apiOk, guardAdaptiveRequest, PRACTICE_ERROR_STATUS, readJsonBody, serverError } from "@/services/adaptive/api-helpers";
import { createPractice, PracticeError } from "@/services/adaptive/practice.service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;
  const body = (await readJsonBody(req)) ?? {};
  try {
    return apiOk(await createPractice(guard.userId, { topicIds: body.topicIds, size: body.size }));
  } catch (error) {
    if (error instanceof PracticeError) return apiError(PRACTICE_ERROR_STATUS[error.code] ?? 400, error.code, error.message);
    return serverError("POST /adaptive/practice", error);
  }
}
