// src/actions/stats.ts
"use server";

import { auth } from "@/lib/auth";
import {
  getUserFullStatsService,
  syncStudyTimeService,
  type VideoMetaInput,
} from "@/services/stats.service";

export async function getUserFullStats() {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, message: "Chưa đăng nhập" };
  }

  return getUserFullStatsService(session.user.id);
}

export async function syncStudyTimeAction(
  seconds: number,
  videoId?: string,
  lastWatchedSeconds?: number,
  videoMeta?: VideoMetaInput
) {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false as const, message: "Chưa đăng nhập" };
  }

  return syncStudyTimeService(
    session.user.id,
    seconds,
    videoId,
    lastWatchedSeconds,
    videoMeta
  );
}
