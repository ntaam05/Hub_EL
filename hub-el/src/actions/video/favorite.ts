"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  addFavoriteService,
  checkFavoriteService,
  getFavoriteVideosService,
  removeFavoriteService,
} from "@/services/video-actions.service";

interface AddFavoriteParams {
  userId?: string;
  videoId: string;
  title?: string;
  channelTitle?: string;
  thumbnailUrl?: string;
}

// 1. Thêm video vào danh sách yêu thích
export async function addFavoriteAction(data: AddFavoriteParams) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, data.userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error };
  }

  return addFavoriteService({
    ...data,
    userId: guard.userId,
  });
}

// 2. Xóa video khỏi danh sách yêu thích
export async function removeFavoriteAction(userId: string, videoId: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error };
  }

  return removeFavoriteService(guard.userId, videoId);
}

// 3. Kiểm tra xem video đã được yêu thích chưa (Dùng cho nút thả tim)
export async function checkFavoriteAction(userId: string, videoId: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error };
  }

  return checkFavoriteService(guard.userId, videoId);
}

// 4. LẤY DANH SÁCH VIDEO YÊU THÍCH
export async function getFavoriteVideosAction(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error };
  }

  return getFavoriteVideosService(guard.userId);
}
