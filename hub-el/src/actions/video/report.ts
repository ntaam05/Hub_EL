"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import { reportVideoService } from "@/services/video-actions.service";

interface ReportData {
  videoId: string;
  title: string;
  channelName: string;
  reason: string;
  userId?: string;
}

export async function reportVideoAction(data: ReportData) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, data.userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error };
  }

  return reportVideoService({
    ...data,
    userId: guard.userId,
  });
}
