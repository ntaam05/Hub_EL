import { prisma } from "@/lib/prisma";
import { getMaxEnergy } from "@/lib/leveling";
import { syncStreakAndWeeklyFreezes } from "@/services/streak.service";

export async function syncUserStatus(userId: string) {
  try {
    // 1. Đồng bộ Streak + cấp lại 2 lượt khôi phục vào 0h Thứ 2 hàng tuần (giờ VN)
    const streakState = await syncStreakAndWeeklyFreezes(userId);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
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
    let needsUpdate = false;
    const updateData: Record<string, unknown> = {};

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
      syncedStreak: streakState ? streakState.currentStreak : user.currentStreak,
      syncedStreakFreezes: streakState ? streakState.streakFreezes : user.streakFreezes,
      syncedLostStreak: streakState ? streakState.lostStreak : 0,
      syncedTokens:
        typeof updateData.aiTokens === "number" ? updateData.aiTokens : user.aiTokens,
      maxEnergy,
    };
  } catch (error) {
    console.error("syncUserStatus error:", error);
    return null;
  }
}

