import { prisma } from "@/lib/prisma";
import { advancedSearchAndRank } from "@/lib/video/youtube";
import { MASTERY_STATUS } from "@/lib/adaptive";
import { QUESTION_SOURCE } from "./question-bank.service";
import { getInsight } from "./insight.service";

const TOPICS_LIMIT = 4;
const VIDEOS_PER_TOPIC = 3;
const REF_SCAN_LIMIT = 30;
const EXTERNAL_LIMIT = 4;
const SPACED_REVIEW_DAYS = 7;

export type RecommendationKind = "REVIEW_VIDEO" | "NEW_VIDEO" | "EXTERNAL_VIDEO";

export interface RecommendedVideo {
  kind: RecommendationKind;
  youtubeId: string;
  title: string;
  channelName: string | null;
  thumbnailUrl: string;
  reason: string;
  topicQuestionCount: number;
  wrongCount: number;
  playlistId?: string | null;
  playlistTitle?: string | null;
}

export interface TopicRecommendation {
  topicId: number;
  name: string;
  category: string | null;
  masteryScore: number;
  status: string;
  reason: string;
  needsSpacedReview?: boolean;
  daysSinceLastPractice?: number | null;
  videos: RecommendedVideo[];
}

export function youtubeThumbnail(youtubeId: string, stored?: string | null): string {
  return stored && stored.trim() ? stored : `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`;
}

function calcDaysSince(date?: Date | null): number | null {
  if (!date) return null;
  const diffMs = Date.now() - date.getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 0;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

function topicReason(
  status: string,
  score: number,
  wrongStreak: number,
  correctRate: number,
  daysSince: number | null,
  needsSpacedReview: boolean
): string {
  const rounded = Math.round(score);
  if (needsSpacedReview && status === MASTERY_STATUS.MASTERED && daysSince !== null) {
    return `Đã ${daysSince} ngày bạn chưa ôn lại chủ đề này. Nên luyện lại nhanh để giữ vững kiến thức (${rounded}%).`;
  }
  if (status === MASTERY_STATUS.NEW) {
    if (wrongStreak > 0 || correctRate < 100) {
      return `Bạn vừa trả lời sai ở chủ đề mới học này (${rounded}% đúng). Hãy xem lại video hoặc luyện thêm để củng cố ngay.`;
    }
    return `Chủ đề mới học (${rounded}% đúng, số câu hỏi còn ít). Luyện thêm vài câu để nâng độ tin cậy.`;
  }
  if (status === MASTERY_STATUS.WEAK) {
    if (wrongStreak >= 3) return `Bạn vừa trả lời sai ${wrongStreak} câu liên tiếp về chủ đề này (${rounded}%).`;
    return `Tỉ lệ thành thạo ${rounded}%, dưới ngưỡng 60%.`;
  }
  if (needsSpacedReview && daysSince !== null) {
    return `Tỉ lệ thành thạo ${rounded}% và đã ${daysSince} ngày chưa ôn lại — nên củng cố ngay.`;
  }
  return `Tỉ lệ thành thạo ${rounded}%, cần thêm luyện tập để đạt mức nắm vững (80%).`;
}

async function bannedYoutubeIds(ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await prisma.moderatedVideo.findMany({ where: { videoId: { in: ids }, status: "BANNED" }, select: { videoId: true } });
  return new Set(rows.map((r) => r.videoId));
}

export async function pickTargetTopics(userId: string, limit = TOPICS_LIMIT) {
  const staleCutoff = new Date(Date.now() - SPACED_REVIEW_DAYS * 24 * 60 * 60 * 1000);
  const [weak, weakNew, staleMastered] = await Promise.all([
    prisma.userTopicMastery.findMany({
      where: { userId, status: { in: [MASTERY_STATUS.WEAK, MASTERY_STATUS.LEARNING] } },
      orderBy: [{ masteryScore: "asc" }, { id: "asc" }],
      take: limit * 2,
      include: { topic: { select: { id: true, name: true, category: { select: { name: true } } } } },
    }),
    prisma.userTopicMastery.findMany({
      where: {
        userId,
        status: MASTERY_STATUS.NEW,
        attemptsCount: { gt: 0 },
        OR: [{ consecutiveWrong: { gt: 0 } }, { masteryScore: { lt: 50 } }],
      },
      orderBy: [{ lastPracticedAt: "desc" }, { masteryScore: "asc" }],
      take: 2,
      include: { topic: { select: { id: true, name: true, category: { select: { name: true } } } } },
    }),
    prisma.userTopicMastery.findMany({
      where: {
        userId,
        status: MASTERY_STATUS.MASTERED,
        OR: [{ lastPracticedAt: { lt: staleCutoff } }, { lastPracticedAt: null, updatedAt: { lt: staleCutoff } }],
      },
      orderBy: [{ lastPracticedAt: "asc" }, { updatedAt: "asc" }],
      take: 2,
      include: { topic: { select: { id: true, name: true, category: { select: { name: true } } } } },
    }),
  ]);
  const ordered = [
    ...weakNew,
    ...weak.filter((m) => m.status === MASTERY_STATUS.WEAK),
    ...weak.filter((m) => m.status === MASTERY_STATUS.LEARNING),
    ...staleMastered,
  ];
  return ordered.slice(0, limit);
}

export async function getRecommendations(userId: string): Promise<TopicRecommendation[]> {
  // Ưu tiên chọn mục tiêu gợi ý dựa theo phần hướng dẫn ôn tập của Trợ lý AI
  const [insightRes, fallbackTargets] = await Promise.all([
    getInsight(userId).catch(() => null),
    pickTargetTopics(userId, TOPICS_LIMIT * 2),
  ]);

  const adviceByTopicId = new Map<number, string>();
  let targets = fallbackTargets.slice(0, TOPICS_LIMIT);

  if (insightRes && insightRes.status === "READY" && insightRes.insight.focus.length > 0) {
    const focusItems = insightRes.insight.focus;
    const allUserMasteries = await prisma.userTopicMastery.findMany({
      where: { userId, attemptsCount: { gt: 0 } },
      include: { topic: { select: { id: true, name: true, category: { select: { name: true } } } } },
    });
    const byNormName = new Map(allUserMasteries.map((m) => [m.topic.name.trim().toLowerCase(), m]));
    const prioritized: typeof allUserMasteries = [];
    const seenIds = new Set<number>();

    for (const f of focusItems) {
      const key = f.topic.trim().toLowerCase();
      const matched =
        byNormName.get(key) ??
        allUserMasteries.find((m) => {
          const n = m.topic.name.trim().toLowerCase();
          return n.includes(key) || key.includes(n);
        });
      if (matched && !seenIds.has(matched.topicId)) {
        seenIds.add(matched.topicId);
        prioritized.push(matched);
        if (f.advice.trim()) adviceByTopicId.set(matched.topicId, f.advice.trim());
      }
    }

    for (const fb of fallbackTargets) {
      if (prioritized.length >= TOPICS_LIMIT) break;
      if (!seenIds.has(fb.topicId)) {
        seenIds.add(fb.topicId);
        prioritized.push(fb);
      }
    }
    if (prioritized.length > 0) {
      targets = prioritized.slice(0, TOPICS_LIMIT);
    }
  }

  if (targets.length === 0) return [];

  const topicIds = targets.map((t) => t.topicId);
  const bankRows = await prisma.questionBankItem.findMany({
    where: { topicId: { in: topicIds }, sourceType: QUESTION_SOURCE.VIDEO },
    select: { id: true, topicId: true, sourceRefId: true },
    orderBy: { id: "desc" },
    take: 2000,
  });
  const allRefs = [...new Set(bankRows.map((r) => r.sourceRefId))].slice(0, REF_SCAN_LIMIT * TOPICS_LIMIT);
  const [banned, videos, wrongEvents, completed, userPlaylists] = await Promise.all([
    bannedYoutubeIds(allRefs),
    allRefs.length
      ? prisma.video.findMany({
          where: { OR: allRefs.map((ref) => ({ youtubeUrl: { contains: ref } })) },
          select: { id: true, youtubeUrl: true, title: true, channelName: true, thumbnail: true },
        })
      : Promise.resolve([]),
    prisma.learningEvent.findMany({
      where: { userId, topicId: { in: topicIds }, isCorrect: false, questionId: { not: null } },
      select: { topicId: true, question: { select: { sourceRefId: true, sourceType: true } } },
    }),
    prisma.userProgress.findMany({ where: { userId, isCompleted: true }, select: { video: { select: { youtubeUrl: true } } } }),
    prisma.favoritePlaylist.findMany({
      where: { userId },
      select: { playlistId: true, title: true, videoIds: true },
    }),
  ]);

  const playlistByVideoId = new Map<string, { playlistId: string; title: string }>();
  for (const pl of userPlaylists) {
    if (!pl.videoIds) continue;
    for (const rawId of pl.videoIds.split(",")) {
      const vid = rawId.trim();
      if (vid && !playlistByVideoId.has(vid)) {
        playlistByVideoId.set(vid, {
          playlistId: pl.playlistId,
          title: pl.title || "Khóa học của tôi",
        });
      }
    }
  }

  const videoByRef = new Map<string, (typeof videos)[number]>();
  for (const ref of allRefs) {
    const v = videos.find((row) => row.youtubeUrl === ref) ?? videos.find((row) => row.youtubeUrl.includes(ref));
    if (v) videoByRef.set(ref, v);
  }
  const completedUrls = completed.map((c) => c.video.youtubeUrl);
  const isCompleted = (ref: string) => completedUrls.some((url) => url === ref || url.includes(ref));

  const used = new Set<string>();
  const result: TopicRecommendation[] = [];

  for (const target of targets) {
    const questionCount = new Map<string, number>();
    for (const row of bankRows) {
      if (row.topicId !== target.topicId) continue;
      questionCount.set(row.sourceRefId, (questionCount.get(row.sourceRefId) ?? 0) + 1);
    }
    const wrongCount = new Map<string, number>();
    for (const e of wrongEvents) {
      if (e.topicId !== target.topicId || e.question?.sourceType !== QUESTION_SOURCE.VIDEO) continue;
      const ref = e.question.sourceRefId;
      wrongCount.set(ref, (wrongCount.get(ref) ?? 0) + 1);
    }

    const candidates: RecommendedVideo[] = [];
    for (const [ref, count] of questionCount) {
      if (banned.has(ref) || used.has(ref)) continue;
      const video = videoByRef.get(ref);
      if (!video) continue;
      const wrong = wrongCount.get(ref) ?? 0;
      const review = wrong > 0;
      const plMatch = playlistByVideoId.get(ref);
      candidates.push({
        kind: review ? "REVIEW_VIDEO" : "NEW_VIDEO",
        youtubeId: ref,
        title: video.title,
        channelName: video.channelName || null,
        thumbnailUrl: youtubeThumbnail(ref, video.thumbnail),
        reason: review
          ? `Bạn đã trả lời sai ${wrong} câu về "${target.topic.name}" trong video này. Nên xem lại.`
          : isCompleted(ref)
            ? `Video có ${count} câu hỏi về "${target.topic.name}". Xem lại để củng cố.`
            : `Video có ${count} câu hỏi về "${target.topic.name}" mà bạn chưa học.`,
        topicQuestionCount: count,
        wrongCount: wrong,
        playlistId: plMatch?.playlistId ?? null,
        playlistTitle: plMatch?.title ?? null,
      });
    }
    candidates.sort(
      (a, b) =>
        b.wrongCount - a.wrongCount ||
        Number(isCompleted(a.youtubeId)) - Number(isCompleted(b.youtubeId)) ||
        b.topicQuestionCount - a.topicQuestionCount ||
        a.youtubeId.localeCompare(b.youtubeId)
    );
    const picked = candidates.slice(0, VIDEOS_PER_TOPIC);
    picked.forEach((v) => used.add(v.youtubeId));

    const daysSince = calcDaysSince(target.lastPracticedAt ?? target.updatedAt);
    const needsSpacedReview = daysSince !== null && daysSince >= SPACED_REVIEW_DAYS;

    result.push({
      topicId: target.topicId,
      name: target.topic.name,
      category: target.topic.category?.name ?? null,
      masteryScore: target.masteryScore,
      status: target.status,
      needsSpacedReview,
      daysSinceLastPractice: daysSince,
      reason:
        adviceByTopicId.get(target.topicId) ??
        topicReason(
          target.status,
          target.masteryScore,
          target.consecutiveWrong,
          target.attemptsCount ? (target.correctCount / target.attemptsCount) * 100 : 0,
          daysSince,
          needsSpacedReview
        ),
      videos: picked,
    });
  }
  return result;
}

export async function getExternalVideos(userId: string, topicId: number, exclude: string[] = []): Promise<RecommendedVideo[] | null> {
  const mastery = await prisma.userTopicMastery.findUnique({
    where: { userId_topicId: { userId, topicId } },
    include: { topic: { select: { name: true, category: { select: { name: true } } } } },
  });
  if (!mastery) return null;
  const keyword = [mastery.topic.name, mastery.topic.category?.name].filter(Boolean).join(" ").slice(0, 120);
  const search = (await advancedSearchAndRank({ keyword })) as { items?: { videoId: string; type?: string; title: string; channelTitle?: string; thumbnailUrl?: string }[] };
  const items = (search.items ?? []).filter((i) => i.type === "video" && typeof i.videoId === "string");
  const banned = await bannedYoutubeIds(items.map((i) => i.videoId));
  const skip = new Set(exclude);
  return items
    .filter((i) => !banned.has(i.videoId) && !skip.has(i.videoId))
    .slice(0, EXTERNAL_LIMIT)
    .map((i) => ({
      kind: "EXTERNAL_VIDEO" as const,
      youtubeId: i.videoId,
      title: i.title,
      channelName: i.channelTitle ?? null,
      thumbnailUrl: youtubeThumbnail(i.videoId, i.thumbnailUrl),
      reason: `Kết quả tìm trên YouTube cho chủ đề "${mastery.topic.name}".`,
      topicQuestionCount: 0,
      wrongCount: 0,
    }));
}
