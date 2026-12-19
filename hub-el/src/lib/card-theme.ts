export type CardRarity = "MR" | "LR" | "UR" | "SSR" | "SR" | "R" | "N";

export const RARITY_ORDER: readonly CardRarity[] = [
  "MR",
  "LR",
  "UR",
  "SSR",
  "SR",
  "R",
  "N",
] as const;

export const RARITY_WEIGHT: Record<CardRarity, number> = {
  MR: 7,
  LR: 6,
  UR: 5,
  SSR: 4,
  SR: 3,
  R: 2,
  N: 1,
};

export interface CardRarityToken {
  key: CardRarity;
  hex: string;
  textClass: string;
  cardTitleAccentClass: string;
  borderClass: string;
  softBorderClass: string;
  surfaceBgClass: string;
  cardGradientClass: string;
  badgeClass: string;
  barClass: string;
  awakenedStarClass: string;
  nextRarityStarClass: string;
}

export const CARD_RARITY_TOKENS: Record<CardRarity, CardRarityToken> = {
  MR: {
    key: "MR",
    hex: "#ec4899",
    textClass:
      "text-transparent bg-clip-text bg-gradient-to-r from-red-500 via-yellow-400 to-purple-500",
    cardTitleAccentClass:
      "text-transparent bg-clip-text bg-gradient-to-br from-red-500 via-yellow-400 to-purple-500",
    borderClass: "border-pink-500",
    softBorderClass: "border-pink-500/30",
    surfaceBgClass: "bg-gradient-to-br from-pink-400 via-rose-500 to-fuchsia-500",
    cardGradientClass: "from-pink-400 to-fuchsia-500",
    badgeClass: "bg-gradient-to-r from-pink-500 via-rose-500 to-purple-500 text-white",
    barClass: "bg-pink-500",
    awakenedStarClass: "text-pink-500 drop-shadow-[0_0_50px_rgba(236,72,153,1)]",
    nextRarityStarClass: "text-pink-500 drop-shadow-[0_0_30px_rgba(236,72,153,1)]",
  },
  LR: {
    key: "LR",
    hex: "#2dd4bf",
    textClass: "text-teal-600 dark:text-teal-400",
    cardTitleAccentClass: "text-teal-500",
    borderClass: "border-teal-400",
    softBorderClass: "border-teal-400/30",
    surfaceBgClass: "bg-teal-500/20",
    cardGradientClass:
      "from-emerald-300 to-teal-400 dark:from-emerald-700 dark:to-cyan-900",
    badgeClass: "bg-teal-500 text-white",
    barClass: "bg-teal-500",
    awakenedStarClass: "text-pink-500 drop-shadow-[0_0_40px_rgba(236,72,153,1)]",
    nextRarityStarClass: "text-pink-500 drop-shadow-[0_0_25px_rgba(236,72,153,1)]",
  },
  UR: {
    key: "UR",
    hex: "#ef4444",
    textClass: "text-red-600 dark:text-red-500",
    cardTitleAccentClass: "text-red-500",
    borderClass: "border-red-400",
    softBorderClass: "border-red-500/30",
    surfaceBgClass: "bg-red-500/20",
    cardGradientClass:
      "from-rose-300 to-red-500 dark:from-rose-700 dark:to-red-900",
    badgeClass: "bg-red-500 text-white",
    barClass: "bg-red-500",
    awakenedStarClass: "text-teal-400 drop-shadow-[0_0_40px_rgba(45,212,191,1)]",
    nextRarityStarClass: "text-teal-400 drop-shadow-[0_0_20px_rgba(45,212,191,1)]",
  },
  SSR: {
    key: "SSR",
    hex: "#eab308",
    textClass: "text-yellow-600 dark:text-yellow-400",
    cardTitleAccentClass: "text-yellow-500",
    borderClass: "border-yellow-400",
    softBorderClass: "border-yellow-500/30",
    surfaceBgClass: "bg-yellow-500/20",
    cardGradientClass:
      "from-amber-300 to-yellow-500 dark:from-amber-600 dark:to-orange-700",
    badgeClass: "bg-yellow-500 text-slate-950",
    barClass: "bg-yellow-500",
    awakenedStarClass: "text-red-500 drop-shadow-[0_0_30px_rgba(239,68,68,1)]",
    nextRarityStarClass: "text-red-500 drop-shadow-[0_0_20px_rgba(239,68,68,1)]",
  },
  SR: {
    key: "SR",
    hex: "#a855f7",
    textClass: "text-purple-600 dark:text-purple-400",
    cardTitleAccentClass: "text-purple-500",
    borderClass: "border-purple-400",
    softBorderClass: "border-purple-400/30",
    surfaceBgClass: "bg-purple-500/20",
    cardGradientClass:
      "from-fuchsia-300 to-purple-400 dark:from-fuchsia-600 dark:to-purple-800",
    badgeClass: "bg-purple-500 text-white",
    barClass: "bg-purple-500",
    awakenedStarClass: "text-yellow-400 drop-shadow-[0_0_25px_rgba(234,179,8,1)]",
    nextRarityStarClass: "text-yellow-500 drop-shadow-[0_0_15px_rgba(234,179,8,1)]",
  },
  R: {
    key: "R",
    hex: "#3b82f6",
    textClass: "text-blue-600 dark:text-blue-400",
    cardTitleAccentClass: "text-blue-500",
    borderClass: "border-blue-400",
    softBorderClass: "border-blue-400/30",
    surfaceBgClass: "bg-blue-500/20",
    cardGradientClass:
      "from-cyan-300 to-blue-400 dark:from-cyan-600 dark:to-blue-800",
    badgeClass: "bg-blue-500 text-white",
    barClass: "bg-blue-500",
    awakenedStarClass: "text-purple-400 drop-shadow-[0_0_20px_rgba(168,85,247,1)]",
    nextRarityStarClass: "text-purple-500 drop-shadow-[0_0_15px_rgba(168,85,247,1)]",
  },
  N: {
    key: "N",
    hex: "#94a3b8",
    textClass: "text-slate-600 dark:text-slate-400",
    cardTitleAccentClass: "text-slate-600 dark:text-slate-400",
    borderClass: "border-slate-400",
    softBorderClass: "border-slate-400/30",
    surfaceBgClass: "bg-slate-500/20",
    cardGradientClass:
      "from-slate-300 to-slate-400 dark:from-slate-600 dark:to-slate-800",
    badgeClass: "bg-slate-500 text-white",
    barClass: "bg-slate-500",
    awakenedStarClass: "text-blue-400 drop-shadow-[0_0_15px_rgba(59,130,246,1)]",
    nextRarityStarClass: "text-blue-500 drop-shadow-[0_0_10px_rgba(59,130,246,1)]",
  },
};

export function normalizeCardRarity(rarity?: string | null): CardRarity {
  const upper = typeof rarity === "string" ? rarity.trim().toUpperCase() : "";
  if (upper in CARD_RARITY_TOKENS) {
    return upper as CardRarity;
  }
  return "N";
}

export function getCardRarityToken(rarity?: string | null): CardRarityToken {
  return CARD_RARITY_TOKENS[normalizeCardRarity(rarity)];
}

export function getCardRarityWeight(rarity?: string | null): number {
  return RARITY_WEIGHT[normalizeCardRarity(rarity)];
}

export const CARD_STATUS_TOKENS = {
  newBanner: {
    container: "bg-green-900/90 border border-green-500",
    text: "text-green-400",
  },
  duplicateBanner: {
    container: "bg-orange-900/90 border border-orange-500",
    text: "text-orange-400",
  },
  newBadge:
    "bg-red-500 text-white border-2 border-white dark:border-slate-800 shadow-[0_0_15px_rgba(239,68,68,0.8)]",
  studiedBadge:
    "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800",
  unstudiedBadge:
    "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700",
} as const;
