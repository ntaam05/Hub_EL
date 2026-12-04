import { apiOk, guardAdaptiveRequest, serverError } from "@/services/adaptive/api-helpers";
import { getRecommendations } from "@/services/adaptive/recommendation.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;
  try {
    return apiOk({ topics: await getRecommendations(guard.userId) });
  } catch (error) {
    return serverError("GET /adaptive/recommendations", error);
  }
}
