import { createHmac, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { gradeAnswers, LEARNING_SOURCE, type GradableQuestion } from "@/lib/adaptive";
import { recordLearningEvents, type TopicSessionChange } from "./mastery.service";
import { pickTargetTopics } from "./recommendation.service";

export const PRACTICE_SIZE = { MIN: 3, MAX: 20, DEFAULT: 10 } as const;
const NEW_RATIO = 0.7;
const POOL_LIMIT = 400;
const MAX_TOPICS = 5;
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;
export const OFFLINE_PACK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CLOCK_SKEW_MS = 5 * 60 * 1000;
const RECEIPT_PREFIX = "practice:";
const RECEIPT_TYPE = "PRACTICE_SUBMIT";
const PENDING = "PENDING";

export type PracticeErrorCode =
  | "NO_TOPICS"
  | "NO_QUESTIONS"
  | "INVALID_TOKEN"
  | "TOKEN_EXPIRED"
  | "IN_PROGRESS"
  | "CONFIG_ERROR"
  | "INVALID_TIME";

export class PracticeError extends Error {
  constructor(public code: PracticeErrorCode, message: string) {
    super(message);
  }
}

export interface PracticeQuestion {
  questionId: number;
  questionText: string;
  options: string[];
  topicId: number | null;
  topicName: string | null;
  difficulty: number;
}

export interface PracticeSet {
  practiceToken: string;
  expiresAt: string;
  topics: { topicId: number; name: string }[];
  questions: PracticeQuestion[];
  composition: { fresh: number; previouslyWrong: number; review: number };
}

export interface PracticeResultItem {
  questionId: number;
  questionText: string;
  options: string[];
  topicName: string | null;
  selectedIndex: number | null;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string | null;
}

export interface PracticeResult {
  sessionId: string;
  correctCount: number;
  totalQuestions: number;
  scorePercent: number;
  results: PracticeResultItem[];
  changes: (TopicSessionChange & { name: string })[];
  alreadySubmitted: boolean;
}

export interface OfflinePracticeQuestion extends PracticeQuestion {
  correctIndex: number;
  explanation: string | null;
}

export interface OfflinePracticePack {
  packId: string;
  packToken: string;
  issuedAt: string;
  expiresAt: string;
  topics: { topicId: number; name: string }[];
  questions: OfflinePracticeQuestion[];
  composition: PracticeSet["composition"];
}

export interface OfflineSubmitOptions {
  completedAt: Date;
  now?: number;
}

interface TokenPayload {
  v: 1;
  u: string;
  q: number[];
  n: string;
  e: number;
  m?: "offline";
  i?: number;
}

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value) throw new PracticeError("CONFIG_ERROR", "Máy chủ chưa cấu hình AUTH_SECRET.");
  return value;
}

function sign(body: string): string {
  return createHmac("sha256", secret()).update(`practice.${body}`).digest("base64url");
}

export function encodePracticeToken(payload: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function decodePracticeToken(token: unknown, userId: string, now = Date.now()): TokenPayload {
  if (typeof token !== "string" || token.length > 4000) throw new PracticeError("INVALID_TOKEN", "Phiên luyện tập không hợp lệ.");
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) throw new PracticeError("INVALID_TOKEN", "Phiên luyện tập không hợp lệ.");
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new PracticeError("INVALID_TOKEN", "Phiên luyện tập không hợp lệ.");
  let payload: TokenPayload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    throw new PracticeError("INVALID_TOKEN", "Phiên luyện tập không hợp lệ.");
  }
  if (payload.v !== 1 || payload.u !== userId || !Array.isArray(payload.q) || typeof payload.n !== "string") {
    throw new PracticeError("INVALID_TOKEN", "Phiên luyện tập không hợp lệ.");
  }
  if (typeof payload.e !== "number" || payload.e < now) throw new PracticeError("TOKEN_EXPIRED", "Phiên luyện tập đã hết hạn. Hãy tạo bài mới.");
  return payload;
}

function parseOptions(json: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) && parsed.length >= 2 && parsed.every((o) => typeof o === "string") ? (parsed as string[]) : null;
  } catch {
    return null;
  }
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function normalizePracticeSize(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return PRACTICE_SIZE.DEFAULT;
  return Math.min(PRACTICE_SIZE.MAX, Math.max(PRACTICE_SIZE.MIN, Math.floor(n)));
}

export function composePractice<T extends { id: number }>(
  fresh: T[],
  wrong: T[],
  review: T[],
  size: number
): { picked: T[]; composition: PracticeSet["composition"] } {
  const wantWrong = Math.min(wrong.length, Math.round(size * (1 - NEW_RATIO)));
  const wantFresh = Math.min(fresh.length, size - wantWrong);
  const picked: T[] = [...fresh.slice(0, wantFresh), ...wrong.slice(0, wantWrong)];
  const composition = { fresh: wantFresh, previouslyWrong: wantWrong, review: 0 };
  for (const [pool, key] of [
    [fresh.slice(wantFresh), "fresh"],
    [wrong.slice(wantWrong), "previouslyWrong"],
    [review, "review"],
  ] as const) {
    for (const item of pool) {
      if (picked.length >= size) break;
      picked.push(item);
      composition[key]++;
    }
  }
  return { picked, composition };
}

async function selectPracticeQuestions(userId: string, input: { topicIds?: unknown; size?: unknown }) {
  const size = normalizePracticeSize(input.size ?? PRACTICE_SIZE.DEFAULT);
  const requested = Array.isArray(input.topicIds)
    ? [...new Set(input.topicIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_TOPICS)
    : [];

  const topics =
    requested.length > 0
      ? await prisma.knowledgeTopic.findMany({ where: { id: { in: requested } }, select: { id: true, name: true } })
      : (await pickTargetTopics(userId)).map((t) => ({ id: t.topicId, name: t.topic.name }));
  if (topics.length === 0) throw new PracticeError("NO_TOPICS", "Chưa có chủ đề cần luyện. Hãy làm thêm vài bài quiz.");

  const topicIds = topics.map((t) => t.id);
  const pool = await prisma.questionBankItem.findMany({
    where: { topicId: { in: topicIds } },
    select: { id: true, topicId: true, difficulty: true, questionText: true, optionsJson: true, correctIndex: true, explanation: true },
    orderBy: { id: "desc" },
    take: POOL_LIMIT,
  });
  const usable = pool
    .map((q) => ({ ...q, options: parseOptions(q.optionsJson) }))
    .filter((q): q is typeof q & { options: string[] } => q.options !== null);
  if (usable.length === 0) throw new PracticeError("NO_QUESTIONS", "Chưa có câu hỏi cho chủ đề này. Hãy làm quiz video để hệ thống tạo câu hỏi.");

  const events = await prisma.learningEvent.findMany({
    where: { userId, questionId: { in: usable.map((q) => q.id) } },
    select: { questionId: true, isCorrect: true, answeredAt: true },
    orderBy: [{ answeredAt: "desc" }, { id: "desc" }],
  });
  const latest = new Map<number, { isCorrect: boolean; at: Date }>();
  for (const e of events) if (e.questionId !== null && !latest.has(e.questionId)) latest.set(e.questionId, { isCorrect: e.isCorrect, at: e.answeredAt });

  const fresh = shuffle(usable.filter((q) => !latest.has(q.id)));
  const wrong = shuffle(usable.filter((q) => latest.get(q.id)?.isCorrect === false));
  const review = usable
    .filter((q) => latest.get(q.id)?.isCorrect === true)
    .sort((a, b) => (latest.get(a.id)!.at.getTime() - latest.get(b.id)!.at.getTime()));
  const { picked, composition } = composePractice(fresh, wrong, review, size);
  const ordered = shuffle(picked);
  const topicName = new Map(topics.map((t) => [t.id, t.name]));
  const questions = ordered.map((q) => ({
    questionId: q.id,
    questionText: q.questionText,
    options: q.options,
    topicId: q.topicId,
    topicName: q.topicId !== null ? topicName.get(q.topicId) ?? null : null,
    difficulty: q.difficulty,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
  }));
  return { topics: topics.map((t) => ({ topicId: t.id, name: t.name })), questions, composition };
}

export async function createPractice(userId: string, input: { topicIds?: unknown; size?: unknown } = {}): Promise<PracticeSet> {
  const { topics, questions, composition } = await selectPracticeQuestions(userId, input);
  const expiresAt = Date.now() + TOKEN_TTL_MS;
  const practiceToken = encodePracticeToken({ v: 1, u: userId, q: questions.map((q) => q.questionId), n: randomBytes(16).toString("base64url"), e: expiresAt });
  return {
    practiceToken,
    expiresAt: new Date(expiresAt).toISOString(),
    topics,
    questions: questions.map((q) => ({
      questionId: q.questionId,
      questionText: q.questionText,
      options: q.options,
      topicId: q.topicId,
      topicName: q.topicName,
      difficulty: q.difficulty,
    })),
    composition,
  };
}

export async function createOfflinePracticePack(
  userId: string,
  input: { topicIds?: unknown; size?: unknown } = {},
  now = Date.now()
): Promise<OfflinePracticePack> {
  const { topics, questions, composition } = await selectPracticeQuestions(userId, input);
  const packId = randomBytes(16).toString("base64url");
  const expiresAt = now + OFFLINE_PACK_TTL_MS;
  const packToken = encodePracticeToken({ v: 1, u: userId, q: questions.map((q) => q.questionId), n: packId, e: expiresAt, m: "offline", i: now });
  return {
    packId,
    packToken,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
    topics,
    questions,
    composition,
  };
}

async function readReceipt(clientOpId: string, userId: string): Promise<PracticeResult | null> {
  const receipt = await prisma.syncReceipt.findUnique({ where: { clientOpId } });
  if (!receipt || receipt.userId !== userId) throw new PracticeError("INVALID_TOKEN", "Phiên luyện tập không hợp lệ.");
  if (!receipt.resultJson || receipt.resultJson === PENDING) return null;
  return { ...(JSON.parse(receipt.resultJson) as PracticeResult), alreadySubmitted: true };
}

function decodeForSubmit(token: unknown, userId: string, offline?: OfflineSubmitOptions): { payload: TokenPayload; answeredAt: Date } {
  if (!offline) {
    const payload = decodePracticeToken(token, userId);
    if (payload.m === "offline") throw new PracticeError("INVALID_TOKEN", "Gói luyện tập offline chỉ được nộp qua đồng bộ.");
    return { payload, answeredAt: new Date() };
  }
  const completedAt = offline.completedAt.getTime();
  const now = offline.now ?? Date.now();
  if (!Number.isFinite(completedAt)) throw new PracticeError("INVALID_TIME", "Thời điểm làm bài không hợp lệ.");
  const payload = decodePracticeToken(token, userId, completedAt - CLOCK_SKEW_MS);
  if (payload.m !== "offline" || typeof payload.i !== "number") throw new PracticeError("INVALID_TOKEN", "Không phải gói luyện tập offline.");
  if (completedAt > now + CLOCK_SKEW_MS || completedAt < payload.i - CLOCK_SKEW_MS) {
    throw new PracticeError("INVALID_TIME", "Thời điểm làm bài không hợp lệ.");
  }
  return { payload, answeredAt: new Date(Math.min(completedAt, now)) };
}

export async function submitPractice(userId: string, token: unknown, answers: unknown, offline?: OfflineSubmitOptions): Promise<PracticeResult> {
  const { payload, answeredAt } = decodeForSubmit(token, userId, offline);
  const clientOpId = `${RECEIPT_PREFIX}${payload.n}`;

  try {
    await prisma.syncReceipt.create({ data: { clientOpId, userId, opType: RECEIPT_TYPE, resultJson: PENDING } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const previous = await readReceipt(clientOpId, userId);
      if (previous) return previous;
      throw new PracticeError("IN_PROGRESS", "Bài luyện tập đang được chấm. Vui lòng đợi.");
    }
    throw error;
  }

  let recorded = false;
  try {
    const ids = [...new Set(payload.q.filter((n) => Number.isInteger(n)))];
    const rows = await prisma.questionBankItem.findMany({
      where: { id: { in: ids } },
      select: { id: true, topicId: true, difficulty: true, questionText: true, optionsJson: true, correctIndex: true, explanation: true, topic: { select: { name: true } } },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ordered = ids.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
    const optionsOf = new Map(ordered.map((r) => [r.id, parseOptions(r.optionsJson) ?? []]));
    const questions: GradableQuestion[] = ordered.map((r) => ({
      id: r.id,
      correctIndex: r.correctIndex,
      optionsCount: Math.max(2, optionsOf.get(r.id)!.length),
      topicId: r.topicId,
      difficulty: r.difficulty,
    }));
    const grading = gradeAnswers(questions, answers);
    const sessionId = `pr-${payload.n}`;
    const learning = grading.results
      .filter((r) => r.topicId !== null)
      .map((r) => ({ topicId: r.topicId as number, questionId: r.questionId, difficulty: r.difficulty, isCorrect: r.isCorrect, answeredAt }));
    const changes = learning.length
      ? await recordLearningEvents({ userId, sessionId, source: LEARNING_SOURCE.PRACTICE, answers: learning })
      : [];
    recorded = true;
    const topicNames = new Map(ordered.filter((r) => r.topicId !== null).map((r) => [r.topicId as number, r.topic?.name ?? ""]));

    const result: PracticeResult = {
      sessionId,
      correctCount: grading.correctCount,
      totalQuestions: grading.totalQuestions,
      scorePercent: grading.scorePercent,
      results: grading.results.map((g) => {
        const row = byId.get(g.questionId)!;
        return {
          questionId: g.questionId,
          questionText: row.questionText,
          options: optionsOf.get(g.questionId) ?? [],
          topicName: row.topic?.name ?? null,
          selectedIndex: g.selectedIndex,
          correctIndex: g.correctIndex,
          isCorrect: g.isCorrect,
          explanation: row.explanation,
        };
      }),
      changes: changes.map((c) => ({ ...c, name: topicNames.get(c.topicId) ?? "" })),
      alreadySubmitted: false,
    };
    await prisma.syncReceipt.update({ where: { clientOpId }, data: { resultJson: JSON.stringify(result) } });
    return result;
  } catch (error) {
    if (!recorded) await prisma.syncReceipt.delete({ where: { clientOpId } }).catch(() => undefined);
    throw error;
  }
}
