import { prisma } from "@/lib/prisma";
import { getMaxEnergy } from "@/lib/leveling";
import { getVnTodayUtcDate } from "@/lib/vn-date";

export async function syncUserStatus(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        lastStudyDate: true,
        currentStreak: true,
        streakFreezes: true,
        level: true,
        isPro: true,
        premiumExpiresAt: true,
        gracePeriodEndsAt: true,
        aiTokens: true,
      },
    });

    if (!user) return null;

    const now = new Date();
    const today = getVnTodayUtcDate(now);

    let needsUpdate = false;
    const updateData: Record<string, unknown> = {};

    if (user.lastStudyDate) {
      const lastStudyDay = getVnTodayUtcDate(new Date(user.lastStudyDate));
      const diffDays = Math.floor((today.getTime() - lastStudyDay.getTime()) / (1000 * 60 * 60 * 24));

      // Chỉ reset streak về 0 khi bỏ học > 1 ngày và không còn Streak Freeze
      if (diffDays > 1 && user.currentStreak > 0 && (user.streakFreezes || 0) <= 0) {
        updateData.currentStreak = 0;
        needsUpdate = true;
      }
    }

    let effectiveIsPro = Boolean(user.isPro);
    let gracePeriodEndsAt = user.gracePeriodEndsAt ? new Date(user.gracePeriodEndsAt) : null;

    if (effectiveIsPro && user.premiumExpiresAt && new Date(user.premiumExpiresAt) < now) {
      effectiveIsPro = false;
      gracePeriodEndsAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
      updateData.isPro = false;
      updateData.gracePeriodEndsAt = gracePeriodEndsAt;
      needsUpdate = true;
    }

    const maxEnergy = getMaxEnergy(user.level, effectiveIsPro);

    // Chỉ thu hồi phần năng lượng PRO dư khi hết hạn thời gian ân hạn 3 ngày (không xóa năng lượng thưởng hợp lệ)
    if (!effectiveIsPro && gracePeriodEndsAt && gracePeriodEndsAt <= now) {
      updateData.gracePeriodEndsAt = null;
      if (user.aiTokens > maxEnergy) {
        updateData.aiTokens = maxEnergy;
      }
      needsUpdate = true;
    }

    if (needsUpdate) {
      await prisma.user.update({
        where: { id: userId },
        data: updateData,
      });
    }

    return {
      syncedStreak:
        typeof updateData.currentStreak === "number" ? updateData.currentStreak : user.currentStreak,
      syncedTokens:
        typeof updateData.aiTokens === "number" ? updateData.aiTokens : user.aiTokens,
      maxEnergy,
    };
  } catch (error) {
    console.error("syncUserStatus error:", error);
    return null;
  }
}

