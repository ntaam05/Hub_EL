import "server-only";

import { prisma } from "@/lib/prisma";
import {
  getNextVnMondayStartUtc,
  getVnMondayStartUtc,
  getVnTodayUtcDate,
} from "@/lib/vn-date";
import { createNotification } from "@/services/notification.service";

export const WEEKLY_STREAK_FREEZE_LIMIT = 2;

export interface StreakStatusData {
  currentStreak: number;
  highestStreak: number;
  lostStreak: number;
  streakFreezes: number;
  maxWeeklyFreezes: number;
  lastStudyDate: string | null;
  isStudiedToday: boolean;
  canRestore: boolean;
  nextResetAt: string;
}

interface RawUserStreakRow {
  id: string;
  currentStreak: number;
  highestStreak: number;
  lostStreak: number;
  lastStudyDate: Date | null;
  streakFreezes: number;
  lastStreakFreezeResetAt: Date | null;
}

async function fetchRawUserStreak(userId: string): Promise<RawUserStreakRow | null> {
  const rows = await prisma.$queryRaw<RawUserStreakRow[]>`
    SELECT
      id,
      currentStreak,
      highestStreak,
      ISNULL(lostStreak, 0) AS lostStreak,
      lastStudyDate,
      ISNULL(streakFreezes, 0) AS streakFreezes,
      lastStreakFreezeResetAt
    FROM users
    WHERE id = ${userId}
  `;
  return rows[0] ?? null;
}

/**
 * Đồng bộ trạng thái Streak + tự động cấp lại 2 lượt khôi phục vào 00:00 Thứ 2 hàng tuần (giờ VN).
 * Nếu người dùng bỏ học > 1 ngày khi còn streak > 0: lưu lại `lostStreak` trước khi đưa `currentStreak` về 0.
 */
export async function syncStreakAndWeeklyFreezes(
  userId: string
): Promise<StreakStatusData | null> {
  const row = await fetchRawUserStreak(userId);
  if (!row) return null;

  const now = new Date();
  const todayVnUtc = getVnTodayUtcDate(now);
  const currentMondayUtc = getVnMondayStartUtc(now);
  const nextMondayUtc = getNextVnMondayStartUtc(now);

  let currentStreak = Number(row.currentStreak || 0);
  const highestStreak = Number(row.highestStreak || 0);
  let lostStreak = Number(row.lostStreak || 0);
  let streakFreezes = Number(row.streakFreezes || 0);
  let lastStreakFreezeResetAt = row.lastStreakFreezeResetAt
    ? new Date(row.lastStreakFreezeResetAt)
    : null;

  let needsUpdate = false;

  // 1. Tự động cấp lại đúng 2 lượt khôi phục vào mốc 00:00 Thứ 2 (giờ VN)
  if (!lastStreakFreezeResetAt || lastStreakFreezeResetAt.getTime() < currentMondayUtc.getTime()) {
    streakFreezes = WEEKLY_STREAK_FREEZE_LIMIT;
    lastStreakFreezeResetAt = now;
    needsUpdate = true;
  } else if (streakFreezes > WEEKLY_STREAK_FREEZE_LIMIT) {
    streakFreezes = WEEKLY_STREAK_FREEZE_LIMIT;
    needsUpdate = true;
  } else if (streakFreezes < 0) {
    streakFreezes = 0;
    needsUpdate = true;
  }

  // 2. Nếu bỏ học > 1 ngày: lưu lại chuỗi cũ vào lostStreak và reset currentStreak về 0
  let isStudiedToday = false;
  if (row.lastStudyDate) {
    const lastStudyDayUtc = getVnTodayUtcDate(new Date(row.lastStudyDate));
    const diffDays = Math.floor(
      (todayVnUtc.getTime() - lastStudyDayUtc.getTime()) / (1000 * 60 * 60 * 24)
    );

    if (diffDays === 0) {
      isStudiedToday = true;
    } else if (diffDays > 1 && currentStreak > 0) {
      lostStreak = currentStreak;
      currentStreak = 0;
      needsUpdate = true;
    }
  }

  if (needsUpdate) {
    await prisma.$executeRaw`
      UPDATE users
      SET
        currentStreak = ${currentStreak},
        lostStreak = ${lostStreak},
        streakFreezes = ${streakFreezes},
        lastStreakFreezeResetAt = ${lastStreakFreezeResetAt}
      WHERE id = ${userId}
    `;
  }

  const canRestore = lostStreak > 0 && streakFreezes > 0 && currentStreak < lostStreak;

  return {
    currentStreak,
    highestStreak,
    lostStreak,
    streakFreezes,
    maxWeeklyFreezes: WEEKLY_STREAK_FREEZE_LIMIT,
    lastStudyDate: row.lastStudyDate ? new Date(row.lastStudyDate).toISOString() : null,
    isStudiedToday,
    canRestore,
    nextResetAt: nextMondayUtc.toISOString(),
  };
}

/**
 * Người dùng chủ động bấm "Khôi phục Streak":
 * - Khôi phục đúng `lostStreak` trước đó đã mất.
 * - Trừ 1 lượt `streakFreezes`.
 * - Đặt `lastStudyDate = now` (hôm nay) để hôm nay KHÔNG tăng thêm streak nữa, phải chờ ngày hôm sau.
 */
export async function restoreStreakService(userId: string) {
  try {
    const synced = await syncStreakAndWeeklyFreezes(userId);
    if (!synced) {
      return { success: false as const, error: "Không tìm thấy người dùng." };
    }

    if (synced.streakFreezes <= 0) {
      return {
        success: false as const,
        error:
          "Bạn đã dùng hết 2 lượt khôi phục streak trong tuần này. Hệ thống sẽ tự cấp lại 2 lượt vào 0h Thứ 2.",
      };
    }

    if (synced.lostStreak <= 0 || synced.currentStreak >= synced.lostStreak) {
      return {
        success: false as const,
        error: "Hiện không có chuỗi streak bị mất cần khôi phục.",
      };
    }

    const now = new Date();
    const todayVnUtc = getVnTodayUtcDate(now);
    const restoredStreak = synced.lostStreak;
    const newHighest = Math.max(synced.highestStreak, restoredStreak);
    const remainingFreezes = Math.max(0, synced.streakFreezes - 1);

    const affected = await prisma.$executeRaw`
      UPDATE users
      SET
        currentStreak = ${restoredStreak},
        highestStreak = ${newHighest},
        lostStreak = 0,
        streakFreezes = streakFreezes - 1,
        lastStudyDate = ${now}
      WHERE id = ${userId}
        AND ISNULL(streakFreezes, 0) > 0
        AND ISNULL(lostStreak, 0) > 0
    `;

    if (!affected || Number(affected) === 0) {
      return {
        success: false as const,
        error: "Không thể khôi phục streak lúc này. Vui lòng thử lại.",
      };
    }

    // Ghi lịch sử sử dụng thẻ khôi phục chuỗi
    try {
      await prisma.streakFreezeUsage.create({
        data: {
          userId,
          usedAt: now,
        },
      });
    } catch {
      // ignore log error
    }

    createNotification({
      userId,
      type: "SYSTEM",
      category: "LEARNING",
      title: `Khôi phục thành công chuỗi ${restoredStreak} ngày!`,
      message: `Chuỗi học ${restoredStreak} ngày của bạn đã được khôi phục. Hôm nay streak sẽ giữ nguyên ở ${restoredStreak} ngày và tiếp tục tăng từ ngày mai (còn ${remainingFreezes}/2 lượt tuần này).`,
      actionUrl: "/dashboard",
      metadata: {
        restoredStreak,
        remainingFreezes,
      },
    }).catch(() => {});

    const nextMondayUtc = getNextVnMondayStartUtc(now);

    return {
      success: true as const,
      data: {
        currentStreak: restoredStreak,
        highestStreak: newHighest,
        lostStreak: 0,
        streakFreezes: remainingFreezes,
        maxWeeklyFreezes: WEEKLY_STREAK_FREEZE_LIMIT,
        lastStudyDate: now.toISOString(),
        isStudiedToday: true,
        canRestore: false,
        nextResetAt: nextMondayUtc.toISOString(),
      } satisfies StreakStatusData,
    };
  } catch (error) {
    console.error("restoreStreakService error:", error);
    return {
      success: false as const,
      error: "Lỗi hệ thống khi khôi phục streak.",
    };
  }
}

/**
 * Lưu lại `lostStreak` khi người dùng bỏ học > 1 ngày và bắt đầu học lại (từ quiz hoặc wiki).
 */
export async function saveLostStreakInTx(userId: string, lostStreakValue: number): Promise<void> {
  if (lostStreakValue <= 0) return;
  await prisma.$executeRaw`
    UPDATE users
    SET lostStreak = ${lostStreakValue}
    WHERE id = ${userId}
  `;
}

/**
 * Xóa `lostStreak` khi người dùng đã học qua ngày tiếp theo mà không khôi phục nữa.
 */
export async function clearLostStreakInTx(userId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE users
    SET lostStreak = 0
    WHERE id = ${userId} AND ISNULL(lostStreak, 0) > 0
  `;
}
