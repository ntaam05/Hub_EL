import { FALLBACK_TOPIC_PREFIX, TOPIC_MAX_LENGTH } from "./constants";

const SPECIAL_TOKENS: Array<[RegExp, string]> = [
  [/c\+\+/g, " cpp "],
  [/c#/g, " csharp "],
  [/f#/g, " fsharp "],
  [/\.net\b/g, " dotnet "],
];

const STOPWORDS = new Set([
  "trong", "cua", "ve", "va", "cac", "nhung", "voi", "cho", "the", "a", "an", "of", "in", "and",
]);

export function removeVietnameseDiacritics(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function normalizeTopicName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned || !/[\p{L}\p{N}]/u.test(cleaned)) return null;
  const cut = cleaned.slice(0, TOPIC_MAX_LENGTH).trim();
  return cut.charAt(0).toLocaleUpperCase("vi-VN") + cut.slice(1);
}

export function toTopicSlug(raw: unknown): string | null {
  const name = normalizeTopicName(raw);
  if (!name) return null;

  let s = name.toLowerCase();
  for (const [pattern, replacement] of SPECIAL_TOKENS) s = s.replace(pattern, replacement);

  s = removeVietnameseDiacritics(s)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (!s) return null;
  return s.slice(0, TOPIC_MAX_LENGTH).replace(/-$/, "");
}

export function toLooseKey(raw: unknown): string | null {
  const slug = toTopicSlug(raw);
  if (!slug) return null;
  const tokens = slug.split("-").filter((t) => t && !STOPWORDS.has(t));
  if (tokens.length === 0) return slug;
  return Array.from(new Set(tokens)).sort().join("-");
}

export interface TopicCandidate {
  slug: string;
  name: string;
}

export function matchExistingTopic<T extends TopicCandidate>(raw: unknown, existing: T[]): T | null {
  const slug = toTopicSlug(raw);
  if (!slug) return null;

  const exact = existing.find((t) => t.slug === slug);
  if (exact) return exact;

  const loose = toLooseKey(raw);
  if (!loose) return null;
  return existing.find((t) => toLooseKey(t.name) === loose || toLooseKey(t.slug) === loose) ?? null;
}

export function fallbackTopicName(categoryName?: string | null): string {
  const category = normalizeTopicName(categoryName);
  return category ? `${FALLBACK_TOPIC_PREFIX} - ${category}` : `${FALLBACK_TOPIC_PREFIX} - Chung`;
}

export function resolveTopic(
  raw: unknown,
  existing: TopicCandidate[],
  categoryName?: string | null
): TopicCandidate & { isNew: boolean } {
  const matched = matchExistingTopic(raw, existing);
  if (matched) return { slug: matched.slug, name: matched.name, isNew: false };

  const name = normalizeTopicName(raw) ?? fallbackTopicName(categoryName);
  const slug = toTopicSlug(name)!;
  const sameAsFallback = existing.find((t) => t.slug === slug);
  if (sameAsFallback) return { slug, name: sameAsFallback.name, isNew: false };
  return { slug, name, isNew: true };
}
