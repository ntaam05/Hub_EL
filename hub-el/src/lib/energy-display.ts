export interface HeaderUserInput {
  level?: number | null;
  xp?: number | null;
  currentStreak?: number | null;
  streakFreezes?: number | null;
  aiTokens?: number | null;
  isPro?: boolean | null;
  lastStudyDate?: Date | string | null;
  lastDailyCoinGrant?: Date | string | null;
}

export interface HeaderDisplayMetrics {
  displayLevel: number;
  displayXp: number;
  reqXp: number;
  displayStreak: number;
  displayEnergy: number;
  maxEnergy: number;
  isStudiedToday: boolean;
  xpPercentage: number;
}

function getVnUtcDayMs(dateInput: Date | string): number | null {
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) return null;
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(parsed);
  const [y, m, d] = formatted.split("-").map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d);
}

/**
 * Computes Web header display metrics matching server Asia/Ho_Chi_Minh rules.
 * Never refills energy just because `aiTokens === 0`; only projects daily refill
 * when a new VN calendar day has started since the last grant/study date.
 */
export function computeHeaderDisplayMetrics(
  user: HeaderUserInput | null | undefined,
  simulatedStreak: number | null = null,
  now: Date = new Date()
): HeaderDisplayMetrics {
  let displayLevel = user?.level || 1;
  let displayXp = user?.xp || 0;
  let reqXp = Math.floor(500 + Math.pow(displayLevel, 2) * 20);
  let displayStreak = simulatedStreak !== null ? simulatedStreak : (user?.currentStreak || 0);
  let displayEnergy = user?.aiTokens || 0;
  let maxEnergy = 50;
  let isStudiedToday = simulatedStreak !== null;

  if (user) {
    while (displayXp >= reqXp) {
      displayXp -= reqXp;
      displayLevel += 1;
      reqXp = Math.floor(500 + Math.pow(displayLevel, 2) * 20);
    }

    const todayVnMs = getVnUtcDayMs(now);

    if (user.lastStudyDate && todayVnMs !== null) {
      const lastStudyVnMs = getVnUtcDayMs(user.lastStudyDate);
      if (lastStudyVnMs !== null) {
        const studyDiffDays = Math.floor((todayVnMs - lastStudyVnMs) / (1000 * 60 * 60 * 24));
        if (simulatedStreak === null) isStudiedToday = studyDiffDays === 0;
        if (
          studyDiffDays > 1 &&
          displayStreak > 0 &&
          (user.streakFreezes || 0) === 0 &&
          simulatedStreak === null
        ) {
          displayStreak = 0;
        }
      }
    }

    const baseCap = 50 + (displayLevel - 1) * 5;
    maxEnergy = user.isPro ? baseCap + 50 : baseCap;

    const lastRefillStamp = user.lastDailyCoinGrant ?? user.lastStudyDate;
    if (lastRefillStamp && todayVnMs !== null) {
      const lastRefillVnMs = getVnUtcDayMs(lastRefillStamp);
      if (lastRefillVnMs !== null) {
        const refillDiffDays = Math.floor((todayVnMs - lastRefillVnMs) / (1000 * 60 * 60 * 24));
        if (refillDiffDays > 0) {
          displayEnergy = Math.max(displayEnergy, maxEnergy);
        }
      }
    } else if (!lastRefillStamp) {
      displayEnergy = Math.max(displayEnergy, maxEnergy);
    }
  }

  const xpPercentage = user ? Math.min(100, Math.max(0, (displayXp / reqXp) * 100)) : 0;

  return {
    displayLevel,
    displayXp,
    reqXp,
    displayStreak,
    displayEnergy,
    maxEnergy,
    isStudiedToday,
    xpPercentage,
  };
}
