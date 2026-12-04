import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/lib/jwt';
import { MASTERY_STATUS, LEARNING_SOURCE } from '../src/lib/adaptive';
import {
  recordLearningEvents,
  recordLearningEventsSafely,
  recomputeUserMastery,
} from '../src/services/adaptive/mastery.service';
import { GET as getOverview } from '../src/app/api/v1/adaptive/overview/route';
import { GET as getTopics } from '../src/app/api/v1/adaptive/topics/route';
import { GET as getHistory } from '../src/app/api/v1/adaptive/topics/[topicId]/history/route';
import { GET as getPing, HEAD as headPing } from '../src/app/api/v1/ping/route';

let passCount = 0;
let failCount = 0;
function assert(condition: boolean, testName: string, detail = '') {
  if (condition) {
    console.log(`✅ [PASS] ${testName} ${detail}`);
    passCount++;
  } else {
    console.error(`❌ [FAIL] ${testName} ${detail}`);
    failCount++;
  }
}
const section = (t: string) => console.log(`\n--- ${t} ---`);

const marker = `Abe${Date.now()}`;
const slugMarker = marker.toLowerCase();
const BASE = 'http://localhost/api/v1';

interface TopicItem { topicId: number; name: string; status: string; masteryScore: number; correctRate: number }
interface Change { topicId: number; delta: number; scoreBefore: number; scoreAfter: number }
interface Overview {
  totals: { topics: number; attempts: number; correct: number; correctRate: number; averageMastery: number | null };
  statusCounts: Record<string, number>;
  weakest: TopicItem[];
  strongest: TopicItem[];
  lastSession: { sessionId: string; changes: Change[] } | null;
}
interface TopicList { items: TopicItem[]; pagination: { page: number; limit: number; total: number; totalPages: number } }
interface History {
  topic: { name: string };
  current: TopicItem | null;
  history: { attempt: number; scoreBefore: number; scoreAfter: number; status: string }[];
}
interface Ping { status: string; serverTime: string }
type Json<T> = { success: boolean; data: T; error?: { code: string; message: string } };
type Handler = (req: Request, ctx: never) => Response | Promise<Response>;

async function call<T = unknown>(handler: Handler, path: string, token?: string, ctx?: unknown) {
  const req = new Request(`${BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const res = await handler(req, ctx as never);
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : null) as Json<T>, headers: res.headers };
}
const historyCtx = (topicId: string) => ({ params: Promise.resolve({ topicId }) });

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE BACKEND TESTS (service + API)');
  console.log('==================================================');

  const realFlag = process.env.FEATURE_ADAPTIVE;
  const userA = await prisma.user.create({ data: { email: `${marker}a@test.local`, username: `${marker}a` } });
  const userB = await prisma.user.create({ data: { email: `${marker}b@test.local`, username: `${marker}b` } });
  const tokenA = signAccessToken({ id: userA.id, email: userA.email });
  const tokenB = signAccessToken({ id: userB.id, email: userB.email });
  const tPointer = await prisma.knowledgeTopic.create({ data: { slug: `${slugMarker}-con-tro`, name: `${marker} Con trỏ` } });
  const tArray = await prisma.knowledgeTopic.create({ data: { slug: `${slugMarker}-mang`, name: `${marker} Mảng` } });
  const tLoop = await prisma.knowledgeTopic.create({ data: { slug: `${slugMarker}-vong-lap`, name: `${marker} Vòng lặp` } });

  try {
    section('1. Ghi sự kiện học & cập nhật mastery');
    const t0 = Date.now();
    const at = (s: number) => new Date(t0 + s * 1000);
    const s1 = await recordLearningEvents({
      userId: userA.id,
      sessionId: `${marker}-s1`,
      source: LEARNING_SOURCE.VIDEO_QUIZ,
      answers: [
        { topicId: tPointer.id, difficulty: 3, isCorrect: false, answeredAt: at(1) },
        { topicId: tPointer.id, difficulty: 3, isCorrect: false, answeredAt: at(2) },
        { topicId: tPointer.id, difficulty: 3, isCorrect: false, answeredAt: at(3) },
        { topicId: tArray.id, difficulty: 5, isCorrect: true, answeredAt: at(4) },
        { topicId: tArray.id, difficulty: 5, isCorrect: true, answeredAt: at(5) },
        { topicId: tArray.id, difficulty: 5, isCorrect: true, answeredAt: at(6) },
      ],
    });
    assert(s1.length === 2, 'Phiên 1: 2 chủ đề thay đổi');
    const p1 = s1.find((c) => c.topicId === tPointer.id)!;
    assert(p1.statusAfter === MASTERY_STATUS.WEAK && p1.scoreAfter < p1.scoreBefore, `Con trỏ: sai 3/3 -> WEAK (${p1.scoreBefore} -> ${p1.scoreAfter})`);
    assert(p1.answered === 3 && p1.correct === 0, 'Đếm 3 câu, 0 đúng');

    await recordLearningEvents({
      userId: userA.id,
      sessionId: `${marker}-s2`,
      source: LEARNING_SOURCE.PRACTICE,
      answers: [
        { topicId: tArray.id, difficulty: 5, isCorrect: true, answeredAt: at(10) },
        { topicId: tArray.id, difficulty: 5, isCorrect: true, answeredAt: at(11) },
        { topicId: tPointer.id, difficulty: 2, isCorrect: true, answeredAt: at(12) },
        { topicId: tLoop.id, difficulty: 2, isCorrect: true, answeredAt: at(13) },
      ],
    });
    const arrayMastery = await prisma.userTopicMastery.findUnique({ where: { userId_topicId: { userId: userA.id, topicId: tArray.id } } });
    assert(arrayMastery?.status === MASTERY_STATUS.MASTERED, `Mảng: 5 câu khó đúng qua 2 phiên -> MASTERED (M=${arrayMastery?.masteryScore})`);
    assert(arrayMastery?.sessionsCount === 2 && arrayMastery?.attemptsCount === 5, 'Mảng: 2 phiên, 5 câu');
    const loopMastery = await prisma.userTopicMastery.findUnique({ where: { userId_topicId: { userId: userA.id, topicId: tLoop.id } } });
    assert(loopMastery?.status === MASTERY_STATUS.NEW, 'Vòng lặp: 1 câu -> NEW (chưa đủ dữ liệu)');
    assert((await prisma.learningEvent.count({ where: { userId: userA.id } })) === 10, 'Ghi đủ 10 LearningEvent');
    assert((await prisma.masterySnapshot.count({ where: { userId: userA.id } })) === 5, 'Ghi 5 snapshot (2 + 3 chủ đề)');

    assert((await recordLearningEvents({ userId: userA.id, sessionId: 'x', source: LEARNING_SOURCE.PRACTICE, answers: [] })).length === 0, 'Không có câu trả lời -> không ghi gì');
    const invalid = await recordLearningEvents({
      userId: userA.id,
      sessionId: 'x',
      source: LEARNING_SOURCE.PRACTICE,
      answers: [{ topicId: 1.5, isCorrect: true }, { topicId: tLoop.id, isCorrect: 'yes' as unknown as boolean }],
    });
    assert(invalid.length === 0, 'Câu trả lời sai định dạng bị loại');

    const eventsBefore = await prisma.learningEvent.count({ where: { userId: userA.id } });
    const failed = await recordLearningEventsSafely({
      userId: userA.id,
      sessionId: `${marker}-bad`,
      source: LEARNING_SOURCE.PRACTICE,
      answers: [
        { topicId: tLoop.id, isCorrect: true },
        { topicId: 999999999, isCorrect: true },
      ],
    });
    const eventsAfter = await prisma.learningEvent.count({ where: { userId: userA.id } });
    assert(failed.length === 0 && eventsAfter === eventsBefore, 'Chủ đề không tồn tại -> bản an toàn trả [], transaction không ghi dở dang');

    const before = await prisma.userTopicMastery.findMany({ where: { userId: userA.id }, orderBy: { topicId: 'asc' } });
    const recomputed = await recomputeUserMastery(userA.id);
    const after = await prisma.userTopicMastery.findMany({ where: { userId: userA.id }, orderBy: { topicId: 'asc' } });
    const pick = (r: (typeof before)[number]) => [r.topicId, r.masteryScore, r.status, r.attemptsCount, r.correctCount, r.sessionsCount, r.consecutiveWrong];
    assert(recomputed === 3 && JSON.stringify(before.map(pick)) === JSON.stringify(after.map(pick)), 'Tính lại từ LearningEvent khớp với cập nhật dần');

    section('2. API: cờ tính năng & xác thực');
    process.env.FEATURE_ADAPTIVE = 'false';
    const off = await call(getOverview, '/adaptive/overview', tokenA);
    assert(off.status === 404 && off.json.error?.code === 'FEATURE_DISABLED', 'Cờ tắt -> 404 FEATURE_DISABLED');
    process.env.FEATURE_ADAPTIVE = 'true';
    const noToken = await call(getOverview, '/adaptive/overview');
    assert(noToken.status === 401 && noToken.json.error?.code === 'UNAUTHORIZED', 'Thiếu token -> 401');
    const badToken = await call(getTopics, '/adaptive/topics', 'abc.def.ghi');
    assert(badToken.status === 401 && badToken.json.error?.code === 'INVALID_TOKEN', 'Token sai -> 401 INVALID_TOKEN');

    section('3. API: /adaptive/overview');
    const ov = await call<Overview>(getOverview, '/adaptive/overview', tokenA);
    const d = ov.json.data;
    assert(ov.status === 200 && ov.json.success, '200 OK');
    assert(d.totals.topics === 3 && d.totals.attempts === 10 && d.totals.correct === 7, 'Tổng: 3 chủ đề, 10 câu, 7 đúng');
    assert(d.totals.correctRate === 70, 'Tỷ lệ đúng 70%');
    assert(d.statusCounts.MASTERED === 1 && d.statusCounts.NEW === 1 && d.statusCounts.WEAK + d.statusCounts.LEARNING === 1, 'Đếm theo trạng thái', JSON.stringify(d.statusCounts));
    assert(d.strongest[0]?.topicId === tArray.id, 'Mạnh nhất: Mảng');
    assert(d.weakest.every((t) => t.status === 'WEAK'), 'Danh sách yếu chỉ gồm WEAK');
    assert(d.lastSession?.sessionId === `${marker}-s2` && d.lastSession.changes.length === 3, 'Phiên gần nhất: s2, 3 chủ đề thay đổi');
    const ptrChange = d.lastSession!.changes.find((c) => c.topicId === tPointer.id);
    assert(!!ptrChange && ptrChange.delta > 0 && ptrChange.delta === Math.round((ptrChange.scoreAfter - ptrChange.scoreBefore) * 100) / 100, `Con trỏ cải thiện +${ptrChange?.delta}`);
    assert(d.weakest.concat(d.strongest).every((t) => typeof t.name === 'string' && 'correctRate' in t), 'Mỗi chủ đề có tên và tỷ lệ đúng');

    const ovB = await call<Overview>(getOverview, '/adaptive/overview', tokenB);
    assert(ovB.status === 200 && ovB.json.data.totals.topics === 0 && ovB.json.data.lastSession === null && ovB.json.data.totals.averageMastery === null, 'User mới: dữ liệu rỗng, không lỗi');

    section('4. API: /adaptive/topics');
    const all = await call<TopicList>(getTopics, '/adaptive/topics', tokenA);
    assert(all.status === 200 && all.json.data.items.length === 3, 'Liệt kê 3 chủ đề');
    assert(JSON.stringify(Object.keys(all.json.data.pagination)) === JSON.stringify(['page', 'limit', 'total', 'totalPages']), 'Phân trang đúng định dạng API contract');
    const mastered = await call<TopicList>(getTopics, '/adaptive/topics?status=MASTERED', tokenA);
    assert(mastered.json.data.items.length === 1 && mastered.json.data.items[0].topicId === tArray.id, 'Lọc status=MASTERED');
    const asc = await call<TopicList>(getTopics, '/adaptive/topics?sort=score_asc', tokenA);
    const scores = asc.json.data.items.map((t) => t.masteryScore);
    assert(scores.every((s: number, i: number) => i === 0 || s >= scores[i - 1]), 'sort=score_asc tăng dần');
    const paged = await call<TopicList>(getTopics, '/adaptive/topics?page=2&limit=2', tokenA);
    assert(paged.json.data.items.length === 1 && paged.json.data.pagination.totalPages === 2, 'Trang 2 (limit 2) còn 1 chủ đề');
    const big = await call<TopicList>(getTopics, '/adaptive/topics?limit=1000', tokenA);
    assert(big.json.data.pagination.limit === 50, 'limit tối đa 50');
    assert((await call(getTopics, '/adaptive/topics?status=GOOD', tokenA)).json.error?.code === 'INVALID_STATUS', 'status sai -> 400 INVALID_STATUS');
    assert((await call(getTopics, '/adaptive/topics?sort=abc', tokenA)).json.error?.code === 'INVALID_SORT', 'sort sai -> 400 INVALID_SORT');
    assert((await call(getTopics, '/adaptive/topics?page=-1', tokenA)).status === 400, 'page âm -> 400');
    assert((await call(getTopics, '/adaptive/topics?limit=abc', tokenA)).json.error?.code === 'INVALID_PAGINATION', 'limit không phải số -> 400');
    assert((await call<TopicList>(getTopics, '/adaptive/topics', tokenB)).json.data.items.length === 0, 'User B không thấy chủ đề của user A');

    section('5. API: /adaptive/topics/:id/history');
    const h = await call<History>(getHistory, `/adaptive/topics/${tPointer.id}/history`, tokenA, historyCtx(String(tPointer.id)));
    const hist = h.json.data;
    assert(h.status === 200 && hist.topic.name === tPointer.name, '200 OK, đúng chủ đề');
    assert(hist.history.length === 2 && hist.history[0].attempt === 1 && hist.history[1].attempt === 2, 'Lịch sử 2 lần học, đánh số 1, 2');
    assert(hist.history[0].scoreAfter === hist.history[1].scoreBefore, 'Lần 2 bắt đầu từ điểm kết thúc lần 1');
    assert(hist.history[0].status === 'WEAK' && hist.current?.status === hist.history[1].status, 'Trạng thái hiện tại khớp lần cuối');
    const hB = await call<History>(getHistory, `/adaptive/topics/${tPointer.id}/history`, tokenB, historyCtx(String(tPointer.id)));
    assert(hB.status === 200 && hB.json.data.current === null && hB.json.data.history.length === 0, 'User B: không thấy lịch sử của user A');
    assert((await call(getHistory, '/x', tokenA, historyCtx('abc'))).json.error?.code === 'INVALID_TOPIC_ID', 'topicId không phải số -> 400');
    assert((await call(getHistory, '/x', tokenA, historyCtx('0'))).status === 400, 'topicId = 0 -> 400');
    assert((await call(getHistory, '/x', tokenA, historyCtx('999999999'))).json.error?.code === 'TOPIC_NOT_FOUND', 'Chủ đề không tồn tại -> 404');

    section('6. API: /ping');
    const ping = await call<Ping>(() => getPing(), '/ping');
    assert(ping.status === 200 && ping.json.data.status === 'ok' && !Number.isNaN(Date.parse(ping.json.data.serverTime)), 'GET /ping -> 200 ok, không cần token');
    assert((ping.headers.get('cache-control') ?? '').includes('no-store'), 'Không cho cache (để kiểm tra mạng chính xác)');
    assert(headPing().status === 200, 'HEAD /ping -> 200');
  } finally {
    process.env.FEATURE_ADAPTIVE = realFlag;
    await prisma.user.deleteMany({ where: { id: { in: [userA.id, userB.id] } } });
    await prisma.knowledgeTopic.deleteMany({ where: { slug: { startsWith: slugMarker } } });
  }

  const residue =
    (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
    (await prisma.knowledgeTopic.count({ where: { slug: { startsWith: slugMarker } } })) +
    (await prisma.learningEvent.count({ where: { sessionId: { startsWith: marker } } }));
  assert(residue === 0, 'Dọn sạch dữ liệu test', `(còn ${residue})`);

  console.log('\n==================================================');
  console.log(`📊 KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL (tổng ${passCount + failCount})`);
  console.log('==================================================');
}

main()
  .catch((e) => {
    console.error('💥 Lỗi không mong muốn:', e);
    failCount++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(failCount > 0 ? 1 : 0);
  });
