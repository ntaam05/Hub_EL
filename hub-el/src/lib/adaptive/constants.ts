export const MASTERY_STATUS = {
  NEW: "NEW",
  WEAK: "WEAK",
  LEARNING: "LEARNING",
  MASTERED: "MASTERED",
} as const;

export type MasteryStatus = (typeof MASTERY_STATUS)[keyof typeof MASTERY_STATUS];

export const LEARNING_SOURCE = {
  VIDEO_QUIZ: "VIDEO_QUIZ",
  WIKI_QUIZ: "WIKI_QUIZ",
  PRACTICE: "PRACTICE",
  OFFLINE: "OFFLINE",
} as const;

export type LearningSource = (typeof LEARNING_SOURCE)[keyof typeof LEARNING_SOURCE];

export const DIFFICULTY = {
  MIN: 1,
  MAX: 5,
  DEFAULT: 2,
} as const;

export const ADAPTIVE_CONFIG = {
  initialScore: 50,
  learningRate: 0.25,
  difficultyWeights: { 1: 0.6, 2: 0.8, 3: 1.0, 4: 1.2, 5: 1.4 } as Record<number, number>,
  minAttemptsForStatus: 3,
  masteredScore: 80,
  masteredMinAttempts: 5,
  masteredMinSessions: 2,
  weakScore: 60,
  weakConsecutiveWrong: 3,
  minScore: 0,
  maxScore: 100,
} as const;

export const FALLBACK_TOPIC_PREFIX = "Tổng quan";

export const TOPIC_MAX_LENGTH = 150;
