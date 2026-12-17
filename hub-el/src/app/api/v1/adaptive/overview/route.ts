import { apiOk, guardAdaptiveRequest, serverError } from "@/services/adaptive/api-helpers";
import { getAdaptiveOverview } from "@/services/adaptive/adaptive-query.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;
  try {
    return apiOk(await getAdaptiveOverview(guard.userId));
  } catch (error) {
    return serverError("GET /adaptive/overview", error);
  }
}
