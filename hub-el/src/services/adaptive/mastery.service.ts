import { prisma } from "@/lib/prisma";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import {
  applySession,
  createInitialState,
  normalizeDifficulty,
  recomputeFromEvents,
  classifyMastery,
  type LearningSource,
  type MasteryStatus,
  type TopicMasteryState,
} from "@/lib/adaptive";

export interface LearningAnswer {
  topicId: number;
  questionId?: number | null;
  difficulty?: number | null;
  isCorrect: boolean;
  answeredAt?: Date;
}

export interface RecordLearningInput {
  userId: string;
  sessionId: string;
  source: LearningSource;
  answers: LearningAnswer[];
}

export interface TopicSessionChange {
  topicId: number;
  scoreBefore: number;
  scoreAfter: number;
  statusBefore: MasteryStatus;
  statusAfter: MasteryStatus;
  answered: number;
  correct: number;
}

interface MasteryRow {
  masteryScore: number;
  attemptsCount: number;
  correctCount: number;
  sessionsCount: number;
  consecutiveWrong: number;
  lastSessionId: string | null;
  lastPracticedAt: Date | null;
}

export function rowToState(row: MasteryRow | null | undefined): TopicMasteryState {
  if (!row) return createInitialState();
  return {
    masteryScore: row.masteryScore,
    attemptsCount: row.attemptsCount,
    correctCount: row.correctCount,
    sessionsCount: row.sessionsCount,
    consecutiveWrong: row.consecutiveWrong,
    lastSessionId: row.lastSessionId,
    lastPracticedAt: row.lastPracticedAt,
  };
}

function stateToData(state: TopicMasteryState, status: MasteryStatus) {
  return {
    masteryScore: state.masteryScore,
    status,
    attemptsCount: state.attemptsCount,
    correctCount: state.correctCount,
    sessionsCount: state.sessionsCount,
    consecutiveWrong: state.consecutiveWrong,
    lastSessionId: state.lastSessionId,
    lastPracticedAt: state.lastPracticedAt,
  };
}

export async function recordLearningEvents(input: RecordLearningInput): Promise<TopicSessionChange[]> {
  const now = new Date();
  const answers = input.answers
    .filter((a) => Number.isInteger(a.topicId) && typeof a.isCorrect === "boolean")
    .map((a) => ({
      topicId: a.topicId,
      questionId: a.questionId ?? null,
      difficulty: normalizeDifficulty(a.difficulty),
      isCorrect: a.isCorrect,
      answeredAt: a.answeredAt && !Number.isNaN(a.answeredAt.getTime()) ? a.answeredAt : now,
    }));
  if (answers.length === 0) return [];

  const byTopic = new Map<number, typeof answers>();
  for (const a of answers) byTopic.set(a.topicId, [...(byTopic.get(a.topicId) ?? []), a]);
  const topicIds = [...byTopic.keys()];

  return prisma.$transaction(async (tx) => {
    await tx.learningEvent.createMany({
      data: answers.map((a) => ({
        userId: input.userId,
        topicId: a.topicId,
        questionId: a.questionId,
        sessionId: input.sessionId,
        source: input.source,
        difficulty: a.difficulty,
        isCorrect: a.isCorrect,
        answeredAt: a.answeredAt,
      })),
    });

    const existing = await tx.userTopicMastery.findMany({ where: { userId: input.userId, topicId: { in: topicIds } } });
    const changes: TopicSessionChange[] = [];

    for (const topicId of topicIds) {
      const list = byTopic.get(topicId)!;
      const result = applySession(
        rowToState(existing.find((m) => m.topicId === topicId)),
        list.map((a) => ({ ...a, sessionId: input.sessionId }))
      );
      const data = stateToData(result.state, result.statusAfter);

      await tx.userTopicMastery.upsert({
        where: { userId_topicId: { userId: input.userId, topicId } },
        create: { userId: input.userId, topicId, ...data },
        update: data,
      });
      await tx.masterySnapshot.create({
        data: {
          userId: input.userId,
          topicId,
          sessionId: input.sessionId,
          scoreBefore: result.scoreBefore,
          scoreAfter: result.scoreAfter,
          status: result.statusAfter,
        },
      });

      changes.push({
        topicId,
        scoreBefore: result.scoreBefore,
        scoreAfter: result.scoreAfter,
        statusBefore: result.statusBefore,
        statusAfter: result.statusAfter,
        answered: list.length,
        correct: list.filter((a) => a.isCorrect).length,
      });
    }

    // Tự động xóa cache AI Insight để nhận xét mới nhất phản ánh bài vừa làm
    await tx.adaptiveInsightCache.deleteMany({ where: { userId: input.userId } });

    return changes;
  }).then(async (changes) => {
    const newlyMastered = changes.filter(
      (c) => c.statusBefore !== "MASTERED" && c.statusAfter === "MASTERED"
    );
    if (newlyMastered.length > 0) {
      const topics = await prisma.knowledgeTopic.findMany({
        where: { id: { in: newlyMastered.map((c) => c.topicId) } },
        select: { id: true, name: true },
      });
      const nameById = new Map(topics.map((t) => [t.id, t.name]));
      for (const c of newlyMastered) {
        const name = nameById.get(c.topicId) || "Chủ đề";
        await createNotificationSafely({
          userId: input.userId,
          category: NOTIFICATION_CATEGORY.LEARNING,
          type: "TOPIC_MASTERED",
          title: `Nắm vững chủ đề (${Math.round(c.scoreAfter)}%)!`,
          message: `Chúc mừng bạn đã đạt mức Nắm vững cho "${name}" với tỉ lệ ${Math.round(c.scoreAfter)}%.`,
          actionUrl: "/insights",
          metadata: { topicId: c.topicId, score: c.scoreAfter },
        });
      }
    }
    return changes;
  });
}

export async function recordLearningEventsSafely(input: RecordLearningInput): Promise<TopicSessionChange[]> {
  try {
    return await recordLearningEvents(input);
  } catch (error) {
    console.error("[adaptive] recordLearningEvents:", error);
    return [];
  }
}

export async function recomputeUserMastery(userId: string): Promise<number> {
  const events = await prisma.learningEvent.findMany({
    where: { userId },
    select: { id: true, topicId: true, sessionId: true, difficulty: true, isCorrect: true, answeredAt: true },
  });
  const states = recomputeFromEvents(events);

  await prisma.$transaction(async (tx) => {
    for (const [topicId, state] of states) {
      const data = stateToData(state, classifyMastery(state));
      await tx.userTopicMastery.upsert({
        where: { userId_topicId: { userId, topicId } },
        create: { userId, topicId, ...data },
        update: data,
      });
    }
  });
  return states.size;
}
