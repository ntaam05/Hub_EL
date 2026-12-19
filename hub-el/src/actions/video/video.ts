"use server";

import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  checkEducationalVideoService,
  getPlaylistItemsService,
  getRecommendedDashboardVideosService,
  getRelatedVideosService,
  getSearchSuggestionsService,
  searchAdvancedService,
  validateSearchQueryService,
} from "@/services/video-actions.service";
import type { SearchRequest } from "@/types/video/video";

export async function searchAdvancedAction(request: SearchRequest, pageToken?: string) {
  return searchAdvancedService(request, pageToken);
}

export async function getRelatedVideosAction(videoId: string) {
  return getRelatedVideosService(videoId);
}

export async function getPlaylistItemsAction(playlistId: string, pageToken?: string) {
  return getPlaylistItemsService(playlistId, pageToken);
}

export async function checkEducationalVideoAction(
  title: string,
  channelName: string,
  videoId?: string,
  userId?: string
) {
  const hasMetadataToCheck =
    (typeof title === "string" && title.trim().length > 0) ||
    (typeof channelName === "string" && channelName.trim().length > 0);

  if (hasMetadataToCheck) {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return {
        success: false as const,
        isEducational: false,
        reason: guard.error,
      };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return {
        success: false as const,
        isEducational: false,
        reason: match.error,
      };
    }
    return checkEducationalVideoService(title, channelName, videoId, guard.userId);
  }

  return checkEducationalVideoService("", "", videoId, undefined);
}

export async function validateSearchQueryAction(query: string, userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    if (userId) {
      return { isValid: false, reason: guard.error };
    }
    return validateSearchQueryService(query, undefined);
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { isValid: false, reason: match.error };
  }

  return validateSearchQueryService(query, guard.userId);
}

export async function getRecommendedDashboardVideosAction(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false as const, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false as const, code: match.code, error: match.error };
  }

  return getRecommendedDashboardVideosService(guard.userId);
}

export async function getSearchSuggestionsAction(userId?: string, query: string = "") {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    if (userId) {
      return { success: false, history: [], suggestions: [], error: guard.error };
    }
    return getSearchSuggestionsService(undefined, query);
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, history: [], suggestions: [], error: match.error };
  }

  return getSearchSuggestionsService(guard.userId, query);
}
