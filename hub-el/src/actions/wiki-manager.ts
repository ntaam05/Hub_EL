// src/actions/wiki-manager.ts
"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import { getWikiManagementService } from "@/services/wiki.service";

export async function getWikiManagementData(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error };
  }

  return await getWikiManagementService(guard.userId);
}
