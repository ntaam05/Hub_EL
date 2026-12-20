// src/services/achievements.service.ts
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import { ACHIEVEMENT_LIST } from "@/config/achievements";
import { applyAchievementRewardsInTx } from "@/lib/leveling";
import { getVnTodayUtcDate } from "@/lib/vn-date";

const VN_HOUR_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "numeric",
  hour12: false,
});

function getVnHour(date: Date): number {
  const parsed = Number(VN_HOUR_FORMATTER.format(date));
  return Number.isFinite(parsed) ? parsed % 24 : 0;
}

function parseSnapshotSafely(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface UnlockedAchievementDetail {
  id: string;
  title: string;
  desc: string;
  tier: number;
  rewardXp: number;
  rewardCoins: number;
  rewardEnergy: number;
}

export async function unlockAchievementCodesInTx(
  tx: Prisma.TransactionClient,
  userId: string,
  codes: string[]
) {
  const uniqueCodes = Array.from(new Set(codes.filter(Boolean)));
  if (uniqueCodes.length === 0) {
    return { unlockedDetails: [], earnedXP: 0, earnedCoins: 0, earnedEnergy: 0 };
  }

  const targetConfigs = ACHIEVEMENT_LIST.filter((c) => uniqueCodes.includes(c.id));
  if (targetConfigs.length === 0) {
    return { unlockedDetails: [], earnedXP: 0, earnedCoins: 0, earnedEnergy: 0 };
  }

  let dbAchievements = await tx.achievement.findMany({
    where: { code: { in: targetConfigs.map((c) => c.id) } },
  });

  const existingCodeSet = new Set(dbAchievements.map((a) => a.code));
  const missingConfigs = targetConfigs.filter((c) => !existingCodeSet.has(c.id));

  if (missingConfigs.length > 0) {
    for (const missing of missingConfigs) {
      await tx.achievement.upsert({
        where: { code: missing.id },
        update: {
          name: missing.title,
          description: missing.desc,
          rewardXp: missing.rewardXp || (missing.tier || 1) * 100,
        },
        create: {
          code: missing.id,
          name: missing.title,
          description: missing.desc,
          rewardXp: missing.rewardXp || (missing.tier || 1) * 100,
        },
      });
    }
    dbAchievements = await tx.achievement.findMany({
      where: { code: { in: targetConfigs.map((c) => c.id) } },
    });
  }

  const achIds = dbAchievements.map((a) => a.id);
  if (achIds.length === 0) {
    return { unlockedDetails: [], earnedXP: 0, earnedCoins: 0, earnedEnergy: 0 };
  }

  const alreadyUnlocked = await tx.userAchievement.findMany({
    where: { userId, achievementId: { in: achIds } },
    select: { achievementId: true },
  });
  const alreadySet = new Set(alreadyUnlocked.map((a) => a.achievementId));
  const toUnlock = dbAchievements.filter((a) => !alreadySet.has(a.id));

  if (toUnlock.length === 0) {
    return { unlockedDetails: [], earnedXP: 0, earnedCoins: 0, earnedEnergy: 0 };
  }

  let totalXpBonus = 0;
  let totalCoinsBonus = 0;
  let totalEnergyBonus = 0;
  const unlockedDetails: UnlockedAchievementDetail[] = [];

  for (const dbAch of toUnlock) {
    await tx.userAchievement.create({
      data: { userId, achievementId: dbAch.id },
    });

    const configDef = ACHIEVEMENT_LIST.find((c) => c.id === dbAch.code);
    if (configDef) {
      totalXpBonus += configDef.rewardXp || 0;
      totalCoinsBonus += configDef.rewardCoins || 0;
      totalEnergyBonus += configDef.rewardEnergy || 0;
      unlockedDetails.push({
        id: configDef.id,
        title: configDef.title,
        desc: configDef.desc,
        tier: configDef.tier,
        rewardXp: configDef.rewardXp || 0,
        rewardCoins: configDef.rewardCoins || 0,
        rewardEnergy: configDef.rewardEnergy || 0,
      });
    }
  }

  if (totalXpBonus > 0 || totalCoinsBonus > 0 || totalEnergyBonus > 0) {
    await applyAchievementRewardsInTx(tx, userId, {
      xpBonus: totalXpBonus,
      coinsBonus: totalCoinsBonus,
      energyBonus: totalEnergyBonus,
      unlockSummary: unlockedDetails.map((d) => d.id).join(", "),
    });
  }

  if (unlockedDetails.length > 0) {
    const titles = unlockedDetails.slice(0, 2).map((d) => d.title).join(", ");
    const suffix = unlockedDetails.length > 2 ? ` và ${unlockedDetails.length - 2} huy hiệu khác` : "";
    const rewardParts: string[] = [];
    if (totalCoinsBonus > 0) rewardParts.push(`+${totalCoinsBonus} xu`);
    if (totalXpBonus > 0) rewardParts.push(`+${totalXpBonus} XP`);
    if (totalEnergyBonus > 0) rewardParts.push(`+${totalEnergyBonus} năng lượng`);
    const rewardText = rewardParts.length > 0 ? ` (${rewardParts.join(", ")})` : "";
    queueMicrotask(() => {
      createNotificationSafely({
        userId,
        category: NOTIFICATION_CATEGORY.REWARD,
        type: "ACHIEVEMENT_UNLOCKED",
        title: `Mở khóa thành tựu mới!`,
        message: `Chúc mừng bạn đã mở khóa: ${titles}${suffix}${rewardText}.`,
        actionUrl: "/achievements",
      }).catch(() => {});
    });
  }

  return {
    unlockedDetails,
    earnedXP: totalXpBonus,
    earnedCoins: totalCoinsBonus,
    earnedEnergy: totalEnergyBonus,
  };
}

export async function getAchievementsService(userId: string) {
  try {
    if (!userId) {
      return {
        success: false,
        error: "Chưa xác thực người dùng.",
        data: null,
      };
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        highestStreak: true,
        currentStreak: true,
        level: true,
        stardust: true,
        freeCoins: true,
        stats: {
          select: {
            totalVideoWatched: true,
            correctQuizAnswers: true,
            totalQuizAttempts: true,
            learnedWordsCount: true,
            totalGachaPulls: true,
            sharedCardsCount: true,
            messagesSentCount: true,
            totalCoinsSpent: true,
            totalAiEnergySpent: true,
            consecutiveDupes: true,
          },
        },
        achievements: { select: { achievementId: true, unlockedAt: true } },
        inventory: {
          select: {
            id: true,
            currentStar: true,
            isCompleted: true,
            source: true,
            acquiredAt: true,
            card: {
              select: {
                id: true,
                rarity: true,
                totalStars: true,
                vocabularies: { select: { id: true } },
              },
            },
          },
        },
      },
    });

    if (!user) {
      return {
        success: false,
        error: "Không tìm thấy người dùng.",
        data: null,
      };
    }

    // Đảm bảo toàn bộ 64 thành tựu có mặt trong Database
    let dbAchievements = await prisma.achievement.findMany();
    const missingAchievements = ACHIEVEMENT_LIST.filter(
      (config) => !dbAchievements.some((db) => db.code === config.id)
    );

    if (missingAchievements.length > 0) {
      for (const missing of missingAchievements) {
        await prisma.achievement.upsert({
          where: { code: missing.id },
          update: {
            name: missing.title,
            description: missing.desc,
            rewardXp: missing.rewardXp || (missing.tier || 1) * 100,
          },
          create: {
            code: missing.id,
            name: missing.title,
            description: missing.desc,
            rewardXp: missing.rewardXp || (missing.tier || 1) * 100,
          },
        });
      }
      dbAchievements = await prisma.achievement.findMany();
    }

    const [
      totalFriends,
      paidOrderAgg,
      canceledOrders,
      quizAttempts,
      wikiAttempts,
      quizSessions,
    ] = await Promise.all([
      prisma.friendship.count({
        where: {
          status: "ACCEPTED",
          OR: [{ userId1: userId }, { userId2: userId }],
        },
      }),
      prisma.order.aggregate({
        where: { userId, status: "SUCCESS" },
        _sum: { amount: true },
      }),
      prisma.order.count({
        where: { userId, status: { in: ["FAILED", "CANCELED", "CANCELLED"] } },
      }),
      prisma.quizAttempt.findMany({
        where: { userId },
        select: { createdAt: true, correctCount: true, totalQuizzes: true },
      }),
      prisma.wikiQuizAttempt.findMany({
        where: { userId },
        select: {
          createdAt: true,
          correctCount: true,
          totalQuizzes: true,
          lessonSnapshot: true,
        },
      }),
      prisma.quizSession
        .findMany({
          where: { userId },
          select: {
            status: true,
            createdAt: true,
            submittedAt: true,
            correctCount: true,
            targetCount: true,
          },
        })
        .catch(() => []),
    ]);

    const ownedMap = new Map<number, Date>();
    user.achievements.forEach((a) => {
      ownedMap.set(a.achievementId, a.unlockedAt);
    });

    // Chỉ tính từ vựng từ các thẻ đã học (currentStar > 0 hoặc isCompleted = true)
    let actualVocabCount = 0;
    let fullyAwakenedCards = 0;
    const earliestGachaByDay = new Map<number, { acquiredAtMs: number; rarity: string }>();

    user.inventory.forEach((item) => {
      const cardTotalStars = Math.max(1, item.card?.totalStars || 1);
      const isCardCompleted = Boolean(item.isCompleted);
      const currentStar = item.currentStar || 0;

      if (currentStar > 0 || isCardCompleted) {
        actualVocabCount += item.card?.vocabularies?.length || 0;
      }

      if (isCardCompleted || currentStar >= cardTotalStars) {
        fullyAwakenedCards += 1;
      }

      if (item.source === "GACHA" && item.acquiredAt && item.card?.rarity) {
        const acquiredDate = new Date(item.acquiredAt);
        const dayKey = getVnTodayUtcDate(acquiredDate).getTime();
        const ts = acquiredDate.getTime();
        const existingEarliest = earliestGachaByDay.get(dayKey);
        if (!existingEarliest || ts < existingEarliest.acquiredAtMs) {
          earliestGachaByDay.set(dayKey, {
            acquiredAtMs: ts,
            rarity: item.card.rarity,
          });
        }
      }
    });

    let firstPullJackpots = 0;
    earliestGachaByDay.forEach((entry) => {
      if (entry.rarity === "MR" || entry.rarity === "LR") {
        firstPullJackpots += 1;
      }
    });

    let nightOwlStudies = 0;
    let zeroScoreQuizzes = 0;
    let luckyGuesses = 0;
    let timeoutQuizzes = 0;
    let afkLessons = 0;

    for (const attempt of quizAttempts) {
      const hour = getVnHour(new Date(attempt.createdAt));
      if (hour >= 1 && hour < 4) nightOwlStudies += 1;
      if ((attempt.totalQuizzes || 0) > 10 && (attempt.correctCount || 0) === 0) {
        zeroScoreQuizzes += 1;
      }
    }

    for (const wikiAttempt of wikiAttempts) {
      const hour = getVnHour(new Date(wikiAttempt.createdAt));
      if (hour >= 1 && hour < 4) nightOwlStudies += 1;
      if ((wikiAttempt.totalQuizzes || 0) > 10 && (wikiAttempt.correctCount || 0) === 0) {
        zeroScoreQuizzes += 1;
      }

      const snapshot = parseSnapshotSafely(wikiAttempt.lessonSnapshot);
      if (snapshot) {
        const durationMs =
          typeof snapshot.durationMs === "number" ? snapshot.durationMs : null;
        if (
          durationMs !== null &&
          durationMs >= 0 &&
          durationMs < 10_000 &&
          (wikiAttempt.totalQuizzes || 0) > 0 &&
          (wikiAttempt.correctCount || 0) > wikiAttempt.totalQuizzes / 2
        ) {
          luckyGuesses += 1;
        }
        if (snapshot.isTimeout === true && (wikiAttempt.correctCount || 0) === 0) {
          timeoutQuizzes += 1;
        }
        if (
          durationMs !== null &&
          durationMs >= 30 * 60 * 1000 &&
          (wikiAttempt.correctCount || 0) === 0
        ) {
          afkLessons += 1;
        }
      }
    }

    for (const qSession of quizSessions) {
      if (qSession.status === "EXPIRED" && (qSession.correctCount || 0) === 0) {
        timeoutQuizzes += 1;
      }
      if (qSession.submittedAt && qSession.createdAt) {
        const elapsedMs =
          new Date(qSession.submittedAt).getTime() -
          new Date(qSession.createdAt).getTime();
        if (
          elapsedMs >= 0 &&
          elapsedMs < 10_000 &&
          (qSession.targetCount || 0) > 0 &&
          (qSession.correctCount || 0) > qSession.targetCount / 2
        ) {
          luckyGuesses += 1;
        }
        if (elapsedMs >= 30 * 60 * 1000 && (qSession.correctCount || 0) === 0) {
          afkLessons += 1;
        }
      }
    }

    const totalSpent = Number(paidOrderAgg._sum?.amount || 0);
    const brokeTimes =
      (user.freeCoins || 0) === 0 && (user.stats?.totalCoinsSpent || 0) > 0 ? 1 : 0;

    const aggregatedData: Record<string, unknown> = {
      ...user,
      ...(user.stats || {}),
      learnedWordsCount: actualVocabCount,
      totalFriends,
      totalSpent,
      fullyAwakenedCards,
      nightOwlStudies,
      zeroScoreQuizzes,
      luckyGuesses,
      canceledOrders,
      brokeTimes,
      firstPullJackpots,
      consecutiveDupes: user.stats?.consecutiveDupes || 0,
      timeoutQuizzes,
      afkLessons,
    };

    const newlyUnlockedIds: number[] = [];

    for (const config of ACHIEVEMENT_LIST) {
      const dbAch = dbAchievements.find((a) => a.code === config.id);
      if (!dbAch || ownedMap.has(dbAch.id)) continue;

      const currentValue = Number(aggregatedData[config.reqType]) || 0;

      if (currentValue >= config.reqValue) {
        newlyUnlockedIds.push(dbAch.id);
      }
    }

    let totalXpBonus = 0;
    let totalCoinsBonus = 0;
    let totalEnergyBonus = 0;
    let hasLeveledUp = false;
    let newLevel: number | null = null;
    const actuallyUnlockedDetails: UnlockedAchievementDetail[] = [];
    let actuallyUnlockedIds: number[] = [];

    if (newlyUnlockedIds.length > 0) {
      await prisma.$transaction(async (tx) => {
        // Double-check existing unlocks inside transaction to prevent concurrent duplicate rewards
        const alreadyUnlocked = await tx.userAchievement.findMany({
          where: {
            userId,
            achievementId: { in: newlyUnlockedIds },
          },
          select: { achievementId: true },
        });

        const alreadySet = new Set(alreadyUnlocked.map((a) => a.achievementId));
        const toUnlockIds = newlyUnlockedIds.filter((id) => !alreadySet.has(id));

        if (toUnlockIds.length === 0) return;

        for (const achId of toUnlockIds) {
          await tx.userAchievement.create({
            data: { userId, achievementId: achId },
          });

          const dbAch = dbAchievements.find((a) => a.id === achId);
          const configDef = ACHIEVEMENT_LIST.find((c) => c.id === dbAch?.code);

          if (configDef) {
            totalXpBonus += configDef.rewardXp || 0;
            totalCoinsBonus += configDef.rewardCoins || 0;
            totalEnergyBonus += configDef.rewardEnergy || 0;
            actuallyUnlockedDetails.push({
              id: configDef.id,
              title: configDef.title,
              desc: configDef.desc,
              tier: configDef.tier,
              rewardXp: configDef.rewardXp || 0,
              rewardCoins: configDef.rewardCoins || 0,
              rewardEnergy: configDef.rewardEnergy || 0,
            });
          }
        }

        actuallyUnlockedIds = toUnlockIds;

        if (totalXpBonus > 0 || totalCoinsBonus > 0 || totalEnergyBonus > 0) {
          const levelRes = await applyAchievementRewardsInTx(tx, userId, {
            xpBonus: totalXpBonus,
            coinsBonus: totalCoinsBonus,
            energyBonus: totalEnergyBonus,
            unlockSummary: actuallyUnlockedDetails.map((d) => d.id).join(", "),
          });
          hasLeveledUp = levelRes.hasLeveledUp;
          newLevel = levelRes.newLevel;
        }
      });
    }

    const finalOwnedIds = new Set([
      ...Array.from(ownedMap.keys()),
      ...actuallyUnlockedIds,
    ]);

    const displayAchievements = ACHIEVEMENT_LIST.map((config) => {
      const dbAch = dbAchievements.find((a) => a.code === config.id);
      const isUnlocked = dbAch ? finalOwnedIds.has(dbAch.id) : false;
      const rawProgressValue = Number(aggregatedData[config.reqType]) || 0;
      const progressValue = isUnlocked
        ? Math.max(rawProgressValue, config.reqValue)
        : rawProgressValue;

      return {
        id: config.id,
        groupId: config.groupId,
        tier: config.tier,
        title: config.title,
        desc: config.desc,
        reqType: config.reqType,
        reqValue: config.reqValue,
        currentProgress: progressValue,
        progressPercent: Math.min(
          100,
          Math.round((progressValue / (config.reqValue || 1)) * 100)
        ),
        isUnlocked,
        rewardXp: config.rewardXp || 0,
        rewardCoins: config.rewardCoins || 0,
        rewardEnergy: config.rewardEnergy || 0,
      };
    });

    const unlockedCount = displayAchievements.filter((a) => a.isUnlocked).length;
    const totalCount = ACHIEVEMENT_LIST.length;

    return {
      success: true,
      data: {
        summary: {
          totalCount,
          unlockedCount,
          progressPercent:
            totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0,
        },
        achievements: displayAchievements,
        newlyUnlocked: actuallyUnlockedDetails,
        earnedXP: totalXpBonus,
        earnedCoins: totalCoinsBonus,
        earnedEnergy: totalEnergyBonus,
        hasLeveledUp,
        newLevel,
      },
    };
  } catch (error: unknown) {
    console.error("LỖI CHECK THÀNH TỰU SERVICE:", error);
    const message = error instanceof Error ? error.message : "Lỗi hệ thống khi tải thành tựu.";
    return {
      success: false,
      error: message,
      data: null,
    };
  }
}

