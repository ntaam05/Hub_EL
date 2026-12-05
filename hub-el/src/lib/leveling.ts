// src/lib/leveling.ts
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getVnTodayUtcDate } from "@/lib/vn-date";
/**
 * Công thức tính XP cần thiết để lên cấp tiếp theo.
 * Sử dụng đường cong bậc 2 (Quadratic) để kiểm soát lạm phát XP.
 * Công thức: 500 + (Cấp hiện tại ^ 2 * 20)
 * * Bảng minh họa:
 * - Cấp 1 -> 2: Cần 520 XP (Làm 1-2 bài trắc nghiệm là lên)
 * - Cấp 10 -> 11: Cần 2,500 XP
 * - Cấp 50 -> 51: Cần 50,500 XP
 * - Cấp 83 -> 84: Cần 138,280 XP (Hợp lý cho giai đoạn late game)
 * - Cấp 120 -> 121: Cần 288,500 XP
 * - Cấp 200 -> 201: Cần 800,500 XP
 */
// =========================================
// 1. CẤU HÌNH CÂN BẰNG GAME (GAME BALANCE)
// =========================================
const CONFIG = {
  // Cấp độ & Kinh nghiệm (Sử dụng đường cong bậc 2 để chống lạm phát XP)
  XP_BASE: 500,            // XP cơ sở mặc định
  XP_CURVE_MULTIPLIER: 20, // Hệ số nhân theo bình phương cấp độ
  
  // Năng lượng (aiTokens)
  BASE_MAX_ENERGY: 50,     // Giới hạn năng lượng gốc ở Cấp 1
  ENERGY_PER_LEVEL: 5,     // Mỗi lần lên cấp, Giới hạn tăng thêm 5
  
  // Đặc quyền Nâng cấp
  COIN_BONUS_PER_LVL: 0.01,// Tăng cấp: Cứ mỗi 1 cấp độ, Xu nhận được tăng 1% (+0.01)
  PRO_XP_BONUS: 0.20,      // Premium: Nhận thêm 20% XP
  PRO_COIN_BONUS: 0.20,    // Premium: Nhận thêm 20% Xu
  PRO_ENERGY_CAP_BONUS: 50,// Premium: Giới hạn Năng lượng mở rộng thêm 50
};

// =========================================
// 2. CÁC HÀM TÍNH TOÁN ĐỘNG
// =========================================

// Tính XP cần thiết để lên cấp tiếp theo (Công thức: 500 + level^2 * 20)
export function getRequiredXp(level: number): number {
  return Math.floor(CONFIG.XP_BASE + Math.pow(level, 2) * CONFIG.XP_CURVE_MULTIPLIER);
}

// Tính Giới hạn Năng lượng tối đa hiện tại (Dựa vào Cấp độ + PRO)
export function getMaxEnergy(level: number, isPro: boolean): number {
  const baseCap = CONFIG.BASE_MAX_ENERGY + (level - 1) * CONFIG.ENERGY_PER_LEVEL;
  return isPro ? baseCap + CONFIG.PRO_ENERGY_CAP_BONUS : baseCap;
}

// =========================================
// 3. HÀM XỬ LÝ LÕI: CỘNG THƯỞNG & LÊN CẤP
// =========================================
export async function lockUserRowInTx(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<void> {
  const rawCapable = tx as Prisma.TransactionClient & {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  if (typeof rawCapable.$queryRaw === "function") {
    await rawCapable.$queryRaw`SELECT id FROM users WITH (UPDLOCK, ROWLOCK) WHERE id = ${userId}`;
  }
}

export async function applyExpAndRewardsInTx(
  tx: Prisma.TransactionClient,
  userId: string,
  baseExp: number,
  baseCoins: number,
  extraUserUpdates?: Omit<
    Prisma.UserUpdateInput,
    "xp" | "level" | "freeCoins" | "aiTokens" | "isPro" | "gracePeriodEndsAt"
  >
) {
  await lockUserRowInTx(tx, userId);

  const user = await tx.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("Không tìm thấy người dùng");

  const now = new Date();
  let isPro = user.isPro;
  let gracePeriod = user.gracePeriodEndsAt;
  let currentEnergy = user.aiTokens;

  // A. KIỂM TRA HẾT HẠN PREMIUM & ÂN HẠN 3 NGÀY
  if (isPro && user.premiumExpiresAt && user.premiumExpiresAt < now) {
    isPro = false;
    gracePeriod = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
  }

  const currentMaxEnergy = getMaxEnergy(user.level, isPro);

  if (!isPro && gracePeriod && gracePeriod < now) {
    gracePeriod = null;
    if (currentEnergy > currentMaxEnergy) {
      currentEnergy = currentMaxEnergy;
    }
  }

  // B. TÍNH TOÁN BUFF (TỪ PREMIUM & CẤP ĐỘ)
  let finalExp = baseExp;
  let finalCoins = baseCoins;

  if (isPro) {
    finalExp += Math.floor(baseExp * CONFIG.PRO_XP_BONUS);
    finalCoins += Math.floor(baseCoins * CONFIG.PRO_COIN_BONUS);
  }

  finalCoins += Math.floor(baseCoins * (user.level * CONFIG.COIN_BONUS_PER_LVL));

  // C. LOGIC LÊN CẤP (VÒNG LẶP CHO PHÉP NHẢY NHIỀU CẤP 1 LÚC)
  let newXp = user.xp + finalExp;
  let newLevel = user.level;
  let hasLeveledUp = false;

  while (newXp >= getRequiredXp(newLevel)) {
    newXp -= getRequiredXp(newLevel);
    newLevel++;
    hasLeveledUp = true;
  }

  if (hasLeveledUp) {
    const newLevelMaxEnergy = getMaxEnergy(newLevel, isPro);
    currentEnergy += newLevelMaxEnergy;
  }

  // D. LƯU CẬP NHẬT VÀO DATABASE
  const updatedUser = await tx.user.update({
    where: { id: userId },
    data: {
      ...extraUserUpdates,
      xp: newXp,
      level: newLevel,
      freeCoins: { increment: finalCoins },
      aiTokens: currentEnergy,
      isPro: isPro,
      gracePeriodEndsAt: gracePeriod,
    },
  });

  const userStats = {
    xp: newXp,
    level: newLevel,
    freeCoins:
      typeof updatedUser?.freeCoins === "number"
        ? updatedUser.freeCoins
        : (user.freeCoins || 0) + finalCoins,
    aiTokens: currentEnergy,
    isPro,
    ...(typeof updatedUser?.currentStreak === "number"
      ? { currentStreak: updatedUser.currentStreak }
      : {}),
    ...(typeof updatedUser?.highestStreak === "number"
      ? { highestStreak: updatedUser.highestStreak }
      : {}),
    ...(typeof updatedUser?.streakFreezes === "number"
      ? { streakFreezes: updatedUser.streakFreezes }
      : {}),
    ...(updatedUser?.lastStudyDate !== undefined
      ? { lastStudyDate: updatedUser.lastStudyDate }
      : {}),
    ...(updatedUser?.lastDailyCoinGrant !== undefined
      ? { lastDailyCoinGrant: updatedUser.lastDailyCoinGrant }
      : {}),
  };

  return {
    success: true as const,
    finalExp,
    finalCoins,
    newLevel,
    hasLeveledUp,
    userStats,
  };
}

export async function addExpAndRewards(userId: string, baseExp: number, baseCoins: number) {
  try {
    return await prisma.$transaction((tx) =>
      applyExpAndRewardsInTx(tx, userId, baseExp, baseCoins)
    );
  } catch (error: any) {
    console.error("LỖI XỬ LÝ LEVEL:", error);
    return { success: false as const, error: error.message };
  }
}

/**
 * Cộng phần thưởng thành tựu (XP cố định, Xu, Năng lượng) vào tài khoản trong Transaction,
 * xử lý lên cấp nhiều bậc, hồi năng lượng khi lên cấp, ghi DailyStat và CoinTransaction.
 */
export async function applyAchievementRewardsInTx(
  tx: Prisma.TransactionClient,
  userId: string,
  rewards: {
    xpBonus: number;
    coinsBonus: number;
    energyBonus: number;
    unlockSummary?: string;
  }
) {
  const { xpBonus, coinsBonus, energyBonus, unlockSummary } = rewards;
  if (xpBonus <= 0 && coinsBonus <= 0 && energyBonus <= 0) {
    return { newLevel: null as number | null, hasLeveledUp: false };
  }

  await lockUserRowInTx(tx, userId);

  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      xp: true,
      level: true,
      freeCoins: true,
      aiTokens: true,
      isPro: true,
      premiumExpiresAt: true,
    },
  });
  if (!user) throw new Error("Không tìm thấy người dùng");

  const now = new Date();
  const effectiveIsPro =
    Boolean(user.isPro) &&
    (!user.premiumExpiresAt || user.premiumExpiresAt >= now);

  let newXp = (user.xp || 0) + xpBonus;
  let newLevel = user.level || 1;
  let hasLeveledUp = false;

  while (newXp >= getRequiredXp(newLevel)) {
    newXp -= getRequiredXp(newLevel);
    newLevel++;
    hasLeveledUp = true;
  }

  const levelUpEnergy = hasLeveledUp ? getMaxEnergy(newLevel, effectiveIsPro) : 0;
  const finalEnergy = (user.aiTokens || 0) + energyBonus + levelUpEnergy;

  await tx.user.update({
    where: { id: userId },
    data: {
      xp: newXp,
      level: newLevel,
      freeCoins: { increment: coinsBonus },
      aiTokens: finalEnergy,
    },
  });

  if (xpBonus > 0) {
    const todayUtc = getVnTodayUtcDate(now);
    await tx.dailyStat.upsert({
      where: { userId_date: { userId, date: todayUtc } },
      update: {
        xpGained: { increment: xpBonus },
      },
      create: {
        userId,
        date: todayUtc,
        xpGained: xpBonus,
        studySeconds: 0,
        correctAnswers: 0,
        quizAttempts: 0,
      },
    });
  }

  if (coinsBonus > 0) {
    await tx.coinTransaction.create({
      data: {
        userId,
        amount: coinsBonus,
        currencyType: "FREE",
        reason: unlockSummary
          ? `Phần thưởng thành tựu: ${unlockSummary}`.slice(0, 255)
          : "Phần thưởng mở khóa thành tựu",
      },
    });
  }

  return { newLevel, hasLeveledUp };
}

/**
 * Cộng phần thưởng XP/Xu cố định (không áp dụng hệ số nhân PRO/Level) trong Transaction,
 * có khóa dòng User, xử lý lên cấp + hồi năng lượng lên cấp, ghi DailyStat và CoinTransaction.
 */
export async function applyFixedRewardsInTx(
  tx: Prisma.TransactionClient,
  userId: string,
  params: {
    xpDelta: number;
    coinsDelta: number;
    coinReason?: string;
  }
) {
  const xpDelta = Math.max(0, Math.trunc(params.xpDelta || 0));
  const coinsDelta = Math.max(0, Math.trunc(params.coinsDelta || 0));
  if (xpDelta === 0 && coinsDelta === 0) {
    return { newLevel: null as number | null, hasLeveledUp: false, userStats: null };
  }

  await lockUserRowInTx(tx, userId);

  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      xp: true,
      level: true,
      freeCoins: true,
      aiTokens: true,
      isPro: true,
      premiumExpiresAt: true,
    },
  });
  if (!user) throw new Error("Không tìm thấy người dùng");

  const now = new Date();
  const effectiveIsPro =
    Boolean(user.isPro) &&
    (!user.premiumExpiresAt || user.premiumExpiresAt >= now);

  let newXp = (user.xp || 0) + xpDelta;
  let newLevel = user.level || 1;
  let hasLeveledUp = false;

  while (newXp >= getRequiredXp(newLevel)) {
    newXp -= getRequiredXp(newLevel);
    newLevel++;
    hasLeveledUp = true;
  }

  const levelUpEnergy = hasLeveledUp ? getMaxEnergy(newLevel, effectiveIsPro) : 0;

  const updatedUser = await tx.user.update({
    where: { id: userId },
    data: {
      xp: newXp,
      level: newLevel,
      ...(coinsDelta > 0 ? { freeCoins: { increment: coinsDelta } } : {}),
      ...(levelUpEnergy > 0 ? { aiTokens: { increment: levelUpEnergy } } : {}),
    },
  });

  if (xpDelta > 0) {
    const todayUtc = getVnTodayUtcDate(now);
    await tx.dailyStat.upsert({
      where: { userId_date: { userId, date: todayUtc } },
      update: { xpGained: { increment: xpDelta } },
      create: {
        userId,
        date: todayUtc,
        xpGained: xpDelta,
        studySeconds: 0,
        correctAnswers: 0,
        quizAttempts: 0,
      },
    });
  }

  if (coinsDelta > 0) {
    await tx.coinTransaction.create({
      data: {
        userId,
        amount: coinsDelta,
        currencyType: "FREE",
        reason: (params.coinReason || "Phần thưởng học tập").slice(0, 255),
      },
    });
  }

  return {
    newLevel,
    hasLeveledUp,
    userStats: {
      xp: newXp,
      level: newLevel,
      freeCoins:
        typeof updatedUser?.freeCoins === "number"
          ? updatedUser.freeCoins
          : (user.freeCoins || 0) + coinsDelta,
      aiTokens:
        typeof updatedUser?.aiTokens === "number"
          ? updatedUser.aiTokens
          : (user.aiTokens || 0) + levelUpEnergy,
      isPro: effectiveIsPro,
    },
  };
}