export interface GradableQuestion {
  id: number;
  correctIndex: number;
  optionsCount: number;
  topicId?: number | null;
  difficulty?: number | null;
}

export interface SubmittedAnswer {
  questionId: unknown;
  selectedIndex: unknown;
}

export interface GradedQuestion {
  questionId: number;
  topicId: number | null;
  difficulty: number | null;
  selectedIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
}

export interface GradingResult {
  results: GradedQuestion[];
  correctCount: number;
  totalQuestions: number;
  scorePercent: number;
  ignoredAnswers: number;
}

const isValidIndex = (value: unknown, optionsCount: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value < optionsCount;

export function gradeAnswers(questions: GradableQuestion[], answers: SubmittedAnswer[] | unknown): GradingResult {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const chosen = new Map<number, number | null>();
  let ignoredAnswers = 0;

  for (const a of Array.isArray(answers) ? answers : []) {
    const qid = typeof a?.questionId === "number" ? a.questionId : Number(a?.questionId);
    const question = Number.isInteger(qid) ? byId.get(qid) : undefined;
    if (!question || chosen.has(qid)) {
      ignoredAnswers++;
      continue;
    }
    const valid = isValidIndex(a.selectedIndex, question.optionsCount);
    if (!valid && a.selectedIndex !== null && a.selectedIndex !== undefined) ignoredAnswers++;
    chosen.set(qid, valid ? (a.selectedIndex as number) : null);
  }

  const results: GradedQuestion[] = questions.map((q) => {
    const selectedIndex = chosen.get(q.id) ?? null;
    return {
      questionId: q.id,
      topicId: q.topicId ?? null,
      difficulty: q.difficulty ?? null,
      selectedIndex,
      correctIndex: q.correctIndex,
      isCorrect: selectedIndex !== null && selectedIndex === q.correctIndex,
    };
  });

  const correctCount = results.filter((r) => r.isCorrect).length;
  const totalQuestions = questions.length;
  const scorePercent = totalQuestions === 0 ? 0 : Math.round((correctCount / totalQuestions) * 10000) / 100;

  return { results, correctCount, totalQuestions, scorePercent, ignoredAnswers };
}

export function groupResultsByTopic(results: GradedQuestion[]): Map<number, GradedQuestion[]> {
  const map = new Map<number, GradedQuestion[]>();
  for (const r of results) {
    if (r.topicId === null) continue;
    const list = map.get(r.topicId) ?? [];
    list.push(r);
    map.set(r.topicId, list);
  }
  return map;
}
