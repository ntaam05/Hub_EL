import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/lib/jwt';
import { recordLearningEvents } from '../src/services/adaptive/mastery.service';
import { createOfflinePracticePack, createPractice, CLOCK_SKEW_MS, OFFLINE_PACK_TTL_MS, PracticeError, submitPractice } from '../src/services/adaptive/practice.service';
import { getOfflineManifest, getOfflineVocabulary, gradeLessonAnswer, parseLesson, UNGENERATED_LESSON } from '../src/services/offline/package.service';
import { processOfflineSync, SyncRequestError } from '../src/services/offline/sync.service';
import { GET as getManifestRoute } from '../src/app/api/v1/offline/manifest/route';
import { GET as getWikiRoute } from '../src/app/api/v1/offline/wiki/[cardId]/route';
import { GET as getVocabRoute } from '../src/app/api/v1/offline/vocabulary/route';
import { POST as postPackRoute } from '../src/app/api/v1/offline/practice-pack/route';
import { POST as postSyncRoute } from '../src/app/api/v1/offline/sync/route';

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

const marker = `Off${Date.now()}`;
const slug = marker.toLowerCase();
const userIds: string[] = [];
const cardIds: number[] = [];

type OfflineData = { lesson: { quizzes: unknown[] }; version: string; count: number; wikiCards: unknown[]; questions: unknown[]; results: unknown[]; serverTime: string };
type Json = { success: boolean; data: OfflineData; error?: { code: string } };
const call = async (res: Response | Promise<Response>) => {
  const r = await res;
  return { status: r.status, json: (await r.json()) as Json };
};
const req = (path: string, token?: string, body?: unknown) =>
  new Request(`http://localhost/api/v1/offline${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const params = (cardId: string) => ({ params: Promise.resolve({ cardId }) });

const lessonJson = (title: string) =>
  JSON.stringify({
    simplifiedText: `  ${title}: Albert Einstein phát triển thuyết tương đối.  `,
    vocabularies: [
      { word: 'relativity', pos: 'noun', meaning: 'thuyết tương đối', englishDesc: 'A theory by Einstein' },
      { word: '', meaning: 'thiếu từ' },
    ],
    quizzes: [
      { type: 'multiple_choice', question: 'Ai phát triển thuyết tương đối?', options: ['Newton', 'Einstein', 'Bohr', 'Curie'], correctAnswers: ['Einstein'], explanation: 'Einstein công bố năm 1905.' },
      { type: 'true_false', question: 'Einstein là nhà vật lý?', options: ['Đúng', 'Sai'], correctAnswers: 'Đúng', explanation: '' },
      { type: 'fill_blank', targetWord: 'relativity', question: 'Theory of ___', options: [], correctAnswers: ['Relativity'], explanation: 'relativity' },
      { type: 'multiple_choice', question: 'Đáp án không có trong lựa chọn', options: ['A', 'B'], correctAnswers: ['C'], explanation: '' },
      { type: 'multiple_choice', question: '', options: ['A', 'B'], correctAnswers: ['A'] },
    ],
  });

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING OFFLINE PACKAGE & SYNC TESTS');
  console.log('==================================================');
  const realAdaptive = process.env.FEATURE_ADAPTIVE;
  const realOffline = process.env.FEATURE_OFFLINE;
  const realSecret = process.env.AUTH_SECRET;
  if (!process.env.AUTH_SECRET && !process.env.NEXTAUTH_SECRET) process.env.AUTH_SECRET = `test-${marker}`;
  process.env.FEATURE_ADAPTIVE = 'true';
  process.env.FEATURE_OFFLINE = 'true';

  try {
  const mkUser = async (s: string) => {
    const u = await prisma.user.create({ data: { email: `${marker}${s}@test.local`, username: `${marker}${s}` } });
    userIds.push(u.id);
    return u;
  };
  const userA = await mkUser('a');
  const userB = await mkUser('b');
  const tokenA = signAccessToken({ id: userA.id, email: userA.email });
  const tokenB = signAccessToken({ id: userB.id, email: userB.email });

  const mkCard = async (title: string, aiContent: string, vocabCount: number) => {
    const card = await prisma.wikiCard.create({ data: { title: `${marker} ${title}`, wikiUrl: `https://test.local/${marker}/${title}`, rarity: "SR", aiContent, totalStars: 3 } });
    cardIds.push(card.id);
    if (vocabCount > 0) {
      await prisma.vocabulary.createMany({
        data: Array.from({ length: vocabCount }, (_, i) => ({ cardId: card.id, word: `${title.toLowerCase()}word${String(i).padStart(3, '0')}`, meaning: `nghĩa ${i}`, pos: 'noun' })),
      });
    }
    return card;
  };
  const cardLesson = await mkCard('Einstein', lessonJson('Einstein'), 70);
  const cardRaw = await mkCard('Newton', UNGENERATED_LESSON, 65);
  const cardOther = await mkCard('Curie', lessonJson('Curie'), 3);
  await prisma.userInventory.createMany({
    data: [
      { userId: userA.id, cardId: cardLesson.id, currentStar: 1 },
      { userId: userA.id, cardId: cardRaw.id },
      { userId: userB.id, cardId: cardOther.id },
    ],
  });

  const topic = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-ptr`, name: `${marker} Con trỏ` } });
  const qs: { id: number }[] = [];
  for (let i = 0; i < 8; i++) {
    qs.push(await prisma.questionBankItem.create({
      data: { sourceType: 'VIDEO', sourceRefId: `${marker}v`, topicId: topic.id, difficulty: 3, questionText: `${marker} q${i}`, optionsJson: JSON.stringify(['a', 'b', 'c', 'd']), correctIndex: i % 4, explanation: `giải thích ${i}` },
    }));
  }
  await recordLearningEvents({ userId: userA.id, sessionId: `${marker}-seed`, source: 'VIDEO_QUIZ', answers: [0, 1, 2].map((i) => ({ topicId: topic.id, questionId: qs[i].id, isCorrect: false, difficulty: 3 })) });
  const xpBefore = (await prisma.user.findUniqueOrThrow({ where: { id: userA.id } })).xp;

    section('1. Đọc bài học Wiki (aiContent)');
    const lesson = parseLesson(lessonJson('X'));
    assert(!!lesson && lesson.simplifiedText === 'X: Albert Einstein phát triển thuyết tương đối.', 'Đọc bài đọc, cắt khoảng trắng hai đầu');
    assert(lesson?.vocabularies.length === 1, 'Bỏ từ vựng thiếu từ/nghĩa');
    assert(lesson?.quizzes.length === 3, 'Giữ 3 câu hợp lệ, bỏ câu đáp án không nằm trong lựa chọn và câu thiếu đề', `got ${lesson?.quizzes.length}`);
    assert(lesson?.quizzes.map((q) => q.answerMode).join(',') === 'CHOICE,CHOICE,TEXT', 'Phân loại câu chọn đáp án / câu gõ chữ giống quy tắc nhóm');
    assert(lesson?.quizzes[1].correctAnswers.join() === 'Đúng', 'correctAnswers dạng chuỗi được đổi thành mảng');
    assert(parseLesson(UNGENERATED_LESSON) === null && parseLesson('{hỏng') === null && parseLesson(null) === null && parseLesson('{"simplifiedText":""}') === null, 'Chưa generate / JSON hỏng / rỗng → null');
    const q0 = lesson!.quizzes[0];
    const q2 = lesson!.quizzes[2];
    assert(gradeLessonAnswer(q0, 1) && !gradeLessonAnswer(q0, 0) && gradeLessonAnswer(q0, ' einstein ') && !gradeLessonAnswer(q0, 9), 'Chấm câu chọn: theo vị trí hoặc chữ, không phân biệt hoa thường');
    assert(gradeLessonAnswer(q2, 'RELATIVITY') && !gradeLessonAnswer(q2, '') && !gradeLessonAnswer(q2, 0), 'Chấm câu gõ chữ: so khớp không phân biệt hoa thường, rỗng là sai');

    section('2. Từ vựng và danh mục offline');
    const vocab = await getOfflineVocabulary(userA.id);
    assert(vocab.count === 135 && vocab.items.length === 135, 'Lấy đủ 135 từ qua nhiều trang (service nhóm giới hạn 100/trang)', `got ${vocab.count}`);
    assert(vocab.items.every((v) => v.cardTitle.startsWith(marker) && v.cardId !== cardOther.id), 'Chỉ có từ vựng của thẻ mình sở hữu');
    assert(vocab.version === (await getOfflineVocabulary(userA.id)).version, 'version ổn định khi dữ liệu không đổi');
    await prisma.vocabulary.create({ data: { cardId: cardLesson.id, word: 'zzznew', meaning: 'mới' } });
    assert(vocab.version !== (await getOfflineVocabulary(userA.id)).version, 'Thêm từ mới → version đổi (mobile biết cần tải lại)');
    const manifest = await getOfflineManifest(userA.id);
    assert(manifest.wikiCards.length === 2 && manifest.vocabulary.count === 136, 'Danh mục: 2 thẻ, 136 từ');
    const mLesson = manifest.wikiCards.find((c) => c.cardId === cardLesson.id);
    const mRaw = manifest.wikiCards.find((c) => c.cardId === cardRaw.id);
    assert(mLesson?.hasLesson === true && !!mLesson.version && mRaw?.hasLesson === false && mRaw.version === null, 'Thẻ chưa có bài học được đánh dấu hasLesson=false');
    assert(!('lesson' in (mLesson as object)), 'Danh mục không kèm nội dung bài học (nhẹ)');
    assert(manifest.practice.available === true && (await getOfflineManifest(userB.id)).practice.available === false, 'practice.available đúng theo chủ đề yếu');

    section('3. API gói Wiki / từ vựng');
    const wOk = await call(getWikiRoute(req(`/wiki/${cardLesson.id}`, tokenA), params(String(cardLesson.id))));
    assert(wOk.status === 200 && wOk.json.data.lesson.quizzes.length === 3 && wOk.json.data.version === mLesson?.version, 'Thẻ có bài học → 200, version khớp danh mục');
    assert((await call(getWikiRoute(req(`/wiki/${cardRaw.id}`, tokenA), params(String(cardRaw.id))))).json.error?.code === 'LESSON_NOT_READY', 'Thẻ chưa có bài học → 409 LESSON_NOT_READY');
    assert((await call(getWikiRoute(req(`/wiki/${cardOther.id}`, tokenA), params(String(cardOther.id))))).status === 404, 'Thẻ của người khác → 404');
    assert((await call(getWikiRoute(req('/wiki/abc', tokenA), params('abc')))).status === 400, 'cardId sai → 400');
    const vOk = await call(getVocabRoute(req('/vocabulary', tokenA)));
    assert(vOk.status === 200 && vOk.json.data.count === 136, 'GET /offline/vocabulary → 200');
    const mOk = await call(getManifestRoute(req('/manifest', tokenA)));
    assert(mOk.status === 200 && mOk.json.data.wikiCards.length === 2, 'GET /offline/manifest → 200');

    section('4. Gói luyện tập offline');
    const t0 = Date.now();
    const pack = await createOfflinePracticePack(userA.id, { size: 5 }, t0);
    assert(pack.questions.length === 5 && pack.questions.every((q) => typeof q.correctIndex === 'number' && q.explanation !== undefined), 'Gói có đáp án và lời giải để chấm trên máy');
    assert(new Date(pack.expiresAt).getTime() - new Date(pack.issuedAt).getTime() === OFFLINE_PACK_TTL_MS, 'Hạn gói 7 ngày');
    const onlineSet = await createPractice(userA.id, { size: 3 });
    assert(!('correctIndex' in onlineSet.questions[0]), 'Bài luyện online vẫn không lộ đáp án');
    let err = '';
    try { await submitPractice(userA.id, pack.packToken, []); } catch (e) { err = e instanceof PracticeError ? e.code : 'other'; }
    assert(err === 'INVALID_TOKEN', 'Gói offline không nộp được qua API online');
    err = '';
    try { await submitPractice(userA.id, onlineSet.practiceToken, [], { completedAt: new Date() }); } catch (e) { err = e instanceof PracticeError ? e.code : 'other'; }
    assert(err === 'INVALID_TOKEN', 'Token online không nộp được qua đồng bộ offline');
    const rPack = await call(postPackRoute(req('/practice-pack', tokenA, { size: 4 })));
    assert(rPack.status === 200 && rPack.json.data.questions.length === 4, 'POST /offline/practice-pack → 200');
    assert((await call(postPackRoute(req('/practice-pack', tokenB, {})))).json.error?.code === 'NO_TOPICS', 'User chưa có chủ đề yếu → 422 NO_TOPICS');

    section('5. Đồng bộ kết quả');
    const answersAll = pack.questions.map((q) => ({ questionId: q.questionId, selectedIndex: q.correctIndex }));
    const completedAt = new Date(t0 + 60 * 60 * 1000);
    const syncNow = t0 + 3 * 24 * 60 * 60 * 1000;
    const s1 = await processOfflineSync(userA.id, { operations: [{ opId: 'op-1', type: 'PRACTICE_RESULT', packToken: pack.packToken, answers: answersAll, completedAt: completedAt.toISOString() }] }, syncNow);
    assert(s1.results[0].status === 'APPLIED' && s1.results[0].result?.correctCount === 5, 'Đồng bộ 3 ngày sau → APPLIED, đúng 5/5', JSON.stringify(s1.results[0].status));
    const evs = await prisma.learningEvent.findMany({ where: { userId: userA.id, sessionId: `pr-${pack.packId}` } });
    assert(evs.length === 5 && evs.every((e) => e.source === 'PRACTICE' && e.answeredAt.getTime() === completedAt.getTime()), 'Ghi 5 event PRACTICE theo thời điểm làm bài thật');
    assert((s1.results[0].result?.changes.length ?? 0) === 1, 'Trả về thay đổi mastery');
    const s2 = await processOfflineSync(userA.id, { operations: [{ opId: 'op-2', type: 'PRACTICE_RESULT', packToken: pack.packToken, answers: answersAll.map((a) => ({ ...a, selectedIndex: 0 })), completedAt: completedAt.toISOString() }] }, syncNow);
    assert(s2.results[0].status === 'DUPLICATE' && s2.results[0].result?.correctCount === 5, 'Cùng gói gửi lại (opId khác, đáp án khác) → DUPLICATE, giữ kết quả cũ');
    assert((await prisma.learningEvent.count({ where: { sessionId: `pr-${pack.packId}` } })) === 5, 'Không ghi thêm event');

    const p2 = await createOfflinePracticePack(userA.id, { topicIds: [topic.id], size: 3 }, t0);
    const op = (opId: string, packToken: string, at: number) => ({ opId, type: 'PRACTICE_RESULT', packToken, answers: [], completedAt: new Date(at).toISOString() });
    const late = await processOfflineSync(userA.id, { operations: [op('late', p2.packToken, t0 + OFFLINE_PACK_TTL_MS + CLOCK_SKEW_MS + 60000)] }, t0 + OFFLINE_PACK_TTL_MS + 2 * CLOCK_SKEW_MS + 60000);
    assert(late.results[0].status === 'REJECTED' && late.results[0].code === 'TOKEN_EXPIRED', 'Làm bài sau khi gói hết hạn → REJECTED TOKEN_EXPIRED');
    const future = await processOfflineSync(userA.id, { operations: [op('future', p2.packToken, t0 + 60 * 60 * 1000)] }, t0);
    assert(future.results[0].code === 'INVALID_TIME', 'Thời điểm làm bài ở tương lai → INVALID_TIME');
    const before = await processOfflineSync(userA.id, { operations: [op('before', p2.packToken, t0 - CLOCK_SKEW_MS - 60000)] }, t0 + 60000);
    assert(before.results[0].code === 'INVALID_TIME', 'Làm bài trước khi tải gói → INVALID_TIME');
    const skew = await processOfflineSync(userA.id, { operations: [op('skew', p2.packToken, t0 + 2 * 60000)] }, t0);
    assert(skew.results[0].status === 'APPLIED', 'Đồng hồ máy lệch 2 phút vẫn chấp nhận (cho lệch 5 phút)');
    const p3 = await createOfflinePracticePack(userA.id, { topicIds: [topic.id], size: 3 }, t0);
    const other = await processOfflineSync(userB.id, { operations: [op('stolen', p3.packToken, t0 + 1000)] }, t0 + 2000);
    assert(other.results[0].code === 'INVALID_TOKEN', 'Dùng gói của người khác → INVALID_TOKEN');
    const tampered = p3.packToken.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    const bad = await processOfflineSync(userA.id, { operations: [op('tamper', tampered, t0 + 1000)] }, t0 + 2000);
    assert(bad.results[0].code === 'INVALID_TOKEN', 'Sửa token → INVALID_TOKEN');

    section('6. Lô nhiều thao tác');
    const p4 = await createOfflinePracticePack(userA.id, { topicIds: [topic.id], size: 3 }, t0);
    const batch = await processOfflineSync(userA.id, {
      operations: [
        op('ok', p4.packToken, t0 + 1000),
        op('ok', p4.packToken, t0 + 1000),
        { opId: '', type: 'PRACTICE_RESULT' },
        { opId: 'x'.repeat(65), type: 'PRACTICE_RESULT' },
        { opId: 'unk', type: 'WIKI_RESULT' },
        { opId: 'noans', type: 'PRACTICE_RESULT', packToken: p4.packToken, completedAt: new Date(t0).toISOString() },
        { opId: 'notime', type: 'PRACTICE_RESULT', packToken: p4.packToken, answers: [] },
        'rác',
      ],
    }, t0 + 2000);
    const st = batch.results.map((r) => `${r.status}:${r.code ?? ''}`);
    assert(batch.results.length === 8, 'Mỗi thao tác đều có kết quả', JSON.stringify(st));
    assert(st[0] === 'APPLIED:' && st[1] === 'DUPLICATE:DUPLICATE_IN_BATCH', 'Thao tác lặp trong cùng lô → DUPLICATE');
    assert(st[2] === 'REJECTED:INVALID_OP_ID' && st[3] === 'REJECTED:INVALID_OP_ID' && st[7] === 'REJECTED:INVALID_OP_ID', 'opId rỗng / quá dài / phần tử rác → REJECTED');
    assert(st[4] === 'REJECTED:UNSUPPORTED_TYPE' && st[5] === 'REJECTED:INVALID_BODY' && st[6] === 'REJECTED:INVALID_TIME', 'Loại lạ / thiếu answers / thiếu thời điểm → REJECTED');

    section('7. Lỗi tạm thời → RETRY');
    const p5 = await createOfflinePracticePack(userA.id, { topicIds: [topic.id], size: 3 }, t0);
    await prisma.syncReceipt.create({ data: { clientOpId: `practice:${p5.packId}`, userId: userA.id, opType: 'PRACTICE_SUBMIT', resultJson: 'PENDING' } });
    const busy = await processOfflineSync(userA.id, { operations: [op('busy', p5.packToken, t0 + 1000)] }, t0 + 2000);
    assert(busy.results[0].status === 'RETRY' && busy.results[0].code === 'IN_PROGRESS', 'Đang chấm dở → RETRY (giữ trong hàng đợi)');
    process.env.FEATURE_ADAPTIVE = 'false';
    const p6 = await createOfflinePracticePack(userA.id, { topicIds: [topic.id], size: 3 }, t0).catch(() => null);
    const off = await processOfflineSync(userA.id, { operations: [op('off', p4.packToken, t0 + 1000)] }, t0 + 2000);
    process.env.FEATURE_ADAPTIVE = 'true';
    assert(off.results[0].status === 'RETRY' && off.results[0].code === 'FEATURE_DISABLED', 'Adaptive tắt → RETRY, không làm mất dữ liệu của người học');
    assert(p6 !== null, 'Tạo gói không phụ thuộc cờ ở tầng service');

    section('8. API đồng bộ');
    let thrown = '';
    try { await processOfflineSync(userA.id, { operations: 'x' }); } catch (e) { thrown = e instanceof SyncRequestError ? e.code : 'other'; }
    assert(thrown === 'INVALID_BODY', 'operations không phải mảng → INVALID_BODY');
    const tooMany = await call(postSyncRoute(req('/sync', tokenA, { operations: Array.from({ length: 21 }, (_, i) => ({ opId: `m${i}` })) })));
    assert(tooMany.status === 413 && tooMany.json.error?.code === 'TOO_MANY_OPERATIONS', 'Quá 20 thao tác → 413');
    assert((await call(postSyncRoute(req('/sync', tokenA, '{hỏng')))).status === 400, 'Body hỏng → 400');
    assert((await call(postSyncRoute(req('/sync', undefined, { operations: [] })))).status === 401, 'Không có token → 401');
    const emptyOk = await call(postSyncRoute(req('/sync', tokenA, { operations: [] })));
    assert(emptyOk.status === 200 && Array.isArray(emptyOk.json.data.results) && typeof emptyOk.json.data.serverTime === 'string', 'Lô rỗng → 200, có serverTime');
    process.env.FEATURE_OFFLINE = 'false';
    const offRoutes = [
      await call(getManifestRoute(req('/manifest', tokenA))),
      await call(getVocabRoute(req('/vocabulary', tokenA))),
      await call(getWikiRoute(req(`/wiki/${cardLesson.id}`, tokenA), params(String(cardLesson.id)))),
      await call(postPackRoute(req('/practice-pack', tokenA, {}))),
      await call(postSyncRoute(req('/sync', tokenA, { operations: [] }))),
    ];
    process.env.FEATURE_OFFLINE = 'true';
    assert(offRoutes.every((r) => r.status === 404 && r.json.error?.code === 'FEATURE_DISABLED'), 'Cờ FEATURE_OFFLINE tắt → mọi API offline trả 404');

    section('9. Không ảnh hưởng hệ thống thưởng');
    const xpAfter = (await prisma.user.findUniqueOrThrow({ where: { id: userA.id } })).xp;
    assert(xpAfter === xpBefore, 'Không cộng EXP khi đồng bộ gói luyện tập', `${xpBefore} → ${xpAfter}`);
  } finally {
    process.env.FEATURE_ADAPTIVE = realAdaptive;
    process.env.FEATURE_OFFLINE = realOffline;
    if (realSecret === undefined) delete process.env.AUTH_SECRET;
    section('Dọn dữ liệu test');
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.wikiCard.deleteMany({ where: { id: { in: cardIds } } });
    await prisma.questionBankItem.deleteMany({ where: { sourceRefId: `${marker}v` } });
    await prisma.knowledgeTopic.deleteMany({ where: { slug: { startsWith: slug } } });
    const residue =
      (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
      (await prisma.wikiCard.count({ where: { title: { startsWith: marker } } })) +
      (await prisma.vocabulary.count({ where: { cardId: { in: cardIds } } })) +
      (await prisma.questionBankItem.count({ where: { sourceRefId: `${marker}v` } })) +
      (await prisma.syncReceipt.count({ where: { userId: { in: userIds } } })) +
      (await prisma.knowledgeTopic.count({ where: { slug: { startsWith: slug } } }));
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
