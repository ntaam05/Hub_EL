"use server";

import { auth } from "@/lib/auth";
import {
  getDashboardDataService,
  getCoursesDataService,
  getPlaylistProgressService,
  getVideoProgressService,
  markVideoCompletedService,
  claimDailyTaskRewardService,
  getFreshUserStatsService,
  type ClaimDailyTaskResult,
} from "@/services/learning.service";

export async function getDashboardDataAction() {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, error: "Chưa đăng nhập" };
  }

  return getDashboardDataService(session.user.id);
}

export async function getCoursesDataAction() {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, error: "Chưa đăng nhập" };
  }

  return getCoursesDataService(session.user.id);
}

export async function getPlaylistProgressAction(playlistId: string) {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, error: "Chưa đăng nhập" };
  }

  return getPlaylistProgressService(session.user.id, playlistId);
}

export async function getVideoProgressAction(youtubeStringId: string) {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, lastWatched: 0, duration: 0, isCompleted: false };
  }

  return getVideoProgressService(session.user.id, youtubeStringId);
}

export async function markVideoCompletedAction(youtubeStringId: string) {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, xpDelta: 0, coinsDelta: 0 };
  }

  return markVideoCompletedService(session.user.id, youtubeStringId);
}

export async function claimDailyTaskRewardAction(
  progressId: number
): Promise<ClaimDailyTaskResult> {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false, error: "Chưa đăng nhập" };
  }

  return claimDailyTaskRewardService(session.user.id, progressId);
}

export async function getFreshUserStatsAction() {
  const session = await auth();
  if (!session?.user?.id) {
    return null;
  }

  return getFreshUserStatsService(session.user.id);
}
