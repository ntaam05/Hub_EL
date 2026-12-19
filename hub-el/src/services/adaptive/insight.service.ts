import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { MASTERY_STATUS } from "@/lib/adaptive";

export const INSIGHT_COOLDOWN_MS = 10 * 60 * 1000;
const AI_TIMEOUT_MS = 20000;
const MAX_TOPICS_IN_PROMPT = 40;
const MAX_TEXT = 360;
const MAX_ITEMS = 4;
const DEFAULT_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

export interface InsightContent {
  summary: string;
  strengths: string[];
  focus: { topic: string; advice: string }[];
  nextSteps: string[];
}

export type InsightResponse =
  | { status: "INSUFFICIENT_DATA" }
  | { status: "READY"; source: "AI" | "RULES"; cached: boolean; stale: boolean; generatedAt: string; insight: InsightContent };

export interface InsightBasisTopic {
  name: string;
  status: string;
  score: number;
  attempts: number;
  correctRate: number;
  recent?: boolean;
}

export async function buildInsightBasis(userId: string): Promise<InsightBasisTopic[]> {
  // Lấy toàn bộ chủ đề/video mà học viên đã làm quiz (tối đa 40 mục), sắp theo độ ưu tiên cần ôn
  const rows = await prisma.userTopicMastery.findMany({
    where: { userId, attemptsCount: { gt: 0 } },
    orderBy: [{ masteryScore: "asc" }, { lastPracticedAt: "desc" }],
    take: MAX_TOPICS_IN_PROMPT,
    include: { topic: { select: { name: true } } },
  });

  const mostRecent = [...rows]
    .sort((a, b) => (b.lastPracticedAt?.getTime() ?? 0) - (a.lastPracticedAt?.getTime() ?? 0))
    .slice(0, 3);
  const recentIds = new Set(mostRecent.map((r) => r.topicId));

  return rows.map((r) => ({
    name: r.topic.name,
    status: r.status,
    score: Math.round(r.masteryScore),
    attempts: r.attemptsCount,
    correctRate: r.attemptsCount ? Math.round((r.correctCount / r.attemptsCount) * 100) : 0,
    ...(recentIds.has(r.topicId) ? { recent: true } : {}),
  }));
}

export function hashBasis(basis: InsightBasisTopic[]): string {
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex");
}

export function buildInsightPrompt(basis: InsightBasisTopic[]): string {
  return `Bạn là cố vấn học tập thân thiện của nền tảng học trực tuyến Hub-EL. Dựa trên TOÀN BỘ danh sách các bài học/video quiz mà học viên đã làm, hãy nhận xét chi tiết bằng tiếng Việt.

Ý nghĩa các trường: "name" = tên bài học/video; "status" = trạng thái (MASTERED = nắm vững >= 80%; LEARNING = đang học 60-79%; WEAK = cần cải thiện < 60%; NEW = mới làm ít câu); "score" = tỉ lệ thành thạo hiện tại (%); "attempts" = tổng số câu hỏi đã làm; "correctRate" = tỉ lệ đúng tích lũy (%); "recent": true = bài quiz học viên vừa làm gần nhất.

Dữ liệu toàn bộ quiz đã làm (JSON): ${JSON.stringify(basis)}

Yêu cầu:
- Chỉ nhắc tới các bài học/chủ đề có trong dữ liệu, dùng ĐÚNG NGUYÊN VĂN tên trong trường "name".
- "summary": 2-3 câu đánh giá tổng thể học viên đang làm như thế nào trên toàn bộ các bài quiz đã làm, chỉ rõ phần nào cần ưu tiên ôn tập trước nhất.
- "strengths": tối đa 3 điểm mạnh (các bài đạt điểm cao >= 80%).
- "focus": tối đa 4 bài học/chủ đề CẦN TẬP TRUNG ÔN TẬP THEO THỨ TỰ ƯU TIÊN TỪ CAO ĐẾN THẤP (ưu tiên bài có score < 60% trước, sau đó tới bài 60-79%). Mỗi mục gồm "topic" (ĐÚNG NGUYÊN VĂN "name") và "advice" (hướng dẫn ôn tập cụ thể: cần xem lại phần nào, làm lại câu sai ra sao).
- "nextSteps": tối đa 4 bước hướng dẫn ôn tập cụ thể theo thứ tự ưu tiên để cải thiện ngay.

Chỉ trả về JSON đúng cấu trúc:
{"summary": "...", "strengths": ["..."], "focus": [{"topic": "...", "advice": "..."}], "nextSteps": ["..."]}`;
}

const clip = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
};

export function sanitizeInsight(raw: unknown, basis: InsightBasisTopic[]): InsightContent | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const summary = clip(obj.summary);
  if (!summary) return null;
  const list = (value: unknown) => (Array.isArray(value) ? value.map(clip).filter((s): s is string => s !== null).slice(0, MAX_ITEMS) : []);
  const known = new Set(basis.map((b) => b.name.toLowerCase()));
  const focus = Array.isArray(obj.focus)
    ? obj.focus
        .map((f) => {
          const item = (f ?? {}) as Record<string, unknown>;
          const topic = clip(item.topic);
          const advice = clip(item.advice);
          return topic && advice && known.has(topic.toLowerCase()) ? { topic, advice } : null;
        })
        .filter((f): f is { topic: string; advice: string } => f !== null)
        .slice(0, MAX_ITEMS)
    : [];
  return { summary, strengths: list(obj.strengths), focus, nextSteps: list(obj.nextSteps) };
}

export function buildRuleInsight(basis: InsightBasisTopic[]): InsightContent {
  const weak = basis.filter((b) => b.status === MASTERY_STATUS.WEAK || (b.status === MASTERY_STATUS.NEW && (b.score < 50 || (b.correctRate < 100 && b.score < 60)))).sort((a, b) => a.score - b.score);
  const learning = basis.filter((b) => b.status === MASTERY_STATUS.LEARNING).sort((a, b) => a.score - b.score);
  const mastered = basis.filter((b) => b.status === MASTERY_STATUS.MASTERED).sort((a, b) => b.score - a.score);
  const parts = [`Bạn đã có dữ liệu đánh giá cho ${basis.length} chủ đề.`];
  if (mastered.length) parts.push(`${mastered.length} chủ đề đã nắm vững.`);
  if (weak.length) parts.push(`${weak.length} chủ đề cần cải thiện, nên ưu tiên ôn lại trước.`);
  else if (learning.length) parts.push("Không có chủ đề nào quá yếu, hãy củng cố các chủ đề đang học để đạt mức nắm vững.");
  const focusSource = [...weak, ...learning].slice(0, MAX_ITEMS);
  return {
    summary: parts.join(" "),
    strengths: mastered.slice(0, MAX_ITEMS).map((m) => `${m.name}: ${m.score}% (${m.attempts} câu).`),
    focus: focusSource.map((f) => ({
      topic: f.name,
      advice:
        f.status === MASTERY_STATUS.WEAK || f.score < 60
          ? `Tỉ lệ thành thạo ${f.score}%. Xem lại video gợi ý rồi làm bài "Luyện điểm yếu" cho chủ đề này.`
          : `Tỉ lệ thành thạo ${f.score}%. Luyện thêm vài câu để vượt ngưỡng 80%.`,
    })),
    nextSteps: [
      focusSource.length ? `Làm một bài luyện 10 câu cho "${focusSource[0].name}".` : "Học thêm một video mới và làm quiz.",
      "Quay lại trang này sau mỗi lần học để xem tiến bộ.",
    ],
  };
}

export async function callGeminiJson(prompt: string): Promise<unknown> {
  const keys = (process.env.GEMINI_API_KEYS || "").split(",").map((k) => k.trim()).filter(Boolean);
  if (keys.length === 0) throw new Error("GEMINI_API_KEYS chưa được cấu hình");
  const url = process.env.GEMINI_API_URL || DEFAULT_API_URL;
  const body = JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { response_mime_type: "application/json", temperature: 0.4 } });
  const start = Math.floor(Math.random() * keys.length);
  let lastError: unknown = null;
  for (let i = 0; i < keys.length; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
    try {
      const res = await fetch(`${url}?key=${keys[(start + i) % keys.length]}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      const text: unknown = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text !== "string") throw new Error("Phản hồi AI trống");
      return JSON.parse(text.replace(/```json/gi, "").replace(/```/g, "").replace(/[\u0000-\u001F]+/g, " ").trim());
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error("AI không phản hồi");
}

function parseCached(content: string): { source: "AI" | "RULES"; insight: InsightContent } | null {
  try {
    const parsed = JSON.parse(content) as { source?: string; insight?: InsightContent };
    if (!parsed.insight?.summary) return null;
    return { source: parsed.source === "AI" ? "AI" : "RULES", insight: parsed.insight };
  } catch {
    return null;
  }
}

export async function getInsight(userId: string, now = Date.now()): Promise<InsightResponse> {
  const basis = await buildInsightBasis(userId);
  if (basis.length === 0) return { status: "INSUFFICIENT_DATA" };
  const basisHash = hashBasis(basis);
  const cache = await prisma.adaptiveInsightCache.findUnique({ where: { userId } });
  const cached = cache ? parseCached(cache.content) : null;

  if (cache && cached) {
    const coolingDown = now - cache.createdAt.getTime() < INSIGHT_COOLDOWN_MS;
    const generatedAt = cache.createdAt.toISOString();
    if (cache.basisHash === basisHash && (cached.source === "AI" || coolingDown)) {
      return { status: "READY", ...cached, cached: true, stale: false, generatedAt };
    }
    if (coolingDown && cached.source === "AI") {
      return { status: "READY", ...cached, cached: true, stale: true, generatedAt };
    }
    if (coolingDown) {
      const insight = buildRuleInsight(basis);
      await prisma.adaptiveInsightCache.update({
        where: { userId },
        data: { content: JSON.stringify({ source: "RULES", insight }), basisHash, createdAt: cache.createdAt },
      });
      return { status: "READY", source: "RULES", insight, cached: false, stale: false, generatedAt };
    }
  }

  let source: "AI" | "RULES" = "AI";
  let insight: InsightContent | null = null;
  try {
    insight = sanitizeInsight(await callGeminiJson(buildInsightPrompt(basis)), basis);
    if (!insight) console.warn("[adaptive] insight: phản hồi AI không hợp lệ, dùng nhận xét tự động");
  } catch (error) {
    console.warn("[adaptive] insight: gọi AI thất bại:", error instanceof Error ? error.message : error);
  }

  if (!insight) {
    if (cache && cached && cached.source === "AI") {
      return { status: "READY", ...cached, cached: true, stale: true, generatedAt: cache.createdAt.toISOString() };
    }
    source = "RULES";
    insight = buildRuleInsight(basis);
  }

  const content = JSON.stringify({ source, insight });
  const saved = await prisma.adaptiveInsightCache.upsert({
    where: { userId },
    create: { userId, content, basisHash },
    update: { content, basisHash, createdAt: new Date(now) },
  });
  return { status: "READY", source, insight, cached: false, stale: false, generatedAt: saved.createdAt.toISOString() };
}

export async function getInsightSafely(userId: string): Promise<InsightResponse | null> {
  try {
    return await getInsight(userId);
  } catch (error) {
    console.error("[adaptive] insight:", error);
    return null;
  }
}
