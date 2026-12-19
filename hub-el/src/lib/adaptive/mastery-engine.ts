import { ADAPTIVE_CONFIG, DIFFICULTY, MASTERY_STATUS, type MasteryStatus } from "./constants";

export interface TopicMasteryState {
  masteryScore: number;
  attemptsCount: number;
  correctCount: number;
  sessionsCount: number;
  consecutiveWrong: number;
  lastSessionId: string | null;
  lastPracticedAt: Date | null;
}

export interface AnswerInput {
  isCorrect: boolean;
  difficulty?: number | null;
  sessionId: string;
  answeredAt: Date;
}

export interface LearningEventInput extends AnswerInput {
  topicId: number;
  id?: number;
}

export interface SessionResult {
  scoreBefore: number;
  scoreAfter: number;
  statusBefore: MasteryStatus;
  statusAfter: MasteryStatus;
  state: TopicMasteryState;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function createInitialState(): TopicMasteryState {
  return {
    masteryScore: ADAPTIVE_CONFIG.initialScore,
    attemptsCount: 0,
    correctCount: 0,
    sessionsCount: 0,
    consecutiveWrong: 0,
    lastSessionId: null,
    lastPracticedAt: null,
  };
}

export function normalizeDifficulty(difficulty: unknown): number {
  if (typeof difficulty !== "number" || !Number.isFinite(difficulty)) return DIFFICULTY.DEFAULT;
  return Math.min(DIFFICULTY.MAX, Math.max(DIFFICULTY.MIN, Math.round(difficulty)));
}

export function difficultyWeight(difficulty: unknown): number {
  return ADAPTIVE_CONFIG.difficultyWeights[normalizeDifficulty(difficulty)];
}

export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return ADAPTIVE_CONFIG.minScore;
  return Math.min(ADAPTIVE_CONFIG.maxScore, Math.max(ADAPTIVE_CONFIG.minScore, score));
}

export function correctRate(state: Pick<TopicMasteryState, "attemptsCount" | "correctCount">): number {
  if (state.attemptsCount <= 0) return 0;
  return round2((state.correctCount / state.attemptsCount) * 100);
}

export function classifyMastery(state: TopicMasteryState): MasteryStatus {
  const c = ADAPTIVE_CONFIG;
  if (state.attemptsCount <= 0) return MASTERY_STATUS.NEW;
  if (state.masteryScore < c.weakScore) return MASTERY_STATUS.WEAK;
  if (state.attemptsCount < c.minAttemptsForStatus) return MASTERY_STATUS.NEW;
  if (state.consecutiveWrong >= c.weakConsecutiveWrong) return MASTERY_STATUS.WEAK;
  if (
    state.masteryScore >= c.masteredScore &&
    state.attemptsCount >= c.masteredMinAttempts &&
    state.sessionsCount >= c.masteredMinSessions
  ) {
    return MASTERY_STATUS.MASTERED;
  }
  return MASTERY_STATUS.LEARNING;
}

export function applyAnswer(state: TopicMasteryState, answer: AnswerInput): TopicMasteryState {
  const nextAttempts = state.attemptsCount + 1;
  const nextCorrect = state.correctCount + (answer.isCorrect ? 1 : 0);
  const nextScore = clampScore((nextCorrect / nextAttempts) * 100);
  const isNewSession = answer.sessionId !== state.lastSessionId;

  const lastPracticedAt =
    state.lastPracticedAt && state.lastPracticedAt > answer.answeredAt ? state.lastPracticedAt : answer.answeredAt;

  return {
    masteryScore: round2(nextScore),
    attemptsCount: nextAttempts,
    correctCount: nextCorrect,
    sessionsCount: state.sessionsCount + (isNewSession ? 1 : 0),
    consecutiveWrong: answer.isCorrect ? 0 : state.consecutiveWrong + 1,
    lastSessionId: answer.sessionId,
    lastPracticedAt,
  };
}

export function applySession(state: TopicMasteryState | null, answers: AnswerInput[]): SessionResult {
  const start = state ?? createInitialState();
  const sorted = [...answers].sort((a, b) => a.answeredAt.getTime() - b.answeredAt.getTime());
  if (sorted.length === 0) {
    return {
      scoreBefore: start.masteryScore,
      scoreAfter: start.masteryScore,
      statusBefore: classifyMastery(start),
      statusAfter: classifyMastery(start),
      state: start,
    };
  }
  const endCumulative = sorted.reduce(applyAnswer, start);
  // Đánh giá lại điểm thành thạo (%) trực tiếp theo kết quả của phiên vừa làm
  const sessionCorrect = sorted.filter((a) => a.isCorrect).length;
  const sessionScore = round2(clampScore((sessionCorrect / sorted.length) * 100));
  const end: TopicMasteryState = {
    ...endCumulative,
    masteryScore: sessionScore,
  };
  return {
    scoreBefore: start.masteryScore,
    scoreAfter: end.masteryScore,
    statusBefore: classifyMastery(start),
    statusAfter: classifyMastery(end),
    state: end,
  };
}

export function recomputeFromEvents(events: LearningEventInput[]): Map<number, TopicMasteryState> {
  const sorted = [...events].sort(
    (a, b) => a.answeredAt.getTime() - b.answeredAt.getTime() || (a.id ?? 0) - (b.id ?? 0)
  );
  const result = new Map<number, TopicMasteryState>();
  for (const ev of sorted) {
    result.set(ev.topicId, applyAnswer(result.get(ev.topicId) ?? createInitialState(), ev));
  }
  return result;
}
