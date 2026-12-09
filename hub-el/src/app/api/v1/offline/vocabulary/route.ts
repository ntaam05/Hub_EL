import { apiOk, guardOfflineRequest, serverError } from "@/services/adaptive/api-helpers";
import { getOfflineVocabulary } from "@/services/offline/package.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = guardOfflineRequest(req);
  if (guard.response) return guard.response;
  try {
    return apiOk(await getOfflineVocabulary(guard.userId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("GET /offline/vocabulary", error);
  }
}
