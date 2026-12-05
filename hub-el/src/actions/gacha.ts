// src/actions/gacha.ts
"use server";

import { revalidatePath } from "next/cache";
import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  rollGachaService,
  getGachaExchangeService,
  exchangeGachaCardService,
  getGachaHistoryService,
} from "@/services/gacha.service";

/**
 * Server Action: Quay 1 thẻ Gacha (tương thích 100% với Web UI)
 */
export async function rollGacha(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }

    const res = await rollGachaService(guard.userId, 1);
    if (!res.success || !res.data) {
      return { success: false, message: res.message || "Lỗi khi quay Gacha." };
    }

    const firstRoll = res.data.rolls[0];
    const isNew = firstRoll.isNew;
    const stardust = firstRoll.stardustEarned;
    const isFree = res.data.summary.usedFreePull;

    revalidatePath("/", "layout");

    return {
      success: true,
      card: firstRoll.card,
      isNew: isNew,
      summary: res.data.summary,
      message: !isNew
        ? `Trùng thẻ! Nhận được +${stardust} Bụi Sao.`
        : `Thẻ mới! Bạn đã sở hữu ${firstRoll.card.title}. ${isFree ? "(Lượt quay miễn phí VIP)" : ""}`,
    };
  } catch (error: unknown) {
    return { success: false, message: error instanceof Error ? error.message : "Lỗi máy chủ" };
  }
}

/**
 * Server Action: Lấy lịch sử quay thẻ kèm trạng thái lỗi rõ ràng (tối đa 1000 thẻ gần nhất)
 */
export async function getGachaInventoryResult(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }

    const res = await getGachaHistoryService(guard.userId, { page: 1, limit: 1000 });
    if (!res.success || !res.data) {
      return {
        success: false,
        message: res.message || "Không thể tải kho thẻ bài.",
      };
    }
    return {
      success: true,
      items: res.data.items,
    };
  } catch (error: unknown) {
    console.error("Lỗi lấy lịch sử:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Lỗi máy chủ khi tải kho thẻ.",
    };
  }
}

/**
 * Server Action: Lấy lịch sử quay thẻ (tối đa 1000 thẻ gần nhất)
 */
export async function getGachaHistory(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) return [];
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) return [];

    const res = await getGachaHistoryService(guard.userId, { page: 1, limit: 1000 });
    if (!res.success || !res.data) return [];
    return res.data.items;
  } catch (error) {
    console.error("Lỗi lấy lịch sử:", error);
    return [];
  }
}

/**
 * Server Action: Lấy số bụi sao và danh sách thẻ chưa sở hữu
 */
export async function getExchangeData(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }

    const res = await getGachaExchangeService(guard.userId);
    if (!res.success || !res.data) {
      return { success: false, message: res.message || "Lỗi lấy dữ liệu đổi thẻ." };
    }
    return {
      success: true,
      stardust: res.data.stardust,
      unownedCards: res.data.unownedCards,
    };
  } catch (error: unknown) {
    return { success: false, message: error instanceof Error ? error.message : "Lỗi máy chủ" };
  }
}

/**
 * Server Action: Dùng bụi sao để đổi lấy thẻ
 */
export async function exchangeCard(userId: string, cardId: number, cost?: number) {
  void cost;
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }

    const res = await exchangeGachaCardService(guard.userId, cardId);
    if (!res.success) {
      return { success: false, message: res.message || "Lỗi đổi thẻ." };
    }

    revalidatePath("/", "layout");
    return {
      success: true,
      card: res.data?.card,
      remainingStardust: res.data?.remainingStardust,
      cost: res.data?.cost,
      message: res.message || "Đổi thẻ thành công!",
    };
  } catch (error: unknown) {
    return {
      success: false,
      message: error instanceof Error ? error.message : "Lỗi hệ thống khi đổi thẻ.",
    };
  }
}
