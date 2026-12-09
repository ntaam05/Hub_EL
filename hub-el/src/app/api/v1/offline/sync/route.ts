import { apiError, apiOk, guardOfflineRequest, readJsonBody, serverError } from "@/services/adaptive/api-helpers";
import { processOfflineSync, SyncRequestError } from "@/services/offline/sync.service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const guard = guardOfflineRequest(req);
  if (guard.response) return guard.response;
  const body = await readJsonBody(req);
  if (!body) return apiError(400, "INVALID_BODY", "Dữ liệu gửi lên không hợp lệ.");
  try {
    return apiOk(await processOfflineSync(guard.userId, body));
  } catch (error) {
    if (error instanceof SyncRequestError) return apiError(error.code === "TOO_MANY_OPERATIONS" ? 413 : 400, error.code, error.message);
    return serverError("POST /offline/sync", error);
  }
}
