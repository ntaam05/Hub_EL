import { apiError, apiOk, guardOfflineRequest, parsePositiveInt, serverError } from "@/services/adaptive/api-helpers";
import { getOfflineWikiPackage } from "@/services/offline/package.service";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ cardId: string }> }) {
  const guard = guardOfflineRequest(req);
  if (guard.response) return guard.response;

  const cardId = parsePositiveInt((await params).cardId);
  if (!cardId) return apiError(400, "INVALID_CARD_ID", "cardId phải là số nguyên dương.");

  try {
    const data = await getOfflineWikiPackage(guard.userId, cardId);
    if (!data) return apiError(404, "CARD_NOT_OWNED", "Bạn chưa sở hữu thẻ bài này.");
    if (!data.hasLesson) return apiError(409, "LESSON_NOT_READY", "Thẻ này chưa có bài học. Hãy học thẻ một lần khi có mạng.");
    return apiOk(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("GET /offline/wiki/:cardId", error);
  }
}
