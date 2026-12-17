import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/lib/jwt';
import { recordLearningEvents } from '../src/services/adaptive/mastery.service';
import { getExternalVideos, getRecommendations } from '../src/services/adaptive/recommendation.service';
import {
  composePractice,
  createPractice,
  decodePracticeToken,
  encodePracticeToken,
  normalizePracticeSize,
  PracticeError,
  submitPractice,
} from '../src/services/adaptive/practice.service';
import { GET as getRecs } from '../src/app/api/v1/adaptive/recommendations/route';
import { GET as getExternal } from '../src/app/api/v1/adaptive/recommendations/external/route';
import { POST as postPractice } from '../src/app/api/v1/adaptive/practice/route';
import { POST as postSubmit } from '../src/app/api/v1/adaptive/practice/submit/route';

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

const marker = `Apr${Date.now()}`;
const slug = marker.toLowerCase();
const vid = (n: number) => `${marker}v${n}`;
const userIds: string[] = [];

async function newUser(suffix: string) {
  const u = await prisma.user.create({ data: { email: `${marker}${suffix}@test.local`, username: `${marker}${suffix}` } });
  userIds.push(u.id);
  return u;
}

async function expectPracticeError(run: () => Promise<unknown>, code: string): Promise<boolean> {
  try {
    await run();
    return false;
  } catch (e) {
    return e instanceof PracticeError && e.code === code;
  }
}

type Json<T> = { success: boolean; data: T; error?: { code: string } };
async function call<T>(res: Response | Promise<Response>) {
  const r = await res;
  return { status: r.status, json: (await r.json()) as Json<T> };
}
const req = (path: string, token?: string, body?: unknown) =>
  new Request(`http://localhost/api/v1/adaptive${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE RECOMMENDATION & PRACTICE TESTS');
  console.log('==================================================');

  const realFlag = process.env.FEATURE_ADAPTIVE;
  const realSecret = process.env.AUTH_SECRET;
  if (!process.env.AUTH_SECRET && !process.env.NEXTAUTH_SECRET) process.env.AUTH_SECRET = `test-${marker}`;
  process.env.FEATURE_ADAPTIVE = 'true';

  const cat = await prisma.category.create({ data: { name: `${marker} Lập trình` } });
  const tWeak = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-weak`, name: `${marker} Con trỏ`, categoryId: cat.id } });
  const tLearn = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-learn`, name: `${marker} Mảng` } });
  const tMaster = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-master`, name: `${marker} Vòng lặp` } });
  const tEmpty = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-empty`, name: `${marker} Trống` } });
  const options = JSON.stringify(['a', 'b', 'c', 'd']);
  const mkQ = (ref: string, topicId: number, correctIndex = 0, explanation: string | null = 'giải thích') =>
    prisma.questionBankItem.create({ data: { sourceType: 'VIDEO', sourceRefId: ref, topicId, difficulty: 3, questionText: `${marker} q`, optionsJson: options, correctIndex, explanation } });
  for (const n of [1, 2, 3, 4]) {
    await prisma.video.create({ data: { youtubeUrl: vid(n), title: `${marker} Video ${n}`, channelName: 'Kênh', thumbnail: n === 1 ? 'https://example.com/t.jpg' : '', duration: 60 } });
  }
  await prisma.moderatedVideo.create({ data: { videoId: vid(3), status: 'BANNED', reason: 'test' } });

  const weakQs = [];
  for (let i = 0; i < 4; i++) weakQs.push(await mkQ(vid(1), tWeak.id, i % 4));
  for (let i = 0; i < 6; i++) weakQs.push(await mkQ(vid(2), tWeak.id, 1));
  for (let i = 0; i < 3; i++) await mkQ(vid(3), tWeak.id, 0);
  for (let i = 0; i < 5; i++) weakQs.push(await mkQ(vid(4), tWeak.id, 2));
  await mkQ(`${marker}novideo`, tWeak.id, 0);
  const learnQs = [];
  for (let i = 0; i < 4; i++) learnQs.push(await mkQ(vid(4), tLearn.id, 0));
  for (let i = 0; i < 3; i++) learnQs.push(await mkQ(vid(2), tLearn.id, 0));
  const masterQs = [];
  for (let i = 0; i < 5; i++) masterQs.push(await mkQ(vid(2), tMaster.id, 0));

  const userA = await newUser('a');
  const userB = await newUser('b');
  const userNone = await newUser('n');
  const tokenA = signAccessToken({ id: userA.id, email: userA.email });

  const ev = (q: { id: number; topicId: number | null }, isCorrect: boolean) => ({ topicId: q.topicId as number, questionId: q.id, isCorrect, difficulty: 3 });
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-a1`, source: 'VIDEO_QUIZ', answers: [ev(weakQs[0], false), ev(weakQs[1], false), ev(weakQs[2], false)] });
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-a2`, source: 'VIDEO_QUIZ', answers: [ev(learnQs[0], true), ev(learnQs[1], true), ev(learnQs[2], false), ev(learnQs[3], true), ev(learnQs[4], true)] });
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-a3`, source: 'VIDEO_QUIZ', answers: [ev(masterQs[0], true), ev(masterQs[1], true), ev(masterQs[2], true)] });
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-a4`, source: 'VIDEO_QUIZ', answers: [ev(masterQs[3], true), ev(masterQs[4], true)] });
  await recordLearningEvents({ userId: userB.id, sessionId: `${marker}-b1`, source: 'VIDEO_QUIZ', answers: [ev(weakQs[4], false), ev(weakQs[5], false), ev(weakQs[6], false)] });
  const masteryA = await prisma.userTopicMastery.findMany({ where: { userId: userA.id } });
  const statusOf = (id: number) => masteryA.find((m) => m.topicId === id)?.status;
  console.log('Trạng thái seed:', JSON.stringify(masteryA.map((m) => [m.topicId === tWeak.id ? 'weak' : m.topicId === tLearn.id ? 'learn' : 'master', m.status, m.masteryScore.toFixed(1)])));

  const searchKeyword = `${tWeak.name} ${cat.name}`.toLowerCase().trim();
  const cacheKey = `SEARCH_${searchKeyword}_V12_FIRST`;

  try {
    section('0. Dữ liệu seed');
    assert(statusOf(tWeak.id) === 'WEAK' && statusOf(tLearn.id) === 'LEARNING' && statusOf(tMaster.id) === 'MASTERED', 'User A có đủ WEAK / LEARNING / MASTERED');

    section('1. getRecommendations');
    const recs = await getRecommendations(userA.id);
    assert(recs.length === 2, 'Chỉ đề xuất chủ đề WEAK và LEARNING (bỏ MASTERED)', `got ${recs.length}`);
    assert(recs[0]?.topicId === tWeak.id && recs[1]?.topicId === tLearn.id, 'WEAK đứng trước LEARNING');
    assert(recs[0]?.reason.includes('3 câu liên tiếp'), 'Lý do chủ đề yếu nêu số câu sai liên tiếp', recs[0]?.reason);
    assert(recs[0]?.category === cat.name, 'Có tên danh mục');
    const weakVideos = recs[0]?.videos ?? [];
    assert(weakVideos[0]?.youtubeId === vid(1) && weakVideos[0]?.kind === 'REVIEW_VIDEO', 'Video từng làm sai đứng đầu, loại REVIEW_VIDEO');
    assert(weakVideos[0]?.wrongCount === 3 && weakVideos[0]?.reason.includes('sai 3 câu'), 'Lý do xem lại nêu số câu sai', weakVideos[0]?.reason);
    assert(weakVideos.every((v) => v.youtubeId !== vid(3)), 'Không đề xuất video bị cấm (ModeratedVideo BANNED)');
    assert(weakVideos.every((v) => !v.youtubeId.includes('novideo')), 'Bỏ qua câu hỏi không có bản ghi video');
    assert(weakVideos.some((v) => v.youtubeId === vid(2) && v.kind === 'NEW_VIDEO' && v.reason.includes('6 câu hỏi')), 'Video chưa học là NEW_VIDEO, lý do nêu số câu hỏi');
    assert(weakVideos[0]?.thumbnailUrl === 'https://example.com/t.jpg', 'Dùng ảnh có sẵn trong DB');
    assert(weakVideos.find((v) => v.youtubeId === vid(2))?.thumbnailUrl.includes('i.ytimg.com') === true, 'Thiếu ảnh → dùng ảnh mặc định của YouTube');
    const allIds = recs.flatMap((r) => r.videos.map((v) => v.youtubeId));
    assert(new Set(allIds).size === allIds.length, 'Không đề xuất trùng video giữa các chủ đề', JSON.stringify(allIds));
    assert((await getRecommendations(userNone.id)).length === 0, 'User chưa học → danh sách rỗng');
    const recsB = await getRecommendations(userB.id);
    assert(recsB[0]?.videos.find((v) => v.youtubeId === vid(2))?.wrongCount === 3 && recsB[0]?.videos.find((v) => v.youtubeId === vid(1))?.wrongCount !== 3, 'Lỗi sai của user này không ảnh hưởng user khác');

    section('2. getExternalVideos (dùng cache tìm kiếm, không gọi mạng)');
    await prisma.youtubeSearchCache.create({
      data: {
        cacheKey,
        responseJson: JSON.stringify({
          items: [
            { videoId: `${marker}ch`, type: 'channel', title: 'Kênh', channelTitle: 'X', thumbnailUrl: 'x' },
            { videoId: vid(3), type: 'video', title: 'Bị cấm', channelTitle: 'X', thumbnailUrl: 'x' },
            { videoId: `${marker}e1`, type: 'video', title: 'Ngoài 1', channelTitle: 'X', thumbnailUrl: 'https://img/e1.jpg' },
            { videoId: `${marker}e2`, type: 'video', title: 'Ngoài 2', channelTitle: 'X', thumbnailUrl: '' },
            { videoId: `${marker}e3`, type: 'video', title: 'Ngoài 3', channelTitle: 'X', thumbnailUrl: 'x' },
          ],
        }),
      },
    });
    const ext = await getExternalVideos(userA.id, tWeak.id, [`${marker}e3`]);
    assert(ext !== null && ext.map((e) => e.youtubeId).join(',') === `${marker}e1,${marker}e2`, 'Chỉ lấy video, bỏ video bị cấm và video trong exclude', JSON.stringify(ext?.map((e) => e.youtubeId)));
    assert(ext?.every((e) => e.kind === 'EXTERNAL_VIDEO' && e.reason.includes('YouTube')) === true, 'Đánh dấu EXTERNAL_VIDEO kèm lý do');
    assert(ext?.[1]?.thumbnailUrl.includes('i.ytimg.com') === true, 'Thiếu ảnh → ảnh mặc định');
    assert((await getExternalVideos(userNone.id, tWeak.id)) === null, 'Chủ đề người dùng chưa học → null');

    section('3. Hàm thuần: kích thước và cơ cấu đề');
    assert(normalizePracticeSize(undefined) === 10 && normalizePracticeSize(1) === 3 && normalizePracticeSize(99) === 20 && normalizePracticeSize('7') === 7 && normalizePracticeSize('abc') === 10, 'Chuẩn hoá số câu về 3..20, mặc định 10');
    const items = (n: number, base: number) => Array.from({ length: n }, (_, i) => ({ id: base + i }));
    const c1 = composePractice(items(20, 0), items(20, 100), items(20, 200), 10);
    assert(c1.composition.fresh === 7 && c1.composition.previouslyWrong === 3 && c1.picked.length === 10, 'Đủ dữ liệu → 70% câu mới, 30% câu từng sai');
    const c2 = composePractice(items(2, 0), items(1, 100), items(20, 200), 10);
    assert(c2.picked.length === 10 && c2.composition.fresh === 2 && c2.composition.previouslyWrong === 1 && c2.composition.review === 7, 'Thiếu câu → bù bằng câu đã làm đúng');
    const c3 = composePractice(items(2, 0), [], [], 10);
    assert(c3.picked.length === 2, 'Kho ít hơn số câu yêu cầu → trả hết những gì có');
    assert(new Set(c1.picked.map((p) => p.id)).size === 10, 'Không trùng câu');

    section('4. createPractice');
    const set = await createPractice(userA.id, { size: 10 });
    assert(set.questions.length === 10, 'Tạo 10 câu', `got ${set.questions.length}`);
    assert(set.topics.map((t) => t.topicId).join(',') === `${tWeak.id},${tLearn.id}`, 'Mặc định luyện chủ đề WEAK và LEARNING');
    const leak = JSON.stringify(set);
    assert(!leak.includes('correctIndex') && !leak.includes('explanation') && !leak.includes('giải thích'), 'Không lộ đáp án hay lời giải trong đề');
    assert(set.composition.previouslyWrong === 3 && set.composition.fresh === 7, 'Cơ cấu 7 mới + 3 từng sai', JSON.stringify(set.composition));
    assert(set.questions.every((q) => q.options.length === 4 && q.topicName !== null), 'Mỗi câu có 4 lựa chọn và tên chủ đề');
    const only = await createPractice(userA.id, { topicIds: [tMaster.id], size: 3 });
    assert(only.questions.length === 3 && only.questions.every((q) => q.topicId === tMaster.id), 'Chọn chủ đề cụ thể → chỉ câu của chủ đề đó');
    assert(await expectPracticeError(() => createPractice(userNone.id), 'NO_TOPICS'), 'User chưa có chủ đề yếu → NO_TOPICS');
    assert(await expectPracticeError(() => createPractice(userA.id, { topicIds: [tEmpty.id] }), 'NO_QUESTIONS'), 'Chủ đề không có câu hỏi → NO_QUESTIONS');

    section('5. Token');
    const payload = decodePracticeToken(set.practiceToken, userA.id);
    assert(payload.q.length === 10, 'Giải mã token hợp lệ');
    assert(await expectPracticeError(async () => decodePracticeToken(set.practiceToken, userB.id), 'INVALID_TOKEN'), 'Token của user khác → INVALID_TOKEN');
    const [body, mac] = set.practiceToken.split('.');
    const forgedBody = Buffer.from(JSON.stringify({ ...payload, q: [masterQs[0].id] })).toString('base64url');
    assert(await expectPracticeError(async () => decodePracticeToken(`${forgedBody}.${mac}`, userA.id), 'INVALID_TOKEN'), 'Sửa danh sách câu trong token → INVALID_TOKEN');
    assert(await expectPracticeError(async () => decodePracticeToken(`${body}.${mac}x`, userA.id), 'INVALID_TOKEN'), 'Sửa chữ ký → INVALID_TOKEN');
    assert(await expectPracticeError(async () => decodePracticeToken('abc', userA.id), 'INVALID_TOKEN'), 'Chuỗi rác → INVALID_TOKEN');
    const expired = encodePracticeToken({ ...payload, e: Date.now() - 1000 });
    assert(await expectPracticeError(() => submitPractice(userA.id, expired, []), 'TOKEN_EXPIRED'), 'Token hết hạn → TOKEN_EXPIRED');
    const savedSecret = process.env.AUTH_SECRET;
    const savedNext = process.env.NEXTAUTH_SECRET;
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
    assert(await expectPracticeError(() => createPractice(userA.id), 'CONFIG_ERROR'), 'Thiếu AUTH_SECRET → CONFIG_ERROR, không dùng khoá mặc định');
    if (savedSecret !== undefined) process.env.AUTH_SECRET = savedSecret;
    if (savedNext !== undefined) process.env.NEXTAUTH_SECRET = savedNext;

    section('6. submitPractice');
    const bank = await prisma.questionBankItem.findMany({ where: { id: { in: payload.q } }, select: { id: true, correctIndex: true } });
    const correctOf = new Map(bank.map((b) => [b.id, b.correctIndex]));
    const answers = payload.q.map((id, i) => ({ questionId: id, selectedIndex: i < 6 ? correctOf.get(id)! : (correctOf.get(id)! + 1) % 4 }));
    answers.push({ questionId: masterQs[1].id, selectedIndex: 0 });
    const eventsBefore = await prisma.learningEvent.count({ where: { userId: userA.id } });
    const result = await submitPractice(userA.id, set.practiceToken, answers);
    assert(result.correctCount === 6 && result.totalQuestions === 10, 'Server chấm 6/10', `${result.correctCount}/${result.totalQuestions}`);
    assert(result.alreadySubmitted === false, 'Lần nộp đầu: alreadySubmitted = false');
    assert(result.results.every((r) => typeof r.correctIndex === 'number' && r.explanation === 'giải thích'), 'Sau khi nộp mới trả đáp án và lời giải');
    const eventsAfter = await prisma.learningEvent.count({ where: { userId: userA.id } });
    assert(eventsAfter - eventsBefore === 10, 'Ghi đúng 10 event (bỏ câu không có trong token)', `+${eventsAfter - eventsBefore}`);
    assert((await prisma.learningEvent.count({ where: { userId: userA.id, source: 'PRACTICE', sessionId: result.sessionId } })) === 10, 'Event có source PRACTICE');
    assert(result.changes.length >= 1 && result.changes.every((c) => c.name.length > 0), 'Trả thay đổi mastery kèm tên chủ đề');
    const again = await submitPractice(userA.id, set.practiceToken, answers.map((a) => ({ ...a, selectedIndex: correctOf.get(a.questionId) ?? 0 })));
    assert(again.alreadySubmitted === true && again.correctCount === 6, 'Nộp lại cùng token → trả kết quả cũ, không chấm lại');
    assert((await prisma.learningEvent.count({ where: { userId: userA.id } })) === eventsAfter, 'Nộp lại không ghi thêm event');
    const receipt = await prisma.syncReceipt.findUnique({ where: { clientOpId: `practice:${payload.n}` } });
    assert(receipt?.opType === 'PRACTICE_SUBMIT' && receipt.userId === userA.id, 'Lưu biên nhận trong SyncReceipt');
    const userXp = await prisma.user.findUnique({ where: { id: userA.id }, select: { xp: true, freeCoins: true } });
    assert(userXp?.xp === 0 && userXp?.freeCoins === 0, 'Luyện tập không cộng EXP/xu (không đụng hệ thống thưởng)');

    const set2 = await createPractice(userA.id, { size: 3 });
    const p2 = decodePracticeToken(set2.practiceToken, userA.id);
    await prisma.syncReceipt.create({ data: { clientOpId: `practice:${p2.n}`, userId: userA.id, opType: 'PRACTICE_SUBMIT', resultJson: 'PENDING' } });
    assert(await expectPracticeError(() => submitPractice(userA.id, set2.practiceToken, []), 'IN_PROGRESS'), 'Đang chấm dở → IN_PROGRESS');
    const set3 = await createPractice(userA.id, { size: 3 });
    const r3 = await submitPractice(userA.id, set3.practiceToken, []);
    assert(r3.correctCount === 0 && r3.totalQuestions === 3, 'Nộp không trả lời câu nào → 0 điểm, vẫn hợp lệ');

    section('7. API routes');
    process.env.FEATURE_ADAPTIVE = 'false';
    assert((await call(getRecs(req('/recommendations', tokenA)))).status === 404, 'Cờ tắt → 404');
    assert((await call(postPractice(req('/practice', tokenA, {})))).status === 404, 'Cờ tắt → 404 (practice)');
    process.env.FEATURE_ADAPTIVE = 'true';
    assert((await call(getRecs(req('/recommendations')))).status === 401, 'Thiếu token → 401');
    const rRecs = await call<{ topics: { topicId: number }[] }>(getRecs(req('/recommendations', tokenA)));
    assert(rRecs.status === 200 && rRecs.json.data.topics.length === 2, 'GET /recommendations → 200');
    assert((await call(getExternal(req('/recommendations/external?topicId=abc', tokenA)))).status === 400, 'external: topicId sai → 400');
    assert((await call(getExternal(req(`/recommendations/external?topicId=${tEmpty.id}`, tokenA)))).status === 404, 'external: chủ đề chưa học → 404');
    const rExt = await call<{ items: unknown[] }>(getExternal(req(`/recommendations/external?topicId=${tWeak.id}&exclude=${marker}e1`, tokenA)));
    assert(rExt.status === 200 && rExt.json.data.items.length === 2, 'external: 200, có áp dụng exclude', `${rExt.json.data?.items?.length}`);
    const rSet = await call<{ practiceToken: string; questions: { questionId: number }[] }>(postPractice(req('/practice', tokenA, { size: 4 })));
    assert(rSet.status === 200 && rSet.json.data.questions.length === 4 && !JSON.stringify(rSet.json).includes('correctIndex'), 'POST /practice → 200, không lộ đáp án');
    const rNone = await call(postPractice(req('/practice', signAccessToken({ id: userNone.id, email: userNone.email }), {})));
    assert(rNone.status === 422 && rNone.json.error?.code === 'NO_TOPICS', 'POST /practice user mới → 422 NO_TOPICS');
    assert((await call(postSubmit(req('/practice/submit', tokenA, { answers: [] })))).status === 400, 'submit thiếu token → 400');
    assert((await call(postSubmit(req('/practice/submit', tokenA, { practiceToken: rSet.json.data.practiceToken, answers: 'x' })))).status === 400, 'submit answers không phải mảng → 400');
    assert((await call(postSubmit(req('/practice/submit', tokenA, { practiceToken: expired, answers: [] })))).status === 410, 'submit token hết hạn → 410');
    const rSub = await call<{ totalQuestions: number }>(postSubmit(req('/practice/submit', tokenA, { practiceToken: rSet.json.data.practiceToken, answers: [] })));
    assert(rSub.status === 200 && rSub.json.data.totalQuestions === 4, 'submit → 200');
    const rSubB = await call(postSubmit(req('/practice/submit', signAccessToken({ id: userB.id, email: userB.email }), { practiceToken: rSet.json.data.practiceToken, answers: [] })));
    assert(rSubB.status === 400 && rSubB.json.error?.code === 'INVALID_TOKEN', 'User B dùng token của A → 400 INVALID_TOKEN');
  } finally {
    process.env.FEATURE_ADAPTIVE = realFlag;
    if (realSecret === undefined) delete process.env.AUTH_SECRET;
    section('Dọn dữ liệu test');
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.questionBankItem.deleteMany({ where: { questionText: `${marker} q` } });
    await prisma.knowledgeTopic.deleteMany({ where: { slug: { startsWith: slug } } });
    await prisma.category.deleteMany({ where: { id: cat.id } });
    await prisma.video.deleteMany({ where: { youtubeUrl: { startsWith: marker } } });
    await prisma.moderatedVideo.deleteMany({ where: { videoId: { startsWith: marker } } });
    await prisma.youtubeSearchCache.deleteMany({ where: { cacheKey } });
    const residue =
      (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
      (await prisma.questionBankItem.count({ where: { questionText: `${marker} q` } })) +
      (await prisma.knowledgeTopic.count({ where: { slug: { startsWith: slug } } })) +
      (await prisma.video.count({ where: { youtubeUrl: { startsWith: marker } } })) +
      (await prisma.moderatedVideo.count({ where: { videoId: { startsWith: marker } } })) +
      (await prisma.syncReceipt.count({ where: { userId: { in: userIds } } })) +
      (await prisma.youtubeSearchCache.count({ where: { cacheKey } }));
    assert(residue === 0, 'Không còn dữ liệu test', `residue=${residue}`);
    await prisma.$disconnect();
  }

  console.log(`\n📊 KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL (tổng ${passCount + failCount})`);
  if (failCount > 0) process.exit(1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
