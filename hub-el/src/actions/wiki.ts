// src/actions/wiki.ts
"use server";

import { requireActiveUserAction } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";

export async function getWikiCardDetail(cardId: number) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }

    const [card, inventory] = await Promise.all([
      prisma.wikiCard.findUnique({ where: { id: cardId } }),
      prisma.userInventory.findUnique({
        where: { userId_cardId: { userId: guard.userId, cardId } },
        select: {
          currentStar: true,
          isCompleted: true,
          aiContent: true,
        },
      }),
    ]);

    if (!card) return { success: false, message: "Không tìm thấy thẻ bài." };
    if (!inventory) {
      return { success: false, code: "CARD_NOT_OWNED", message: "Bạn chưa sở hữu thẻ bài này." };
    }

    return {
      success: true,
      data: {
        ...card,
        aiContent: inventory.aiContent ?? card.aiContent,
        awakenedStars: inventory.currentStar,
        currentStar: inventory.currentStar,
        isCompleted: inventory.isCompleted,
      },
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Lỗi máy chủ";
    return { success: false, message: `Lỗi Server: ${message}` };
  }
}
