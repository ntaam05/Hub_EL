import { apiError, apiOk, guardAdaptiveRequest, parsePositiveInt, serverError } from "@/services/adaptive/api-helpers";
import { isMasteryStatus, listUserTopics, TOPIC_SORTS, type TopicSort } from "@/services/adaptive/adaptive-query.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;

  const params = new URL(req.url).searchParams;
  const status = params.get("status");
  const sort = params.get("sort");
  const page = parsePositiveInt(params.get("page"));
  const limit = parsePositiveInt(params.get("limit"));

  if (status && !isMasteryStatus(status)) {
    return apiError(400, "INVALID_STATUS", "status phải là một trong: NEW, WEAK, LEARNING, MASTERED.");
  }
  if (sort && !(TOPIC_SORTS as readonly string[]).includes(sort)) {
    return apiError(400, "INVALID_SORT", `sort phải là một trong: ${TOPIC_SORTS.join(", ")}.`);
  }
  if (page === null || limit === null) {
    return apiError(400, "INVALID_PAGINATION", "page và limit phải là số nguyên dương.");
  }

  try {
    return apiOk(
      await listUserTopics(guard.userId, {
        status: status && isMasteryStatus(status) ? status : undefined,
        sort: (sort as TopicSort | null) ?? undefined,
        page,
        limit,
      })
    );
  } catch (error) {
    return serverError("GET /adaptive/topics", error);
  }
}
