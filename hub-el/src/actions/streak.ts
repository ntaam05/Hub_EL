"use server";

import { requireActiveUserAction } from "@/lib/auth-guard";
import {
  restoreStreakService,
  syncStreakAndWeeklyFreezes,
} from "@/services/streak.service";

export async function getStreakStatusAction() {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, error: guard.error };
  }
  const data = await syncStreakAndWeeklyFreezes(guard.userId);
  if (!data) {
    return { success: false as const, error: "Không tìm thấy người dùng." };
  }
  return { success: true as const, data };
}

export async function restoreStreakAction() {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, error: guard.error };
  }
  return restoreStreakService(guard.userId);
}
