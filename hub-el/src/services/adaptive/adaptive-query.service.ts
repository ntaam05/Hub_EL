import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { correctRate, MASTERY_STATUS, type MasteryStatus } from "@/lib/adaptive";

export const TOPIC_SORTS = ["recent", "score_asc", "score_desc"] as const;
export type TopicSort = (typeof TOPIC_SORTS)[number];

const HIGHLIGHT_LIMIT = 5;
const MAX_PAGE_SIZE = 50;

const masteryInclude = {
  topic: { select: { id: true, name: true, category: { select: { name: true } } } },
} satisfies Prisma.UserTopicMasteryInclude;

type MasteryWithTopic = Prisma.UserTopicMasteryGetPayload<{ include: typeof masteryInclude }>;

export function isMasteryStatus(value: unknown): value is MasteryStatus {
  return typeof value === "string" && (Object.values(MASTERY_STATUS) as string[]).includes(value);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function toTopicItem(m: MasteryWithTopic) {
  return {
    topicId: m.topicId,
    name: m.topic.name,
    category: m.topic.category?.name ?? null,
    masteryScore: m.masteryScore,
    status: m.status,
    attemptsCount: m.attemptsCount,
    correctCount: m.correctCount,
    correctRate: correctRate(m),
    sessionsCount: m.sessionsCount,
    lastPracticedAt: m.lastPracticedAt,
  };
}

export async function getAdaptiveOverview(userId: string) {
  const rows = await prisma.userTopicMastery.findMany({ where: { userId }, include: masteryInclude });

  const statusCounts = Object.fromEntries(Object.values(MASTERY_STATUS).map((s) => [s, 0])) as Record<MasteryStatus, number>;
  for (const r of rows) if (isMasteryStatus(r.status)) statusCounts[r.status]++;

  const attempts = rows.reduce((s, r) => s + r.attemptsCount, 0);
  const correct = rows.reduce((s, r) => s + r.correctCount, 0);
  const evaluated = rows.filter((r) => r.status !== MASTERY_STATUS.NEW);

  const weakest = rows
    .filter((r) => r.status === MASTERY_STATUS.WEAK)
    .sort((a, b) => a.masteryScore - b.masteryScore)
    .slice(0, HIGHLIGHT_LIMIT)
    .map(toTopicItem);

  const strongest = rows
    .filter((r) => r.status === MASTERY_STATUS.MASTERED || r.status === MASTERY_STATUS.LEARNING)
    .sort((a, b) => b.masteryScore - a.masteryScore)
    .slice(0, HIGHLIGHT_LIMIT)
    .map(toTopicItem);

  const latest = await prisma.masterySnapshot.findFirst({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { sessionId: true, createdAt: true },
  });
  const lastSession = latest
    ? {
        sessionId: latest.sessionId,
        at: latest.createdAt,
        changes: (
          await prisma.masterySnapshot.findMany({
            where: { userId, sessionId: latest.sessionId },
            include: { topic: { select: { name: true } } },
            orderBy: { id: "asc" },
          })
        ).map((s) => ({
          topicId: s.topicId,
          name: s.topic.name,
          scoreBefore: s.scoreBefore,
          scoreAfter: s.scoreAfter,
          delta: round2(s.scoreAfter - s.scoreBefore),
          status: s.status,
        })),
      }
    : null;

  const lastPracticedAt = rows.reduce<Date | null>(
    (max, r) => (r.lastPracticedAt && (!max || r.lastPracticedAt > max) ? r.lastPracticedAt : max),
    null
  );

  return {
    totals: {
      topics: rows.length,
      attempts,
      correct,
      correctRate: attempts === 0 ? 0 : round2((correct / attempts) * 100),
      averageMastery: evaluated.length === 0 ? null : round2(evaluated.reduce((s, r) => s + r.masteryScore, 0) / evaluated.length),
    },
    statusCounts,
    weakest,
    strongest,
    lastSession,
    lastPracticedAt,
  };
}

export interface ListTopicsOptions {
  status?: MasteryStatus;
  sort?: TopicSort;
  page?: number;
  limit?: number;
}

export async function listUserTopics(userId: string, options: ListTopicsOptions = {}) {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(options.limit ?? 20)));
  const where: Prisma.UserTopicMasteryWhereInput = { userId, ...(options.status ? { status: options.status } : {}) };
  const orderBy: Prisma.UserTopicMasteryOrderByWithRelationInput[] =
    options.sort === "score_asc"
      ? [{ masteryScore: "asc" }, { id: "asc" }]
      : options.sort === "score_desc"
        ? [{ masteryScore: "desc" }, { id: "asc" }]
        : [{ lastPracticedAt: "desc" }, { id: "desc" }];

  const [total, rows] = await Promise.all([
    prisma.userTopicMastery.count({ where }),
    prisma.userTopicMastery.findMany({ where, include: masteryInclude, orderBy, skip: (page - 1) * limit, take: limit }),
  ]);

  return {
    items: rows.map(toTopicItem),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getTopicHistory(userId: string, topicId: number) {
  const topic = await prisma.knowledgeTopic.findUnique({
    where: { id: topicId },
    select: { id: true, name: true, category: { select: { name: true } } },
  });
  if (!topic) return null;

  const [mastery, snapshots] = await Promise.all([
    prisma.userTopicMastery.findUnique({ where: { userId_topicId: { userId, topicId } }, include: masteryInclude }),
    prisma.masterySnapshot.findMany({ where: { userId, topicId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
  ]);

  return {
    topic: { topicId: topic.id, name: topic.name, category: topic.category?.name ?? null },
    current: mastery ? toTopicItem(mastery) : null,
    history: snapshots.map((s, i) => ({
      attempt: i + 1,
      sessionId: s.sessionId,
      scoreBefore: s.scoreBefore,
      scoreAfter: s.scoreAfter,
      delta: round2(s.scoreAfter - s.scoreBefore),
      status: s.status,
      at: s.createdAt,
    })),
  };
}
