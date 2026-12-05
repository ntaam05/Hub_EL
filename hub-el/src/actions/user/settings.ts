// src/actions/user/settings.ts
"use server";

import { revalidatePath } from "next/cache";
import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  updatePersonalProfileService,
  updateAvatarService,
  updatePrivacySettingsService,
  updateNotificationSettingsService,
} from "@/services/settings.service";

export async function updatePersonalProfileAction(
  userId: string,
  data: {
    fullName: string;
    username: string;
    bio: string;
    interests: string[];
    socialLinks: { platform: string; url: string }[];
  }
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  const res = await updatePersonalProfileService(guard.userId, data);
  if (res.success) {
    revalidatePath("/", "layout");
  }
  return res;
}

export async function updateAvatarAction(userId: string, base64Image: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  const res = await updateAvatarService(guard.userId, base64Image);
  if (res.success) {
    revalidatePath("/", "layout");
  }
  return res;
}

export async function updatePrivacyAction(
  userId: string,
  privacyData: Record<string, unknown>
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  const res = await updatePrivacySettingsService(guard.userId, privacyData);
  if (res.success) {
    revalidatePath("/", "layout");
  }
  return res;
}

export async function updateNotificationSettingsAction(
  userId: string,
  notifData: Record<string, unknown>
) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error, message: match.error };
  }

  const res = await updateNotificationSettingsService(guard.userId, notifData);
  if (res.success) {
    revalidatePath("/", "layout");
  }
  return res;
}
