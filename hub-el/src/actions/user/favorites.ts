"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  toggleFavoritePlaylistService,
  toggleFavoriteVideoService,
} from "@/services/video-actions.service";

// 1. LƯU HOẶC HỦY LƯU VIDEO
export async function toggleFavoriteVideoAction(data: {
  userId?: string;
  videoId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
}) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error, isFavorited: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, data.userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error, isFavorited: undefined };
  }

  return toggleFavoriteVideoService({
    ...data,
    userId: guard.userId,
  });
}

// 2. LƯU HOẶC HỦY LƯU PLAYLIST (KHÓA HỌC)
export async function toggleFavoritePlaylistAction(data: {
  userId?: string;
  playlistId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  totalVideos: number;
  videoIds: string;
}) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error, isFavorited: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, data.userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error, isFavorited: undefined };
  }

  return toggleFavoritePlaylistService({
    ...data,
    userId: guard.userId,
  });
}
