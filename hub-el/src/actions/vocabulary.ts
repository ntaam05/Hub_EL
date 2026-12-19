// src/actions/vocabulary.ts
"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import { getUserVocabularyService } from "@/services/vocabulary.service";

export async function getUserVocabulary(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, message: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, message: match.error };
    }

    const res = await getUserVocabularyService(guard.userId, { limit: 5000 });
    if (!res.success || !res.data) {
      return { success: false, message: res.error || "Lỗi hệ thống khi tải từ vựng." };
    }
    return { success: true, data: res.data.items };
  } catch (error: unknown) {
    console.error("Lỗi lấy từ vựng action:", error);
    return { success: false, message: "Lỗi hệ thống khi tải từ vựng." };
  }
}
