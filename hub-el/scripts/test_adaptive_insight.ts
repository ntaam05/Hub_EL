import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/lib/jwt';
import { recordLearningEvents } from '../src/services/adaptive/mastery.service';
import {
  buildInsightBasis,
  buildInsightPrompt,
  buildRuleInsight,
  getInsight,
  hashBasis,
  INSIGHT_COOLDOWN_MS,
  sanitizeInsight,
  type InsightResponse,
} from '../src/services/adaptive/insight.service';
import { GET as getInsightRoute } from '../src/app/api/v1/adaptive/insight/route';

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

const marker = `Ain${Date.now()}`;
const slug = marker.toLowerCase();
const userIds: string[] = [];

type FetchMode = { kind: 'ok'; payload: unknown } | { kind: 'http'; status: number } | { kind: 'text'; text: string } | { kind: 'throw' };
const realFetch = globalThis.fetch;
let fetchCalls: string[] = [];
let fetchQueue: FetchMode[] = [];
let lastPrompt = '';
function installFetch() {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    fetchCalls.push(url);
    const body = JSON.parse(String(init?.body ?? '{}'));
    lastPrompt = body?.contents?.[0]?.parts?.[0]?.text ?? '';
    const mode = fetchQueue.shift() ?? { kind: 'throw' };
    if (mode.kind === 'throw') throw new Error('network down');
    if (mode.kind === 'http') return new Response(JSON.stringify({ error: { message: `fail ${mode.status}` } }), { status: mode.status });
    const text = mode.kind === 'text' ? mode.text : JSON.stringify(mode.payload);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
  }) as typeof fetch;
}
const reset = (queue: FetchMode[] = []) => {
  fetchCalls = [];
  fetchQueue = queue;
};
const ready = (r: InsightResponse) => (r.status === 'READY' ? r : null);

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE AI INSIGHT TESTS');
  console.log('==================================================');

  const realFlag = process.env.FEATURE_ADAPTIVE;
  const realKeys = process.env.GEMINI_API_KEYS;
  const realUrl = process.env.GEMINI_API_URL;
  process.env.FEATURE_ADAPTIVE = 'true';
  process.env.GEMINI_API_URL = 'https://ai.test.local/generate';
  installFetch();

  const tWeak = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-weak`, name: `${marker} Con trỏ` } });
  const tMaster = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-master`, name: `${marker} Vòng lặp` } });
  const tNew = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-new`, name: `${marker} Đệ quy` } });
  const mkUser = async (s: string) => {
    const u = await prisma.user.create({ data: { email: `${marker}${s}@test.local`, username: `${marker}${s}` } });
    userIds.push(u.id);
    return u;
  };
  const userA = await mkUser('a');
  const userB = await mkUser('b');
  const userNone = await mkUser('n');
  const ans = (topicId: number, isCorrect: boolean) => ({ topicId, isCorrect, difficulty: 3 });
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-1`, source: 'VIDEO_QUIZ', answers: [ans(tWeak.id, false), ans(tWeak.id, false), ans(tWeak.id, false), ans(tMaster.id, true), ans(tMaster.id, true), ans(tMaster.id, true), ans(tNew.id, true)] });
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-2`, source: 'VIDEO_QUIZ', answers: [ans(tMaster.id, true), ans(tMaster.id, true)] });
  await recordLearningEvents({ userId: userNone.id, sessionId: `${marker}-n`, source: 'VIDEO_QUIZ', answers: [ans(tNew.id, true)] });
  const aiPayload = {
    summary: `  Bạn   đang tiến bộ tốt ở ${marker} Vòng lặp. `,
    strengths: [`${marker} Vòng lặp vững`, 42, '', 'b', 'c', 'd'],
    focus: [
      { topic: `${marker} Con trỏ`, advice: 'Ôn lại con trỏ.' },
      { topic: 'Chủ đề bịa', advice: 'x' },
      { topic: `${marker} con trỏ`, advice: '' },
    ],
    nextSteps: ['Làm bài luyện', 'x'.repeat(1000)],
  };

  try {
    section('1. Dữ liệu đầu vào cho AI');
    const basis = await buildInsightBasis(userA.id);
    assert(basis.length === 2, 'Bỏ chủ đề NEW khỏi dữ liệu', `got ${basis.length}`);
    assert(basis[0].name === `${marker} Con trỏ` && basis[0].status === 'WEAK', 'Chủ đề yếu nhất đứng đầu');
    assert(basis.every((b) => Number.isInteger(b.score) && b.correctRate >= 0 && b.correctRate <= 100), 'Điểm làm tròn, tỉ lệ đúng 0..100');
    const prompt = buildInsightPrompt(basis);
    assert(prompt.includes(`${marker} Con trỏ`) && !prompt.includes(userA.id) && !prompt.includes(userA.email ?? '@@'), 'Prompt có tên chủ đề, không chứa userId/email');
    assert(hashBasis(basis) === hashBasis(JSON.parse(JSON.stringify(basis))) && hashBasis(basis) !== hashBasis(basis.slice(1)), 'Hash ổn định và đổi khi dữ liệu đổi');

    section('2. Làm sạch phản hồi AI');
    const clean = sanitizeInsight(aiPayload, basis);
    assert(clean !== null && clean.summary === `Bạn đang tiến bộ tốt ở ${marker} Vòng lặp.`, 'Gom khoảng trắng trong summary');
    assert(clean?.strengths.length === 3 && clean.strengths[0] === `${marker} Vòng lặp vững`, 'strengths bỏ giá trị không phải chuỗi/rỗng, tối đa 3');
    assert(clean?.focus.length === 1 && clean.focus[0].topic === `${marker} Con trỏ`, 'focus bỏ chủ đề bịa và mục thiếu lời khuyên');
    assert((clean?.nextSteps[1].length ?? 0) <= 320 && clean?.nextSteps[1].endsWith('…') === true, 'Cắt câu quá dài');
    assert(sanitizeInsight(null, basis) === null && sanitizeInsight('abc', basis) === null && sanitizeInsight({ summary: '  ' }, basis) === null, 'Phản hồi rỗng/sai kiểu → null');
    const rule = buildRuleInsight(basis);
    assert(rule.focus[0]?.topic === `${marker} Con trỏ` && rule.strengths.length === 1 && rule.nextSteps.length === 2, 'Nhận xét tự động có điểm mạnh, chủ đề cần tập trung, bước tiếp');

    section('3. Không có dữ liệu');
    reset();
    const none = await getInsight(userNone.id);
    assert(none.status === 'INSUFFICIENT_DATA' && fetchCalls.length === 0, 'User chỉ có chủ đề NEW → INSUFFICIENT_DATA, không gọi AI');
    assert((await prisma.adaptiveInsightCache.count({ where: { userId: userNone.id } })) === 0, 'Không lưu cache');

    section('4. Thiếu GEMINI_API_KEYS');
    delete process.env.GEMINI_API_KEYS;
    reset();
    const r1 = ready(await getInsight(userA.id));
    assert(r1?.source === 'RULES' && r1.cached === false && fetchCalls.length === 0, 'Không có key → nhận xét tự động, không gọi mạng');
    reset();
    const r2 = ready(await getInsight(userA.id));
    assert(r2?.source === 'RULES' && r2.cached === true, 'Gọi lại trong 10 phút → dùng cache RULES');

    section('5. Gọi AI thành công');
    process.env.GEMINI_API_KEYS = 'k1, k2';
    const t0 = Date.now() + INSIGHT_COOLDOWN_MS + 1000;
    reset([{ kind: 'ok', payload: aiPayload }]);
    const r3 = ready(await getInsight(userA.id, t0));
    assert(r3?.source === 'AI' && r3.cached === false && fetchCalls.length === 1, 'Hết thời gian chờ → thử AI và nhận kết quả');
    assert(r3?.insight.focus.length === 1 && lastPrompt.includes(`${marker} Con trỏ`), 'Kết quả AI đã được làm sạch, prompt có dữ liệu');
    assert(fetchCalls[0].startsWith('https://ai.test.local/generate?key=k'), 'Dùng GEMINI_API_URL và key trong .env');
    reset();
    const r4 = ready(await getInsight(userA.id, t0 + 5 * INSIGHT_COOLDOWN_MS));
    assert(r4?.source === 'AI' && r4.cached === true && r4.stale === false && fetchCalls.length === 0, 'Dữ liệu không đổi → dùng cache AI mãi, không gọi lại');

    section('6. Dữ liệu đổi');
    await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-3`, source: 'PRACTICE', answers: [ans(tWeak.id, true)] });
    const cacheRow = await prisma.adaptiveInsightCache.findUniqueOrThrow({ where: { userId: userA.id } });
    reset();
    const r5 = ready(await getInsight(userA.id, cacheRow.createdAt.getTime() + 60000));
    assert(r5?.source === 'AI' && r5.stale === true && fetchCalls.length === 0, 'Trong 10 phút → trả nhận xét cũ, đánh dấu stale, không gọi AI');
    reset([{ kind: 'http', status: 429 }, { kind: 'ok', payload: { ...aiPayload, summary: 'Nhận xét mới' } }]);
    const r6 = ready(await getInsight(userA.id, cacheRow.createdAt.getTime() + INSIGHT_COOLDOWN_MS + 1000));
    assert(r6?.source === 'AI' && r6.insight.summary === 'Nhận xét mới' && fetchCalls.length === 2, 'Key đầu lỗi 429 → thử key tiếp theo');
    assert(new Set(fetchCalls.map((u) => u.split('key=')[1])).size === 2, 'Hai lần thử dùng hai key khác nhau');
    await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-3b`, source: 'PRACTICE', answers: [ans(tWeak.id, false)] });
    const rowNl = await prisma.adaptiveInsightCache.findUniqueOrThrow({ where: { userId: userA.id } });
    reset([{ kind: 'text', text: '```json\n{"summary": "Dòng 1\nDòng 2\tcó tab", "strengths": [], "focus": [], "nextSteps": []}\n```' }]);
    const rNl = ready(await getInsight(userA.id, rowNl.createdAt.getTime() + INSIGHT_COOLDOWN_MS + 1000));
    assert(rNl?.source === 'AI' && rNl.insight.summary === 'Dòng 1 Dòng 2 có tab', 'AI trả xuống dòng thô trong chuỗi JSON → vẫn đọc được');

    section('7. AI lỗi');
    await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-4`, source: 'PRACTICE', answers: [ans(tWeak.id, true)] });
    const row2 = await prisma.adaptiveInsightCache.findUniqueOrThrow({ where: { userId: userA.id } });
    reset([{ kind: 'throw' }, { kind: 'text', text: 'không phải json' }]);
    const r7 = ready(await getInsight(userA.id, row2.createdAt.getTime() + INSIGHT_COOLDOWN_MS + 1000));
    assert(r7?.source === 'AI' && r7.stale === true && r7.insight.summary === 'Dòng 1 Dòng 2 có tab', 'Mọi key lỗi → giữ nhận xét AI cũ (stale), không báo lỗi');
    const row3 = await prisma.adaptiveInsightCache.findUniqueOrThrow({ where: { userId: userA.id } });
    assert(row3.basisHash === row2.basisHash, 'Không ghi đè cache khi AI lỗi');

    reset([{ kind: 'ok', payload: { summary: '' } }, { kind: 'ok', payload: { summary: '' } }]);
    const r8 = ready(await getInsight(userB.id));
    assert(r8 === null, 'User B chưa học → INSUFFICIENT_DATA');
    await recordLearningEvents({ userId: userB.id, sessionId: `${marker}-b`, source: 'VIDEO_QUIZ', answers: [ans(tWeak.id, true), ans(tWeak.id, true), ans(tWeak.id, true)] });
    reset([{ kind: 'ok', payload: { summary: '' } }]);
    const r9 = ready(await getInsight(userB.id));
    assert(r9?.source === 'RULES' && fetchCalls.length === 1, 'AI trả nội dung rỗng lần đầu → nhận xét tự động');
    assert(!JSON.stringify(r9).includes(`${marker} Vòng lặp`), 'Nhận xét của B không lẫn dữ liệu của A');
    reset([{ kind: 'ok', payload: aiPayload }]);
    const r10 = ready(await getInsight(userB.id));
    assert(r10?.source === 'RULES' && r10.cached === true && fetchCalls.length === 0, 'Cache RULES chặn gọi AI liên tục trong 10 phút');
    const bRow = await prisma.adaptiveInsightCache.findUniqueOrThrow({ where: { userId: userB.id } });
    reset([{ kind: 'ok', payload: { ...aiPayload, focus: [{ topic: `${marker} Con trỏ`, advice: 'ok' }] } }]);
    const r11 = ready(await getInsight(userB.id, bRow.createdAt.getTime() + INSIGHT_COOLDOWN_MS + 1000));
    assert(r11?.source === 'AI' && fetchCalls.length === 1, 'Hết 10 phút → thử AI lại và nâng cấp từ RULES lên AI');

    section('8. API route');
    const call = async (token?: string) => {
      const res = await getInsightRoute(new Request('http://localhost/api/v1/adaptive/insight', { headers: token ? { Authorization: `Bearer ${token}` } : {} }));
      return { status: res.status, json: await res.json() };
    };
    assert((await call()).status === 401, 'Không có token → 401');
    process.env.FEATURE_ADAPTIVE = 'false';
    const off = await call(signAccessToken({ id: userA.id, email: userA.email }));
    assert(off.status === 404 && off.json.error?.code === 'FEATURE_DISABLED', 'Cờ tắt → 404 FEATURE_DISABLED');
    process.env.FEATURE_ADAPTIVE = 'true';
    reset();
    const ok = await call(signAccessToken({ id: userA.id, email: userA.email }));
    assert(ok.status === 200 && ok.json.success === true && ok.json.data.status === 'READY' && fetchCalls.length === 0, 'Có token → 200, trả cache');
    const okNone = await call(signAccessToken({ id: userNone.id, email: userNone.email }));
    assert(okNone.status === 200 && okNone.json.data.status === 'INSUFFICIENT_DATA', 'User chưa đủ dữ liệu → INSUFFICIENT_DATA');
  } finally {
    globalThis.fetch = realFetch;
    process.env.FEATURE_ADAPTIVE = realFlag;
    if (realKeys === undefined) delete process.env.GEMINI_API_KEYS; else process.env.GEMINI_API_KEYS = realKeys;
    if (realUrl === undefined) delete process.env.GEMINI_API_URL; else process.env.GEMINI_API_URL = realUrl;
    section('Dọn dữ liệu test');
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.knowledgeTopic.deleteMany({ where: { slug: { startsWith: slug } } });
    const residue =
      (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
      (await prisma.knowledgeTopic.count({ where: { slug: { startsWith: slug } } })) +
      (await prisma.adaptiveInsightCache.count({ where: { userId: { in: userIds } } }));
    assert(residue === 0, 'Không còn dữ liệu test', `residue=${residue}`);
    await prisma.$disconnect();
  }

  console.log(`\n📊 KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL (tổng ${passCount + failCount})`);
  if (failCount > 0) process.exit(1);
}

main().catch(async (e) => {
  globalThis.fetch = realFetch;
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
