import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { MASTERY_STATUS } from "@/lib/adaptive";

export const INSIGHT_COOLDOWN_MS = 10 * 60 * 1000;
const AI_TIMEOUT_MS = 20000;
const MAX_TOPICS_IN_PROMPT = 12;
const MAX_TEXT = 320;
const MAX_ITEMS = 3;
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
}

export async function buildInsightBasis(userId: string): Promise<InsightBasisTopic[]> {
  const rows = await prisma.userTopicMastery.findMany({
    where: { userId, status: { not: MASTERY_STATUS.NEW } },
    orderBy: [{ masteryScore: "asc" }, { topicId: "asc" }],
    include: { topic: { select: { name: true } } },
  });
  const ordered = rows.length > MAX_TOPICS_IN_PROMPT ? [...rows.slice(0, MAX_TOPICS_IN_PROMPT - 4), ...rows.slice(-4)] : rows;
  return ordered.map((r) => ({
    name: r.topic.name,
    status: r.status,
    score: Math.round(r.masteryScore),
    attempts: r.attemptsCount,
    correctRate: r.attemptsCount ? Math.round((r.correctCount / r.attemptsCount) * 100) : 0,
  }));
}

export function hashBasis(basis: InsightBasisTopic[]): string {
  return createHash("sha256").update(JSON.stringify(basis)).digest("hex");
}

export function buildInsightPrompt(basis: InsightBasisTopic[]): string {
  return `Bạn là cố vấn học tập thân thiện của nền tảng học trực tuyến Hub-EL. Dựa trên dữ liệu mức thành thạo theo chủ đề của một học viên, hãy viết nhận xét ngắn gọn bằng tiếng Việt.

Ý nghĩa các trường: "name" = tên chủ đề; "status" = trạng thái (MASTERED = nắm vững, điểm >= 80; LEARNING = đang học; WEAK = cần cải thiện, điểm < 60); "score" = điểm thành thạo thang 0-100; "attempts" = tổng số câu hỏi đã trả lời về chủ đề (không phải số buổi học); "correctRate" = tỉ lệ trả lời đúng (%).

Dữ liệu (JSON): ${JSON.stringify(basis)}

Yêu cầu:
- Chỉ nhắc tới các chủ đề có trong dữ liệu, không bịa thêm chủ đề hay số liệu.
- Dữ liệu không có mốc thời gian: không dùng các cụm như "tuần qua", "hôm nay", "gần đây".
- Giọng văn tích cực, cụ thể, xưng "bạn".
- "summary": 2-3 câu tổng quan.
- "strengths": tối đa 3 ý về điểm mạnh (có thể rỗng).
- "focus": tối đa 3 chủ đề cần tập trung, mỗi mục gồm "topic" (đúng tên trong dữ liệu) và "advice" (1-2 câu gợi ý cách học).
- "nextSteps": tối đa 3 bước hành động cụ thể cho tuần này.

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
  const weak = basis.filter((b) => b.status === MASTERY_STATUS.WEAK).sort((a, b) => a.score - b.score);
  const learning = basis.filter((b) => b.status === MASTERY_STATUS.LEARNING).sort((a, b) => a.score - b.score);
  const mastered = basis.filter((b) => b.status === MASTERY_STATUS.MASTERED).sort((a, b) => b.score - a.score);
  const parts = [`Bạn đã có dữ liệu đánh giá cho ${basis.length} chủ đề.`];
  if (mastered.length) parts.push(`${mastered.length} chủ đề đã nắm vững.`);
  if (weak.length) parts.push(`${weak.length} chủ đề cần cải thiện, nên ưu tiên ôn lại trước.`);
  else if (learning.length) parts.push("Không có chủ đề nào quá yếu, hãy củng cố các chủ đề đang học để đạt mức nắm vững.");
  const focusSource = [...weak, ...learning].slice(0, MAX_ITEMS);
  return {
    summary: parts.join(" "),
    strengths: mastered.slice(0, MAX_ITEMS).map((m) => `${m.name}: ${m.score}/100, tỉ lệ đúng ${m.correctRate}%.`),
    focus: focusSource.map((f) => ({
      topic: f.name,
      advice:
        f.status === MASTERY_STATUS.WEAK
          ? `Điểm ${f.score}/100. Xem lại video gợi ý rồi làm bài "Luyện điểm yếu" cho chủ đề này.`
          : `Điểm ${f.score}/100. Luyện thêm vài câu để vượt ngưỡng 80.`,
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
