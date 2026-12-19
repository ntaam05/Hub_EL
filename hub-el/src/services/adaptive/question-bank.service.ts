import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  isAdaptiveEnabled,
  normalizeDifficulty,
  parseGeneratedQuestion,
  resolveTopic,
  toTopicSlug,
  MAX_TOPIC_HINTS,
  type TopicCandidate,
  type TopicPromptOptions,
} from "@/lib/adaptive";

export const QUESTION_SOURCE = {
  VIDEO: "VIDEO",
  WIKI: "WIKI",
  PRACTICE: "PRACTICE",
} as const;

export type QuestionSource = (typeof QUESTION_SOURCE)[keyof typeof QUESTION_SOURCE];

export interface AdaptiveQuizContext {
  enabled: boolean;
  topicHints: string[];
  categoryId: number | null;
  categoryName: string | null;
}

export interface QuestionBankTarget {
  sourceType?: QuestionSource;
  sourceRefId: string;
  difficulty: number;
}

const DISABLED_CONTEXT: AdaptiveQuizContext = { enabled: false, topicHints: [], categoryId: null, categoryName: null };

type TopicRow = TopicCandidate & { id: number };

export function toPromptOptions(ctx: AdaptiveQuizContext): TopicPromptOptions | undefined {
  return ctx.enabled ? { topicHints: ctx.topicHints } : undefined;
}

export async function prepareAdaptiveQuizContext(
  sourceRefId: string,
  sourceType: QuestionSource = QUESTION_SOURCE.VIDEO
): Promise<AdaptiveQuizContext> {
  if (!isAdaptiveEnabled()) return DISABLED_CONTEXT;
  try {
    const category =
      sourceType === QUESTION_SOURCE.VIDEO
        ? (
            await prisma.video.findFirst({
              where: { youtubeUrl: { contains: sourceRefId } },
              select: { category: { select: { id: true, name: true } } },
            })
          )?.category ?? null
        : null;

    const scope: Prisma.KnowledgeTopicWhereInput[] = [{ questions: { some: { sourceType, sourceRefId } } }];
    if (category) scope.push({ categoryId: category.id });

    const topics = await prisma.knowledgeTopic.findMany({
      where: { OR: scope },
      select: { name: true },
      orderBy: { id: "desc" },
      take: MAX_TOPIC_HINTS,
    });

    return {
      enabled: true,
      topicHints: topics.map((t) => t.name),
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? null,
    };
  } catch (error) {
    console.error("[adaptive] prepareAdaptiveQuizContext:", error);
    return { ...DISABLED_CONTEXT, enabled: true };
  }
}

async function findOrCreateTopic(candidate: TopicCandidate, categoryId: number | null): Promise<TopicRow> {
  const existing = await prisma.knowledgeTopic.findUnique({ where: { slug: candidate.slug } });
  if (existing) return existing;
  try {
    return await prisma.knowledgeTopic.create({ data: { slug: candidate.slug, name: candidate.name, categoryId } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return prisma.knowledgeTopic.findUniqueOrThrow({ where: { slug: candidate.slug } });
    }
    throw error;
  }
}

async function findOrCreateVideoTopic(youtubeVideoId: string, categoryId: number | null): Promise<TopicRow> {
  const cleanId = youtubeVideoId.trim();
  const slug = `video-${cleanId.toLowerCase()}`;
  const video = await prisma.video.findFirst({
    where: { youtubeUrl: { contains: cleanId } },
    select: { title: true, categoryId: true },
  });
  const rawName = video?.title?.trim() || `Video ${cleanId}`;
  const name = rawName.length > 150 ? `${rawName.slice(0, 149)}…` : rawName;
  const resolvedCategoryId = video?.categoryId ?? categoryId;

  const existing = await prisma.knowledgeTopic.findUnique({ where: { slug } });
  if (existing) {
    if (existing.name !== name && video?.title?.trim()) {
      return prisma.knowledgeTopic.update({
        where: { id: existing.id },
        data: { name, ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}) },
      });
    }
    return existing;
  }
  try {
    return await prisma.knowledgeTopic.create({
      data: { slug, name, categoryId: resolvedCategoryId },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return prisma.knowledgeTopic.findUniqueOrThrow({ where: { slug } });
    }
    throw error;
  }
}

export async function attachQuestionBank<T>(raw: T, ctx: AdaptiveQuizContext, target: QuestionBankTarget): Promise<T> {
  const isList = Array.isArray(raw);
  const items: unknown[] = isList ? (raw as unknown[]) : raw && typeof raw === "object" ? [raw] : [];
  if (items.length === 0) return raw;

  const parsed = items.map(parseGeneratedQuestion);
  const sourceType = target.sourceType ?? QUESTION_SOURCE.VIDEO;
  const difficulty = normalizeDifficulty(target.difficulty);

  const topicsByIndex: (TopicRow | null)[] = [];
  if (sourceType === QUESTION_SOURCE.VIDEO && target.sourceRefId.trim()) {
    // Mỗi video là 1 mục riêng biệt, không gộp chung các video khác nhau
    const videoTopic = await findOrCreateVideoTopic(target.sourceRefId, ctx.categoryId);
    for (const p of parsed) {
      topicsByIndex.push(p ? videoTopic : null);
    }
  } else {
    const candidateSlugs = parsed
      .map((p) => (p ? toTopicSlug(p.topic) : null))
      .filter((s): s is string => !!s);

    const scope: Prisma.KnowledgeTopicWhereInput[] = [{ slug: { in: candidateSlugs } }];
    if (ctx.categoryId !== null) scope.push({ categoryId: ctx.categoryId });
    const known: TopicRow[] = await prisma.knowledgeTopic.findMany({
      where: { OR: scope },
      select: { id: true, slug: true, name: true },
    });

    for (const p of parsed) {
      if (!p) {
        topicsByIndex.push(null);
        continue;
      }
      const resolved = resolveTopic(p.topic, known, ctx.categoryName);
      let topic = known.find((t) => t.slug === resolved.slug);
      if (!topic) {
        topic = await findOrCreateTopic(resolved, ctx.categoryId);
        known.push(topic);
      }
      topicsByIndex.push(topic);
    }
  }

  const toSave = parsed
    .map((p, i) => ({ p, i, topic: topicsByIndex[i] }))
    .filter((x): x is { p: NonNullable<typeof x.p>; i: number; topic: TopicRow } => !!x.p && !!x.topic);

  const saved = await prisma.$transaction(
    toSave.map(({ p, topic }) =>
      prisma.questionBankItem.create({
        data: {
          sourceType,
          sourceRefId: target.sourceRefId,
          topicId: topic.id,
          difficulty,
          questionText: p.questionText,
          optionsJson: JSON.stringify(p.options),
          correctIndex: p.correctIndex,
          explanation: p.explanation,
        },
        select: { id: true },
      })
    )
  );

  const enriched = items.map((item, i) => {
    const k = toSave.findIndex((x) => x.i === i);
    if (k < 0) return item;
    return { ...(item as Record<string, unknown>), questionId: saved[k].id, topic: toSave[k].topic.name };
  });

  return (isList ? enriched : enriched[0]) as T;
}

export async function attachQuestionBankSafely<T>(raw: T, ctx: AdaptiveQuizContext, target: QuestionBankTarget): Promise<T> {
  if (!ctx.enabled) return raw;
  try {
    return await attachQuestionBank(raw, ctx, target);
  } catch (error) {
    console.error("[adaptive] attachQuestionBank:", error);
    return raw;
  }
}
