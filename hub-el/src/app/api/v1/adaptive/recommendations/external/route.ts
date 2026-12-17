import { apiError, apiOk, guardAdaptiveRequest, parsePositiveInt } from "@/services/adaptive/api-helpers";
import { getExternalVideos } from "@/services/adaptive/recommendation.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;
  const url = new URL(req.url);
  const topicId = parsePositiveInt(url.searchParams.get("topicId"));
  if (!topicId) return apiError(400, "INVALID_TOPIC_ID", "topicId phải là số nguyên dương.");
  const exclude = (url.searchParams.get("exclude") ?? "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 50);
  try {
    const items = await getExternalVideos(guard.userId, topicId, exclude);
    if (items === null) return apiError(404, "TOPIC_NOT_FOUND", "Bạn chưa học chủ đề này.");
    return apiOk({ items });
  } catch (error) {
    console.error("[adaptive] GET /adaptive/recommendations/external:", error);
    return apiError(502, "SEARCH_FAILED", "Không tìm được video trên YouTube lúc này.");
  }
}
