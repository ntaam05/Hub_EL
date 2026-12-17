import { apiError, apiOk, guardAdaptiveRequest, parsePositiveInt, serverError } from "@/services/adaptive/api-helpers";
import { getTopicHistory } from "@/services/adaptive/adaptive-query.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ topicId: string }> }) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;

  const topicId = parsePositiveInt((await params).topicId);
  if (!topicId) return apiError(400, "INVALID_TOPIC_ID", "topicId phải là số nguyên dương.");

  try {
    const data = await getTopicHistory(guard.userId, topicId);
    if (!data) return apiError(404, "TOPIC_NOT_FOUND", "Không tìm thấy chủ đề kiến thức.");
    return apiOk(data);
  } catch (error) {
    return serverError("GET /adaptive/topics/:id/history", error);
  }
}
