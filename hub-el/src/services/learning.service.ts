import "server-only";

import { prisma } from "@/lib/prisma";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import { resolveDisplayAvatar } from "@/lib/avatar";
import { applyFixedRewardsInTx } from "@/lib/leveling";
import type { AuthoritativeUserStatsPatch } from "@/lib/user-sync-events";

interface DashboardActivityItem {
  id: string;
  type: "COURSE" | "VIDEO" | "QUIZ" | "RETAKE_QUIZ" | "ACHIEVEMENT" | "WIKI";
  action: string;
  title: string;
  context: string | null;
  timestamp: Date;
}

export type ClaimDailyTaskResult =
  | {
      success: true;
      xpDelta: number;
      coinsDelta: number;
      userStats?: AuthoritativeUserStatsPatch | null;
    }
  | { success: false; error: string };

function getErrorMessage(error: unknown, fallback = "Lỗi máy chủ"): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Lấy dữ liệu tổng hợp cho trang Dashboard
 * Bao gồm: Nhiệm vụ, Thành tựu, Video đang học, Hoạt động gần đây.
 */
export async function getDashboardDataService(userId: string) {
  try {
    if (!userId) throw new Error("Chưa đăng nhập");

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { stats: true, achievements: { include: { achievement: true } } },
    });

    // ==========================================
    // 1. LOGIC XỬ LÝ NHIỆM VỤ HÀNG NGÀY & ĐẶC QUYỀN PRO (Chuẩn giờ Asia/Ho_Chi_Minh)
    // ==========================================
    const vnTime = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
    const startOfToday = new Date(Date.UTC(vnTime.getFullYear(), vnTime.getMonth(), vnTime.getDate()));

    let todayUserTasks = await prisma.userTaskProgress.findMany({
      where: { userId: userId, assignedDate: { gte: startOfToday } },
      include: { task: true },
    });

    let allTasks = await prisma.dailyTask.findMany();

    // Khởi tạo 6 loại nhiệm vụ mẫu nếu hệ thống chưa có
    if (allTasks.length < 6) {
      const taskSeedData = [
        { taskDesc: "Xem 2 video bất kỳ", target: 2, rewardXp: 20, rewardCoins: 10, taskType: "WATCH_VIDEO" },
        { taskDesc: "Học tập 15 phút", target: 15, rewardXp: 20, rewardCoins: 0, taskType: "STUDY_TIME" },
        { taskDesc: "Hoàn thành 1 bài quiz", target: 1, rewardXp: 30, rewardCoins: 15, taskType: "DO_QUIZ" },
        { taskDesc: "Đăng nhập hàng ngày (PRO)", target: 1, rewardXp: 10, rewardCoins: 5, taskType: "LOGIN" },
        { taskDesc: "Lưu 1 khóa học (PRO)", target: 1, rewardXp: 20, rewardCoins: 10, taskType: "SAVE_COURSE" },
        { taskDesc: "Quay Gacha 1 lần (PRO)", target: 1, rewardXp: 15, rewardCoins: 10, taskType: "ROLL_GACHA" },
      ];

      for (const t of taskSeedData) {
        const exist = allTasks.find((dbT) => dbT.taskType === t.taskType);
        if (!exist) await prisma.dailyTask.create({ data: t });
      }
      allTasks = await prisma.dailyTask.findMany();
    }

    // Cấp phát nhiệm vụ mới nếu hôm nay chưa có hoặc user vừa nâng cấp lên PRO
    const expectedTaskCount = user?.isPro ? 6 : 3;

    if (todayUserTasks.length < expectedTaskCount) {
      const existingTaskIds = todayUserTasks.map((t) => t.taskId);

      // Tìm các nhiệm vụ chưa có trong ngày hôm nay
      let tasksToAssign = allTasks.filter((t) => !existingTaskIds.includes(t.id));

      // Nếu không phải PRO, lọc bỏ 3 nhiệm vụ VIP
      if (!user?.isPro) {
        tasksToAssign = tasksToAssign.filter((t) =>
          ["WATCH_VIDEO", "STUDY_TIME", "DO_QUIZ"].includes(t.taskType)
        );
      }

      if (tasksToAssign.length > 0) {
        const newTaskProgressData = tasksToAssign.map((task) => ({
          userId: userId,
          taskId: task.id,
          current: task.taskType === "LOGIN" ? 1 : 0, // Tự động hoàn thành task Đăng nhập
          assignedDate: startOfToday,
          isClaimed: false,
        }));

        try {
          await prisma.userTaskProgress.createMany({ data: newTaskProgressData });
        } catch (e: unknown) {
          if ((e as { code?: string })?.code !== "P2002") throw e;
        }
      }

      // Truy vấn lại lần cuối để lấy đủ danh sách gửi ra giao diện
      todayUserTasks = await prisma.userTaskProgress.findMany({
        where: { userId: userId, assignedDate: { gte: startOfToday } },
        include: { task: true },
      });

      // Thông báo hồi đầy năng lượng ngày mới (1 lần/ngày khi cấp phát nhiệm vụ ngày mới)
      const maxEnergyToday = user?.isPro ? 125 : 50;
      createNotificationSafely({
        userId,
        category: NOTIFICATION_CATEGORY.REWARD,
        type: "ENERGY_FULL",
        title: `Năng lượng đã hồi đầy (${maxEnergyToday}/${maxEnergyToday})!`,
        message: `Năng lượng học tập hôm nay của bạn đã sẵn sàng. Bắt đầu xem video và tạo AI Quiz ngay nhé!`,
        actionUrl: "/dashboard",
        metadata: { maxEnergy: maxEnergyToday },
      }).catch(() => {});
    }

    // ==========================================
    // 2. LẤY VIDEO ĐANG XEM DỞ GẦN NHẤT (CONTINUE LEARNING)
    // ==========================================
    const lastWatchedVideo = await prisma.userProgress.findFirst({
      where: { userId: userId },
      orderBy: { updatedAt: "desc" },
      include: { video: true },
    });

    let continueLearning = null;
    if (lastWatchedVideo && lastWatchedVideo.video) {
      const vid = lastWatchedVideo.video;
      const progressRaw = vid.duration > 0 ? (lastWatchedVideo.lastWatched / vid.duration) * 100 : 0;

      continueLearning = {
        videoId: vid.youtubeUrl,
        title: vid.title,
        course: vid.channelName || "Khóa học Video",
        thumbnailUrl: vid.thumbnail || "",
        progress: Math.min(Math.round(progressRaw), 100),
        timeLeft:
          vid.duration > 0
            ? `Còn ${Math.max(Math.round((vid.duration - lastWatchedVideo.lastWatched) / 60), 0)} phút`
            : "Đang học",
        lastWatched: lastWatchedVideo.lastWatched,
      };
    }

    // ==========================================
    // 3. LẤY HOẠT ĐỘNG GẦN ĐÂY (RECENT ACTIVITIES)
    // ==========================================
    const activities: DashboardActivityItem[] = [];
    try {
      const [recentVideos, recentQuizzes, recentAchievementsDb, recentPlaylists, recentWikiAttempts] =
        await Promise.all([
          prisma.userProgress.findMany({
            where: { userId },
            include: { video: true },
            orderBy: { updatedAt: "desc" },
            take: 5,
          }),
          prisma.quizAttempt.findMany({
            where: { userId },
            include: { video: true },
            orderBy: { updatedAt: "desc" },
            take: 5,
          }),
          prisma.userAchievement.findMany({
            where: { userId },
            include: { achievement: true },
            orderBy: { unlockedAt: "desc" },
            take: 5,
          }),
          prisma.favoritePlaylist.findMany({
            where: { userId, summaryScore: { gt: 0 } },
            orderBy: { updatedAt: "desc" },
            take: 3,
          }),
          prisma.wikiQuizAttempt.findMany({
            where: { userId },
            include: { card: true },
            orderBy: { createdAt: "desc" },
            take: 5,
          }),
        ]);

      // Gom nhóm Khóa học
      recentPlaylists.forEach((p) => {
        activities.push({
          id: `course_${p.id}`,
          type: "COURSE",
          action: "Hoàn thành Khóa học",
          title: p.title || "Khóa học Video",
          context: `Điểm cuối khóa: ${p.summaryScore}/100`,
          timestamp: p.updatedAt || p.createdAt,
        });
      });

      // Gom nhóm Video
      recentVideos.forEach((p) => {
        if (p.video) {
          activities.push({
            id: `vid_${p.id}`,
            type: "VIDEO",
            action: "Đã xem video",
            title: p.video.title,
            context: p.video.channelName,
            timestamp: p.updatedAt,
          });
        }
      });

      // Gom nhóm Bài tập Video
      recentQuizzes.forEach((q) => {
        if (q.video) {
          const timeDiff = q.updatedAt
            ? Math.abs(new Date(q.createdAt).getTime() - new Date(q.updatedAt).getTime())
            : 0;
          const isRetake = timeDiff > 60000;
          activities.push({
            id: `quiz_${q.id}`,
            type: isRetake ? "RETAKE_QUIZ" : "QUIZ",
            action: isRetake ? "Làm lại bài tập" : "Hoàn thành Bài tập",
            title: `Kết quả: ${q.correctCount}/${q.totalQuizzes}`,
            context: q.video.title,
            timestamp: q.updatedAt || q.createdAt,
          });
        }
      });

      // Gom nhóm Thành tựu
      recentAchievementsDb.forEach((a) => {
        if (a.achievement) {
          activities.push({
            id: `ach_${a.id}`,
            type: "ACHIEVEMENT",
            action: "Mở khóa Thành tựu",
            title: a.achievement.name,
            context: `Thưởng: +${a.achievement.rewardXp} XP`,
            timestamp: a.unlockedAt,
          });
        }
      });

      // Gom nhóm Thẻ bài Wiki
      recentWikiAttempts.forEach((w) => {
        if (w.card) {
          let vocabCount = 0;
          if (w.lessonSnapshot) {
            try {
              const snapshot = JSON.parse(w.lessonSnapshot) as { vocabularies?: unknown[] };
              if (snapshot.vocabularies) vocabCount = snapshot.vocabularies.length;
            } catch {}
          }

          activities.push({
            id: `wiki_${w.id}`,
            type: "WIKI",
            action: "Học bài thẻ Wiki",
            title: w.card.title,
            context: `Đúng ${w.correctCount}/${w.totalQuizzes} câu • Học ${vocabCount} từ mới`,
            timestamp: w.createdAt,
          });
        }
      });

      // BỘ LỌC CHỐNG LỆCH MÚI GIỜ (Time-travel fix)
      const nowMs = Date.now();
      activities.forEach((a) => {
        const t = new Date(a.timestamp).getTime();
        if (t > nowMs) a.timestamp = new Date(t - 7 * 60 * 60 * 1000);
      });

      activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    } catch (e) {
      console.error("Lỗi lấy hoạt động:", e);
    }

    const favoriteVideos = await prisma.favoriteVideo.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    return {
      success: true as const,
      data: {
        streak: user?.currentStreak || 0,
        highestStreak: user?.highestStreak || 0,
        completedVideosCount: user?.stats?.totalVideoWatched || 0,
        achievements: user?.achievements ? [...user.achievements].reverse() : [],
        favoriteVideos: favoriteVideos,
        dailyTasks: todayUserTasks,
        continueLearning: continueLearning,
        recentActivities: activities.slice(0, 6),
      },
    };
  } catch (error: unknown) {
    console.error("🔥 LỖI TẢI DASHBOARD:", error);
    return { success: false as const, error: getErrorMessage(error) };
  }
}

export interface PlaylistMetrics {
  videoScore100: number;
  videoScore50: number;
  summaryScore100: number;
  summaryScore50: number;
  finalScore: number;
  grade: string;
  isCompleted: boolean;
  isUnlocked: boolean;
}

export function computePlaylistGrade(finalScore: number): string {
  if (finalScore >= 90) return "Xuất sắc";
  if (finalScore >= 80) return "Giỏi";
  if (finalScore >= 60) return "Khá";
  if (finalScore >= 50) return "Trung bình";
  return "Chưa đạt";
}

export function calculatePlaylistMetrics(params: {
  videoIds: string | null | undefined;
  totalVideos?: number | null;
  summaryScore?: number | null;
  quizAttempts: Array<{
    correctCount: number;
    totalQuizzes: number;
    video?: { youtubeUrl?: string | null } | null;
  }>;
}): PlaylistMetrics {
  const idsArray = params.videoIds
    ? params.videoIds
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const resolvedTotalVideos = Math.max(1, params.totalVideos || idsArray.length || 1);

  let ratioSum = 0;
  for (const id of idsArray) {
    const latestAttempt = params.quizAttempts.find((attempt) =>
      (attempt.video?.youtubeUrl || "").includes(id)
    );
    if (latestAttempt && latestAttempt.totalQuizzes > 0) {
      ratioSum += latestAttempt.correctCount / latestAttempt.totalQuizzes;
    }
  }

  const normalizedRatio = Math.min(1, Math.max(0, ratioSum / resolvedTotalVideos));
  const videoScore100 = Math.round(normalizedRatio * 100);
  const videoScore50 = Math.round(normalizedRatio * 50);
  const summaryScore100 = Math.max(0, Math.min(100, Math.round(params.summaryScore || 0)));
  const summaryScore50 = Math.round(summaryScore100 * 0.5);
  const finalScore = Math.min(100, Math.round((videoScore100 + summaryScore100) / 2));
  const grade = computePlaylistGrade(finalScore);

  return {
    videoScore100,
    videoScore50,
    summaryScore100,
    summaryScore50,
    finalScore,
    grade,
    isCompleted: finalScore >= 50,
    isUnlocked: videoScore50 >= 50,
  };
}

/**
 * Lấy danh sách khóa học và tính toán điểm số trung bình
 */
export async function getCoursesDataService(userId: string) {
  try {
    if (!userId) throw new Error("Chưa đăng nhập");

    const playlists = await prisma.favoritePlaylist.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    const quizAttempts = await prisma.quizAttempt.findMany({
      where: { userId },
      include: { video: true },
      orderBy: { createdAt: "desc" },
    });

    const formattedPlaylists = playlists.map((p) => {
      const metrics = calculatePlaylistMetrics({
        videoIds: p.videoIds,
        totalVideos: p.totalVideos,
        summaryScore: p.summaryScore,
        quizAttempts,
      });

      return {
        ...p,
        videoScore: metrics.videoScore100,
        videoScore100: metrics.videoScore100,
        videoScore50: metrics.videoScore50,
        summaryScore: metrics.summaryScore100,
        summaryScore100: metrics.summaryScore100,
        summaryScore50: metrics.summaryScore50,
        finalScore: metrics.finalScore,
        grade: metrics.grade,
        isCompleted: metrics.isCompleted,
      };
    });

    return { success: true as const, data: { playlists: formattedPlaylists } };
  } catch (error: unknown) {
    return { success: false as const, error: getErrorMessage(error) };
  }
}

/**
 * Lấy tiến độ học tập của một Playlist cụ thể
 */
export async function getPlaylistProgressService(userId: string, playlistId: string) {
  try {
    if (!userId) return { success: false as const, error: "Chưa đăng nhập" };
    if (!playlistId) return { success: false as const, error: "Thiếu playlistId" };

    const playlist = await prisma.favoritePlaylist.findUnique({
      where: { userId_playlistId: { userId, playlistId } },
    });
    if (!playlist) return { success: false as const, error: "Playlist chưa được lưu" };

    const quizAttempts = await prisma.quizAttempt.findMany({
      where: { userId },
      include: { video: true },
      orderBy: { createdAt: "desc" },
    });

    const metrics = calculatePlaylistMetrics({
      videoIds: playlist.videoIds,
      totalVideos: playlist.totalVideos,
      summaryScore: playlist.summaryScore,
      quizAttempts,
    });

    return {
      success: true as const,
      data: {
        isFavorited: true,
        playlistTitle: playlist.title,
        currentVideoScore: metrics.videoScore50,
        potentialMaxVideoScore: 50,
        isUnlocked: metrics.isUnlocked,
        summaryScore: metrics.summaryScore100,
        videoScore100: metrics.videoScore100,
        videoScore50: metrics.videoScore50,
        summaryScore50: metrics.summaryScore50,
        finalScore: metrics.finalScore,
        grade: metrics.grade,
        isCompleted: metrics.isCompleted,
      },
    };
  } catch (error: unknown) {
    return { success: false as const, error: getErrorMessage(error) };
  }
}

export async function getVideoProgressService(userId: string, youtubeStringId: string) {
  try {
    if (!userId || !youtubeStringId) {
      return { success: false as const, lastWatched: 0, duration: 0, isCompleted: false };
    }

    const videoRecord = await prisma.video.findFirst({
      where: { youtubeUrl: youtubeStringId },
      select: { id: true, duration: true },
    });

    if (!videoRecord) {
      return { success: true as const, lastWatched: 0, duration: 0, isCompleted: false };
    }

    const progress = await prisma.userProgress.findUnique({
      where: { userId_videoId: { userId, videoId: videoRecord.id } },
      select: { lastWatched: true, isCompleted: true },
    });

    return {
      success: true as const,
      lastWatched: progress?.lastWatched || 0,
      duration: videoRecord.duration || 0,
      isCompleted: progress?.isCompleted || false,
    };
  } catch {
    return { success: false as const, lastWatched: 0, duration: 0, isCompleted: false };
  }
}

/**
 * Đánh dấu hoàn thành video (khi xem đủ >= 50%), thưởng 50 Xu & 50 EXP (duy nhất lần đầu trong transaction)
 * và cộng tiến độ nhiệm vụ xem video.
 */
export async function markVideoCompletedService(userId: string, youtubeStringId: string) {
  try {
    if (!userId || !youtubeStringId) {
      return { success: false as const, xpDelta: 0, coinsDelta: 0 };
    }

    const result = await prisma.$transaction(async (tx) => {
      const videoRecord = await tx.video.findFirst({
        where: { youtubeUrl: youtubeStringId },
        select: { id: true },
      });

      if (!videoRecord) {
        return { success: true as const, xpDelta: 0, coinsDelta: 0, alreadyCompleted: true };
      }

      // 1. Thử claim nguyên tử bản ghi chưa hoàn thành (false -> true)
      const claimedExisting = await tx.userProgress.updateMany({
        where: {
          userId,
          videoId: videoRecord.id,
          isCompleted: false,
        },
        data: {
          isCompleted: true,
          updatedAt: new Date(),
        },
      });

      let isFirstCompletion = claimedExisting.count === 1;

      // 2. Nếu chưa có bản ghi UserProgress, tạo mới trong transaction; nếu đụng P2002 -> chỉ thưởng nếu claim được trạng thái chưa completed
      if (!isFirstCompletion) {
        const existing = await tx.userProgress.findUnique({
          where: { userId_videoId: { userId, videoId: videoRecord.id } },
          select: { isCompleted: true },
        });

        if (!existing) {
          try {
            await tx.userProgress.create({
              data: { userId, videoId: videoRecord.id, isCompleted: true },
            });
            isFirstCompletion = true;
          } catch (err: unknown) {
            if ((err as { code?: string })?.code === "P2002") {
              const retryClaim = await tx.userProgress.updateMany({
                where: {
                  userId,
                  videoId: videoRecord.id,
                  isCompleted: false,
                },
                data: {
                  isCompleted: true,
                  updatedAt: new Date(),
                },
              });
              isFirstCompletion = retryClaim.count === 1;
            } else {
              throw err;
            }
          }
        } else if (!existing.isCompleted) {
          const retryClaim = await tx.userProgress.updateMany({
            where: {
              userId,
              videoId: videoRecord.id,
              isCompleted: false,
            },
            data: {
              isCompleted: true,
              updatedAt: new Date(),
            },
          });
          isFirstCompletion = retryClaim.count === 1;
        }
      }

      let xpDelta = 0;
      let coinsDelta = 0;
      let userStats: AuthoritativeUserStatsPatch | null = null;

      if (isFirstCompletion) {
        xpDelta = 50;
        coinsDelta = 50;

        const rewardRes = await applyFixedRewardsInTx(tx, userId, {
          xpDelta,
          coinsDelta,
          coinReason: "Hoàn thành xem video bài học",
        });
        userStats = rewardRes.userStats ?? null;

        await tx.userStats.upsert({
          where: { userId },
          update: { totalVideoWatched: { increment: 1 } },
          create: { userId, totalVideoWatched: 1 },
        });

        const vnNow = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
        const startOfToday = new Date(
          Date.UTC(vnNow.getFullYear(), vnNow.getMonth(), vnNow.getDate())
        );

        const watchTasks = await tx.userTaskProgress.findMany({
          where: {
            userId,
            assignedDate: { gte: startOfToday },
            isClaimed: false,
            task: { taskType: { in: ["WATCH_VIDEO", "WATCH_COUNT"] } },
          },
          include: { task: true },
        });

        for (const watchTask of watchTasks) {
          if (watchTask.current < watchTask.task.target) {
            await tx.userTaskProgress.updateMany({
              where: {
                id: watchTask.id,
                userId,
                isClaimed: false,
                current: { lt: watchTask.task.target },
              },
              data: { current: { increment: 1 } },
            });
          }
        }
      }

      return {
        success: true as const,
        xpDelta,
        coinsDelta,
        alreadyCompleted: !isFirstCompletion,
        userStats,
      };
    });

    if (result.success && !result.alreadyCompleted && (result.coinsDelta > 0 || result.xpDelta > 0)) {
      await createNotificationSafely({
        userId,
        category: NOTIFICATION_CATEGORY.REWARD,
        type: "VIDEO_REWARD",
        title: `Hoàn thành video (+${result.coinsDelta} xu)`,
        message: `Bạn vừa hoàn thành bài học video và nhận +${result.coinsDelta} xu, +${result.xpDelta} XP.`,
        actionUrl: `/watch/${youtubeStringId}`,
        metadata: { coinsDelta: result.coinsDelta, xpDelta: result.xpDelta, youtubeId: youtubeStringId },
      });
    }

    return result;
  } catch {
    return { success: false as const, xpDelta: 0, coinsDelta: 0, userStats: null };
  }
}

/**
 * Nhận thưởng nhiệm vụ hàng ngày nguyên tử theo chủ sở hữu & điều kiện chưa nhận
 */
export async function claimDailyTaskRewardService(
  userId: string,
  progressId: number
): Promise<ClaimDailyTaskResult> {
  try {
    if (!userId || !Number.isInteger(progressId) || progressId <= 0) {
      return { success: false, error: "Nhiệm vụ không hợp lệ hoặc chưa hoàn thành" };
    }

    let claimedTaskDesc: string | null = null;
    const txRes: ClaimDailyTaskResult = await prisma.$transaction(async (tx) => {
      const progress = await tx.userTaskProgress.findUnique({
        where: { id: progressId },
        include: { task: true },
      });

      if (
        !progress ||
        progress.userId !== userId ||
        progress.isClaimed ||
        progress.current < progress.task.target
      ) {
        return { success: false, error: "Nhiệm vụ không hợp lệ hoặc chưa hoàn thành" };
      }

      // Claim có điều kiện: chỉ duy nhất 1 request chuyển isClaimed false -> true thành công
      const claimed = await tx.userTaskProgress.updateMany({
        where: {
          id: progressId,
          userId,
          isClaimed: false,
          current: { gte: progress.task.target },
        },
        data: { isClaimed: true },
      });

      if (claimed.count !== 1) {
        return { success: false, error: "Nhiệm vụ không hợp lệ hoặc chưa hoàn thành" };
      }

      const rewardRes = await applyFixedRewardsInTx(tx, userId, {
        xpDelta: progress.task.rewardXp,
        coinsDelta: progress.task.rewardCoins,
        coinReason: `Nhận thưởng nhiệm vụ: ${progress.task.taskDesc}`,
      });

      claimedTaskDesc = progress.task.taskDesc;
      return {
        success: true,
        xpDelta: progress.task.rewardXp,
        coinsDelta: progress.task.rewardCoins,
        userStats: rewardRes.userStats ?? null,
      };
    });

    if (txRes.success && claimedTaskDesc) {
      await createNotificationSafely({
        userId,
        category: NOTIFICATION_CATEGORY.REWARD,
        type: "DAILY_TASK_REWARD",
        title: `Nhận thưởng nhiệm vụ (+${txRes.coinsDelta ?? 0} xu)`,
        message: `Hoàn thành "${claimedTaskDesc}" — nhận +${txRes.coinsDelta ?? 0} xu và +${txRes.xpDelta ?? 0} XP.`,
        actionUrl: "/dashboard",
      });
    }
    return txRes;
  } catch (error: unknown) {
    return { success: false, error: getErrorMessage(error) };
  }
}

/**
 * Lấy dữ liệu tươi cho Header/Sidebar/Dashboard (chống cache session)
 */
export async function getFreshUserStatsService(userId: string) {
  try {
    if (!userId) return null;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        fullName: true,
        image: true,
        avatar: true,
        xp: true,
        level: true,
        freeCoins: true,
        premiumCoins: true,
        aiTokens: true,
        stardust: true,
        pitySR: true,
        pitySSR: true,
        pityUR: true,
        currentStreak: true,
        highestStreak: true,
        streakFreezes: true,
        lastStudyDate: true,
        lastDailyCoinGrant: true,
        isPro: true,
      },
    });
    if (!user) return null;

    return {
      xp: user.xp,
      level: user.level,
      freeCoins: user.freeCoins,
      premiumCoins: user.premiumCoins,
      aiTokens: user.aiTokens,
      stardust: user.stardust,
      pitySR: user.pitySR,
      pitySSR: user.pitySSR,
      pityUR: user.pityUR,
      currentStreak: user.currentStreak,
      highestStreak: user.highestStreak,
      streakFreezes: user.streakFreezes,
      lastStudyDate: user.lastStudyDate,
      lastDailyCoinGrant: user.lastDailyCoinGrant,
      isPro: user.isPro,
      name: user.fullName?.trim() || user.name || null,
      fullName: user.fullName?.trim() || user.name || null,
      image: resolveDisplayAvatar(user),
    };
  } catch (error) {
    console.error("Lỗi lấy dữ liệu tươi cho Header:", error);
    return null;
  }
}
