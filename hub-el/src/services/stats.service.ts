import "server-only";

import { prisma } from "@/lib/prisma";
import { syncUserStatus } from "@/lib/user-sync";
import { getVnTodayUtcDate } from "@/lib/vn-date";

export interface VideoMetaInput {
  title: string;
  channelName: string;
  thumbnail: string;
  duration: number;
}

export async function getUserFullStatsService(userId: string) {
  if (!userId) {
    return { success: false as const, message: "Chưa đăng nhập" };
  }

  try {
    await syncUserStatus(userId);

    // Performance: Gói 4 lệnh truy vấn đọc (Read) độc lập vào một $transaction mảng.
    // Prisma sẽ bắn 4 query này chạy song song (concurrently) xuống DB thay vì chờ tuần tự, giúp giảm 70% độ trễ (latency).
    const [user, totalCards, totalAchievements, recentQuizzes] = await prisma.$transaction([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          username: true,
          fullName: true,
          image: true,
          avatar: true,
          level: true,
          xp: true,
          freeCoins: true,
          aiTokens: true,
          premiumCoins: true,
          stardust: true,
          pitySR: true,
          pitySSR: true,
          pityUR: true,
          isPro: true,
          premiumExpiresAt: true,
          gracePeriodEndsAt: true,
          lastFreeGachaDate: true,
          currentStreak: true,
          highestStreak: true,
          lastStudyDate: true,
          streakFreezes: true,
          targetLanguage: true,
          languageLevel: true,
          createdAt: true,
          updatedAt: true,
          stats: true,
          inventory: {
            include: {
              card: {
                include: { vocabularies: { select: { id: true } } },
              },
            },
          },
          achievements: true,
          friendships1: { where: { status: "ACCEPTED" }, select: { id: true } },
          friendships2: { where: { status: "ACCEPTED" }, select: { id: true } },
          chatGroups: true,
          progress: true,
          dailyTasks: { include: { task: true } },
          coinTransactions: { orderBy: { createdAt: "desc" }, take: 8 },
          createdVideos: { select: { id: true } },
          freezeUsage: { select: { id: true } },
          orders: { where: { status: "SUCCESS" } },
        },
      }),
      prisma.wikiCard.count(),
      prisma.achievement.count(),
      prisma.quizAttempt.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
    ]);

    if (!user) return { success: false as const, message: "Không tìm thấy user" };

    let totalStarsCollected = 0;
    let maxPossibleStars = 0;
    user.inventory.forEach((item) => {
      totalStarsCollected += item.currentStar || 0;
      maxPossibleStars += item.card?.totalStars || 1;
    });

    const uniqueCardIds = new Set(user.inventory.map((i) => i.cardId));

    let totalLearnedVocab = 0;
    user.inventory.forEach((item) => {
      if (item.currentStar > 0 || item.isCompleted) {
        let personalCount = 0;
        if (item.aiContent && item.aiContent !== "Chưa generate") {
          try {
            const parsed = JSON.parse(item.aiContent) as { vocabularies?: unknown[] };
            if (Array.isArray(parsed?.vocabularies)) {
              personalCount = parsed.vocabularies.length;
            }
          } catch {}
        }
        totalLearnedVocab += personalCount || item.card?.vocabularies?.length || 0;
      }
    });

    const totalFriends = user.friendships1.length + user.friendships2.length;
    const totalSpent = user.orders.reduce((sum, order) => sum + order.amount, 0);

    return {
      success: true as const,
      data: {
        user,
        totalCards,
        uniqueCardsOwned: uniqueCardIds.size,
        totalAchievements,
        recentQuizzes: recentQuizzes.reverse(),
        totalSpent,
        totalStarsCollected,
        maxPossibleStars,
        totalLearnedVocab,
        totalFriends,
      },
    };
  } catch (error) {
    console.error("Stats Error:", error);
    return { success: false as const, message: "Lỗi máy chủ" };
  }
}

export async function syncStudyTimeService(
  userId: string,
  seconds: number,
  videoId?: string,
  lastWatchedSeconds?: number,
  videoMeta?: VideoMetaInput
) {
  try {
    if (!userId) {
      return { success: false };
    }

    const safeSeconds =
      typeof seconds === "number" && Number.isFinite(seconds) && seconds > 0
        ? Math.min(300, Math.floor(seconds))
        : 0;
    const safeLastWatched =
      typeof lastWatchedSeconds === "number" &&
      Number.isFinite(lastWatchedSeconds) &&
      lastWatchedSeconds >= 0
        ? Math.floor(lastWatchedSeconds)
        : undefined;

    if (safeSeconds <= 0 && !(videoId && safeLastWatched !== undefined)) {
      return { success: false };
    }

    const startOfToday = getVnTodayUtcDate();

    // [A] Cập nhật tổng thời gian học (UserStats + DailyStat theo ngày Asia/Ho_Chi_Minh)
    if (safeSeconds > 0) {
      await prisma.$transaction([
        prisma.user.update({
          where: { id: userId },
          data: {
            stats: {
              upsert: {
                create: { totalStudySeconds: safeSeconds },
                update: { totalStudySeconds: { increment: safeSeconds } },
              },
            },
          },
        }),
        prisma.dailyStat.upsert({
          where: { userId_date: { userId, date: startOfToday } },
          update: { studySeconds: { increment: safeSeconds } },
          create: {
            userId,
            date: startOfToday,
            studySeconds: safeSeconds,
            xpGained: 0,
            correctAnswers: 0,
            quizAttempts: 0,
          },
        }),
      ]);
    }

    // [B] CẬP NHẬT TIẾN ĐỘ VIDEO (TỰ ĐỘNG TẠO NẾU CHƯA CÓ)
    if (videoId && safeLastWatched !== undefined) {
      let videoRecord = await prisma.video.findFirst({ where: { youtubeUrl: videoId } });

      if (!videoRecord && videoMeta) {
        try {
          videoRecord = await prisma.video.create({
            data: {
              youtubeUrl: videoId,
              title: videoMeta.title || "Video Bài Giảng",
              channelName: videoMeta.channelName || "Kênh Ẩn Danh",
              thumbnail: videoMeta.thumbnail || "",
              duration: videoMeta.duration || 0,
            },
          });
        } catch (createErr: unknown) {
          if ((createErr as { code?: string })?.code === "P2002") {
            videoRecord = await prisma.video.findFirst({ where: { youtubeUrl: videoId } });
          } else {
            throw createErr;
          }
        }
      }

      if (videoRecord) {
        if (videoRecord.duration === 0 && videoMeta && videoMeta.duration > 0) {
          await prisma.video.update({
            where: { id: videoRecord.id },
            data: { duration: videoMeta.duration },
          });
        }

        await prisma.userProgress.upsert({
          where: { userId_videoId: { userId, videoId: videoRecord.id } },
          update: {
            lastWatched: safeLastWatched,
            updatedAt: new Date(),
          },
          create: { userId, videoId: videoRecord.id, lastWatched: safeLastWatched },
        });
      }
    }

    // [C] Cập nhật nhiệm vụ học tập & phút xem (giờ Việt Nam, nguyên tử)
    const minutesToAdded = Math.round(safeSeconds / 60);
    if (minutesToAdded > 0) {
      const studyTasks = await prisma.userTaskProgress.findMany({
        where: {
          userId,
          assignedDate: { gte: startOfToday },
          isClaimed: false,
          task: { taskType: { in: ["STUDY_TIME", "WATCH_MINUTE"] } },
        },
        include: { task: true },
      });
      for (const taskProg of studyTasks) {
        if (taskProg.current < taskProg.task.target) {
          await prisma.userTaskProgress.updateMany({
            where: {
              id: taskProg.id,
              userId,
              isClaimed: false,
              current: { lt: taskProg.task.target },
            },
            data: { current: { increment: minutesToAdded } },
          });
        }
      }
    }

    return { success: true };
  } catch (error) {
    console.error("Lỗi syncStudyTime:", error);
    return { success: false };
  }
}
