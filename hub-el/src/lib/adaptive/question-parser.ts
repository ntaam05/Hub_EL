import { normalizeTopicName } from "./topic-normalizer";

export const OPTION_LETTERS = ["A", "B", "C", "D"] as const;
export const MAX_TOPIC_HINTS = 40;

export interface ParsedQuestion {
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string | null;
  topic: unknown;
}

const asText = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const stripLetterPrefix = (s: string) => s.replace(/^[A-Da-d][.):]\s*/, "").trim();

function extractOptions(q: Record<string, unknown>): string[] {
  if (Array.isArray(q.options)) return q.options.slice(0, 4).map((o) => stripLetterPrefix(asText(o)));
  return OPTION_LETTERS.map((l) => stripLetterPrefix(asText(q[`option${l}`] ?? q[l])));
}

export function parseCorrectIndex(raw: unknown, options: string[]): number | null {
  const text = asText(raw);
  if (!text) return null;

  const letter = text.toUpperCase().match(/^([A-D])(?:$|[.):\s])/);
  if (letter) {
    const idx = OPTION_LETTERS.indexOf(letter[1] as (typeof OPTION_LETTERS)[number]);
    return idx < options.length ? idx : null;
  }

  const target = stripLetterPrefix(text).toLowerCase();
  const idx = options.findIndex((o) => o.toLowerCase() === target);
  return idx >= 0 ? idx : null;
}

export function parseGeneratedQuestion(raw: unknown): ParsedQuestion | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const q = raw as Record<string, unknown>;

  const questionText = asText(q.questionText ?? q.question);
  if (!questionText) return null;

  const options = extractOptions(q);
  if (options.length < 2 || options.filter(Boolean).length < 2) return null;

  const correctIndex = parseCorrectIndex(q.correctAnswer ?? q.answer, options);
  if (correctIndex === null || !options[correctIndex]) return null;

  const explanation = asText(q.explanation ?? q.explain) || null;
  return { questionText, options, correctIndex, explanation, topic: q.topic };
}

export function sanitizeTopicHints(hints: unknown): string[] {
  if (!Array.isArray(hints)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const h of hints) {
    const name = normalizeTopicName(h)?.replace(/["`]/g, "'");
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    result.push(name);
    if (result.length >= MAX_TOPIC_HINTS) break;
  }
  return result;
}

export interface TopicPromptOptions {
  topicHints?: string[];
}

export function buildTopicPromptRules(options: TopicPromptOptions): string {
  const hints = sanitizeTopicHints(options.topicHints ?? []);
  const lines = [
    `- Mỗi câu hỏi BẮT BUỘC có thêm trường "topic": tên ngắn gọn (2-6 từ) của chủ đề kiến thức cụ thể mà câu hỏi kiểm tra (ví dụ: "Con trỏ C++", "Thì hiện tại hoàn thành", "Định luật Ohm").`,
  ];
  if (hints.length > 0) {
    lines.push(`- Ưu tiên dùng ĐÚNG NGUYÊN VĂN một tên trong danh sách chủ đề đã có: ${hints.map((h) => `"${h}"`).join(", ")}.`);
    lines.push(`- Chỉ đặt tên chủ đề mới khi không có chủ đề nào trong danh sách phù hợp.`);
  }
  return "\n" + lines.join("\n");
}

export const TOPIC_JSON_FIELD = `,\n    "topic": "Tên chủ đề kiến thức của câu hỏi"`;
