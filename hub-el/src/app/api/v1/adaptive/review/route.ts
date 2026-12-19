import { apiError, apiOk, guardAdaptiveRequest, readJsonBody, serverError } from "@/services/adaptive/api-helpers";
import { recordQuizSessionLearningSafely } from "@/services/adaptive/quiz-session-learning.service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const guard = guardAdaptiveRequest(req);
  if (guard.response) return guard.response;

  const body = await readJsonBody(req);
  if (!body || typeof body.youtubeVideoId !== "string" || !body.youtubeVideoId.trim()) {
    return apiError(400, "INVALID_BODY", "Thiếu youtubeVideoId.");
  }
  if (!Array.isArray(body.questions) || !Array.isArray(body.verifiedAnswers)) {
    return apiError(400, "INVALID_BODY", "questions và verifiedAnswers phải là mảng.");
  }

  try {
    const res = await recordQuizSessionLearningSafely({
      userId: guard.userId,
      sessionId: `review-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      youtubeVideoId: body.youtubeVideoId.trim(),
      questions: body.questions,
      verifiedAnswers: body.verifiedAnswers,
      defaultDifficulty: 3,
    });
    return apiOk({ recorded: res && res.status === "RECORDED" ? res.recorded : 0 });
  } catch (error) {
    return serverError("POST /adaptive/review", error);
  }
}
