export const USER_SYNC_EVENTS = {
  STATS: "updateUserStats",
  PROFILE: "updateUserProfile",
  INVENTORY: "hubel:inventoryUpdated",
  QUIZ_COMPLETED: "quizCompleted",
  CHECK_ACHIEVEMENTS: "checkAchievements",
} as const;

export interface UserStatsUpdateDetail {
  xpDelta?: number;
  coinsDelta?: number;
  energyCost?: number;
  energyDelta?: number;
  premiumCoinsDelta?: number;
  isPro?: boolean;
  fromAchievementToast?: boolean;
}

export interface AuthoritativeUserStatsPatch {
  xp?: number;
  level?: number;
  freeCoins?: number;
  premiumCoins?: number;
  aiTokens?: number;
  stardust?: number;
  pitySR?: number;
  pitySSR?: number;
  pityUR?: number;
  currentStreak?: number;
  highestStreak?: number;
  streakFreezes?: number;
  lastStudyDate?: Date | string | null;
  lastDailyCoinGrant?: Date | string | null;
  isPro?: boolean;
  name?: string | null;
  fullName?: string | null;
  image?: string | null;
}

export interface InventorySyncDetail {
  source: "gacha" | "exchange" | "wiki-study" | "gift";
  cardId?: number;
  cardIds?: number[];
  awakenedStars?: number;
  isNew?: boolean;
}

export interface DispatchAuthoritativeUserSyncOptions {
  profile?: AuthoritativeUserStatsPatch | null;
  statsDelta?: UserStatsUpdateDetail | null;
  refreshInventory?: boolean;
  inventoryDetail?: InventorySyncDetail;
  triggerAchievementsCheck?: boolean;
  quizCompleted?: boolean;
}

function cleanDefinedEntries(
  obj?: Record<string, unknown> | null
): Record<string, unknown> {
  if (!obj || typeof obj !== "object") return {};
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function hasMeaningfulStatsDelta(detail?: UserStatsUpdateDetail | null): boolean {
  if (!detail || typeof detail !== "object") return false;
  return (
    (typeof detail.xpDelta === "number" && detail.xpDelta !== 0) ||
    (typeof detail.coinsDelta === "number" && detail.coinsDelta !== 0) ||
    (typeof detail.energyCost === "number" && detail.energyCost !== 0) ||
    (typeof detail.energyDelta === "number" && detail.energyDelta !== 0) ||
    (typeof detail.premiumCoinsDelta === "number" && detail.premiumCoinsDelta !== 0) ||
    detail.isPro !== undefined
  );
}

/**
 * Dispatches authoritative user stats/profile updates without double-applying deltas.
 * When `profile` is present with at least one defined field, only `updateUserProfile` is
 * dispatched (never paired with `updateUserStats` for the same mutation).
 */
export function dispatchAuthoritativeUserSync(
  options: DispatchAuthoritativeUserSyncOptions
): void {
  if (typeof window === "undefined") return;

  const cleanedProfile = cleanDefinedEntries(
    options.profile as Record<string, unknown> | null | undefined
  );

  if (Object.keys(cleanedProfile).length > 0) {
    window.dispatchEvent(
      new CustomEvent(USER_SYNC_EVENTS.PROFILE, { detail: cleanedProfile })
    );
  } else if (hasMeaningfulStatsDelta(options.statsDelta)) {
    window.dispatchEvent(
      new CustomEvent(USER_SYNC_EVENTS.STATS, { detail: options.statsDelta })
    );
  }

  if (options.refreshInventory) {
    window.dispatchEvent(
      new CustomEvent(USER_SYNC_EVENTS.INVENTORY, {
        detail: options.inventoryDetail || { source: "gacha" },
      })
    );
  }

  if (options.quizCompleted) {
    window.dispatchEvent(new Event(USER_SYNC_EVENTS.QUIZ_COMPLETED));
  }

  if (options.triggerAchievementsCheck) {
    window.dispatchEvent(new Event(USER_SYNC_EVENTS.CHECK_ACHIEVEMENTS));
  }
}

/**
 * Applies an incremental `updateUserStats` event payload onto a user object,
 * matching Header, Sidebar, and StatsModal with the same XP/level/currency/energy contract.
 */
export function applyUserStatsUpdate<T extends Record<string, any>>(
  baseUser: T,
  detail?: UserStatsUpdateDetail | null
): T {
  const {
    xpDelta = 0,
    coinsDelta = 0,
    energyCost = 0,
    energyDelta = 0,
    premiumCoinsDelta = 0,
    isPro,
  } = detail || {};

  let newXp = (baseUser.xp || 0) + xpDelta;
  let newLevel = baseUser.level || 1;
  let reqXp = Math.floor(500 + Math.pow(newLevel, 2) * 20);

  while (newXp >= reqXp) {
    newXp -= reqXp;
    newLevel += 1;
    reqXp = Math.floor(500 + Math.pow(newLevel, 2) * 20);
  }

  const finalEnergyDelta = energyDelta !== 0 ? energyDelta : -energyCost;

  return {
    ...baseUser,
    xp: newXp,
    level: newLevel,
    freeCoins: Math.max(0, (baseUser.freeCoins || 0) + coinsDelta),
    premiumCoins: Math.max(0, (baseUser.premiumCoins || 0) + premiumCoinsDelta),
    aiTokens: Math.max(0, (baseUser.aiTokens || 0) + finalEnergyDelta),
    ...(isPro !== undefined ? { isPro } : {}),
  };
}

/**
 * Applies an authoritative `updateUserProfile` event payload onto a user object,
 * ignoring `undefined` keys so missing optional fields do not overwrite existing values.
 */
export function applyUserProfileUpdate<T extends Record<string, any>>(
  baseUser: T,
  detail?: Record<string, unknown> | null
): T {
  const cleaned = cleanDefinedEntries(detail);
  if (Object.keys(cleaned).length === 0) return baseUser;
  return {
    ...baseUser,
    ...cleaned,
  };
}

export interface QuizAccuracyResult {
  totalQuestions: number;
  correctQuestions: number;
  accuracy: number;
}

/**
 * Computes quiz accuracy matching backend `UserStats.totalQuizAttempts` (counted per question, not x5).
 */
export function computeQuizAccuracyStats(
  recentQuizzes?: Array<{ totalQuizzes?: number; correctCount?: number }> | null,
  stats?: { correctQuizAnswers?: number; totalQuizAttempts?: number } | null
): QuizAccuracyResult {
  let totalQuestions = 0;
  let correctQuestions = 0;

  if (recentQuizzes && recentQuizzes.length > 0) {
    totalQuestions = recentQuizzes.reduce((sum, q) => sum + (q.totalQuizzes || 0), 0);
    correctQuestions = recentQuizzes.reduce((sum, q) => sum + (q.correctCount || 0), 0);
  } else {
    correctQuestions = stats?.correctQuizAnswers || 0;
    const attempts = stats?.totalQuizAttempts || 0;
    totalQuestions = attempts > 0 ? Math.max(correctQuestions, attempts) : correctQuestions;
  }

  const accuracy =
    totalQuestions > 0
      ? Math.min(100, Math.max(0, Math.round((correctQuestions / totalQuestions) * 100)))
      : 0;

  return { totalQuestions, correctQuestions, accuracy };
}
