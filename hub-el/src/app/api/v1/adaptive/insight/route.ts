import { apiOk, guardAdaptiveRequest, serverError } from "@/services/adaptive/api-helpers";
import { getInsight } from "@/services/adaptive/insight.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;
  try {
    return apiOk(await getInsight(guard.userId));
  } catch (error) {
    return serverError("GET /adaptive/insight", error);
  }
}
