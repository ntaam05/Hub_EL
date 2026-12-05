"use server";

import { auth } from "@/lib/auth";
import { syncStudyTimeService } from "@/services/stats.service";

export async function syncStudyTimeAction(secondsWatched: number) {
  const session = await auth();
  if (!session?.user?.id) {
    return { success: false, message: "Chưa đăng nhập" };
  }

  return syncStudyTimeService(session.user.id, secondsWatched);
}
