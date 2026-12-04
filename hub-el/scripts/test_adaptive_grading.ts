import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/lib/jwt';
import { buildQuizAnswers } from '../src/lib/adaptive';
import { recordVideoQuiz, recordVideoQuizSafely } from '../src/services/adaptive/video-quiz.service';
import { saveQuizAttemptAction } from '../src/actions/quiz/attempt';
import { POST as submitRoute } from '../src/app/api/v1/videos/quiz/submit/route';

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

const marker = `Agr${Date.now()}`;
const slugMarker = marker.toLowerCase();
const videoKey = `${marker}vid`;
const otherVideoKey = `${marker}other`;
const userIds: string[] = [];

type FindMany = typeof prisma.questionBankItem.findMany;

async function newUser(suffix: string) {
  const u = await prisma.user.create({ data: { email: `${marker}${suffix}@test.local`, username: `${marker}${suffix}` } });
  userIds.push(u.id);
  return u;
}

async function quizSnapshot(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { xp: true, level: true, freeCoins: true, aiTokens: true, currentStreak: true, highestStreak: true, streakFreezes: true },
  });
  const stats = await prisma.userStats.findUnique({
    where: { userId },
    select: { totalQuizAttempts: true, correctQuizAnswers: true, totalVideoWatched: true },
  });
  const attempts = await prisma.quizAttempt.findMany({
    where: { userId },
    select: { score: true, correctCount: true, totalQuizzes: true, questionsData: true },
  });
  const progress = await prisma.userProgress.findMany({ where: { userId }, select: { isCompleted: true } });
  return JSON.stringify({ user, stats, attempts, progress });
}

const eventCount = (userId: string) => prisma.learningEvent.count({ where: { userId } });

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE GRADING TESTS (P4a shadow mode)');
  console.log('==================================================');

  const realFlag = process.env.FEATURE_ADAPTIVE;
  const realFindMany = prisma.questionBankItem.findMany;

  const tPointer = await prisma.knowledgeTopic.create({ data: { slug: `${slugMarker}-con-tro`, name: `${marker} Con trỏ` } });
  const tLoop = await prisma.knowledgeTopic.create({ data: { slug: `${slugMarker}-vong-lap`, name: `${marker} Vòng lặp` } });
  const options = JSON.stringify(['a', 'b', 'c', 'd']);
  const mk = (sourceRefId: string, topicId: number | null, correctIndex: number, difficulty = 3) =>
    prisma.questionBankItem.create({
      data: { sourceType: 'VIDEO', sourceRefId, topicId, difficulty, questionText: `${marker} q`, optionsJson: options, correctIndex },
    });
  const q1 = await mk(videoKey, tPointer.id, 0);
  const q2 = await mk(videoKey, tPointer.id, 1);
  const q3 = await mk(videoKey, tLoop.id, 2);
  const qNoTopic = await mk(videoKey, null, 3);
  const qOther = await mk(otherVideoKey, tLoop.id, 0);

  const quizzes = [
    { questionId: q1.id, correctAnswer: 'A' },
    { questionId: q2.id, correctAnswer: 'B' },
    { questionId: q3.id, correctAnswer: 'C' },
    { questionId: qNoTopic.id, correctAnswer: 'D' },
  ];
  const userAnswers = { 0: 'A', 1: 'C', 2: 'C', 3: 'D' };
  const answers = buildQuizAnswers(quizzes, userAnswers);

  try {
    section('1. buildQuizAnswers (client helper)');
    assert(JSON.stringify(answers) === JSON.stringify([
      { questionId: q1.id, selectedIndex: 0 },
      { questionId: q2.id, selectedIndex: 2 },
      { questionId: q3.id, selectedIndex: 2 },
      { questionId: qNoTopic.id, selectedIndex: 3 },
    ]), 'Đổi chữ cái A-D thành chỉ số 0-3');
    const partial = buildQuizAnswers([{ questionId: 7 }, { correctAnswer: 'A' }, { questionId: 9 }], { 0: 'b', 2: undefined });
    assert(JSON.stringify(partial) === JSON.stringify([{ questionId: 7, selectedIndex: 1 }, { questionId: 9, selectedIndex: null }]), 'Bỏ câu thiếu questionId, câu chưa chọn là null, chữ thường vẫn nhận');
    assert(buildQuizAnswers([{ correctAnswer: 'A' }], { 0: 'A' }) === undefined, 'Không câu nào có questionId → undefined (giữ request như cũ)');
    assert(buildQuizAnswers(null, {}) === undefined && buildQuizAnswers('x', null) === undefined, 'Đầu vào sai kiểu → undefined');
    assert(buildQuizAnswers([{ questionId: 1 }], { 0: 'E' })?.[0].selectedIndex === null, 'Chữ cái ngoài A-D → null');
    assert(buildQuizAnswers([{ questionId: -1 }, { questionId: 1.5 }, { questionId: '3' }], {}) === undefined, 'questionId không phải số nguyên dương → bỏ');
    const many = buildQuizAnswers(Array.from({ length: 150 }, (_, i) => ({ questionId: i + 1 })), {});
    assert(many?.length === 100, 'Tối đa 100 câu');

    section('2. recordVideoQuiz: cờ tắt / đầu vào không hợp lệ');
    const u0 = await newUser('u0');
    process.env.FEATURE_ADAPTIVE = 'false';
    assert((await recordVideoQuiz({ userId: u0.id, videoId: videoKey, answers, clientCorrectCount: 3, clientTotal: 4 })) === null, 'Cờ tắt → null');
    assert((await eventCount(u0.id)) === 0, 'Cờ tắt → không ghi event');
    process.env.FEATURE_ADAPTIVE = 'true';
    assert((await recordVideoQuiz({ userId: u0.id, videoId: videoKey, answers: undefined, clientCorrectCount: 0, clientTotal: 4 })) === null, 'Không có answers → null');
    assert((await recordVideoQuiz({ userId: u0.id, videoId: videoKey, answers: 'abc', clientCorrectCount: 0, clientTotal: 4 })) === null, 'answers không phải mảng → null');
    assert((await recordVideoQuiz({ userId: u0.id, videoId: videoKey, answers: [], clientCorrectCount: 0, clientTotal: 0 })) === null, 'answers rỗng → null');
    assert((await recordVideoQuiz({ userId: u0.id, videoId: '', answers, clientCorrectCount: 0, clientTotal: 4 })) === null, 'videoId rỗng → null');
    assert((await recordVideoQuiz({ userId: u0.id, videoId: `${marker}nope`, answers, clientCorrectCount: 0, clientTotal: 4 })) === null, 'Câu hỏi không thuộc video này → null');
    assert((await recordVideoQuiz({ userId: u0.id, videoId: videoKey, answers: [{ questionId: 999999999, selectedIndex: 0 }], clientCorrectCount: 0, clientTotal: 1 })) === null, 'questionId không tồn tại → null');
    assert((await eventCount(u0.id)) === 0, 'Các trường hợp trên không ghi event');

    section('3. recordVideoQuiz: chấm và ghi mastery');
    const u1 = await newUser('u1');
    const r1 = await recordVideoQuiz({ userId: u1.id, videoId: videoKey, answers, clientCorrectCount: 3, clientTotal: 4 });
    assert(r1 !== null && r1.correctCount === 3 && r1.totalQuestions === 4, 'Server chấm 3/4', JSON.stringify(r1 && { c: r1.correctCount, t: r1.totalQuestions }));
    assert(r1?.matchesClient === true, 'Khớp với số client gửi');
    assert(!!r1?.sessionId.startsWith('vq-'), 'sessionId dạng vq-<uuid>');
    const ev1 = await prisma.learningEvent.findMany({ where: { userId: u1.id }, orderBy: { id: 'asc' } });
    assert(ev1.length === 3, 'Chỉ ghi event cho câu có topic (3 câu)', `got ${ev1.length}`);
    assert(ev1.every((e) => e.source === 'VIDEO_QUIZ' && e.sessionId === r1?.sessionId), 'Event có source VIDEO_QUIZ và cùng sessionId');
    assert(JSON.stringify(ev1.map((e) => [e.questionId, e.isCorrect])) === JSON.stringify([[q1.id, true], [q2.id, false], [q3.id, true]]), 'Đúng/sai theo từng câu');
    const m1 = await prisma.userTopicMastery.findMany({ where: { userId: u1.id } });
    assert(m1.length === 2, 'Tạo mastery cho 2 chủ đề');
    assert(r1?.changes.length === 2, 'Trả về thay đổi của 2 chủ đề');
    assert((await prisma.masterySnapshot.count({ where: { userId: u1.id } })) === 2, 'Tạo 2 snapshot');

    const r1b = await recordVideoQuiz({ userId: u1.id, videoId: `https://www.youtube.com/watch?v=${videoKey}`, answers, clientCorrectCount: 3, clientTotal: 4 });
    assert(r1b !== null && r1b.totalQuestions === 4, 'videoId dạng URL chứa mã video vẫn nhận');
    assert(r1b?.sessionId !== r1?.sessionId, 'Mỗi lần nộp là một session mới');

    section('4. recordVideoQuiz: chống dữ liệu bẩn');
    const u2 = await newUser('u2');
    const dirty = [
      { questionId: String(q1.id), selectedIndex: 0 },
      { questionId: q1.id, selectedIndex: 1 },
      { questionId: q2.id, selectedIndex: 9 },
      { questionId: qOther.id, selectedIndex: 0 },
      null,
      { selectedIndex: 0 },
    ];
    const r2 = await recordVideoQuiz({ userId: u2.id, videoId: videoKey, answers: dirty, clientCorrectCount: 1000, clientTotal: 4 });
    assert(r2 !== null && r2.totalQuestions === 2, 'Chỉ chấm câu của đúng video (bỏ câu video khác)', `total=${r2?.totalQuestions}`);
    assert(r2?.correctCount === 1, 'questionId dạng chuỗi vẫn nhận, trùng thì lấy lần đầu, chỉ số sai → sai');
    assert(r2?.matchesClient === false, 'Client gửi 1000 câu đúng → đánh dấu lệch');
    assert((await prisma.learningEvent.count({ where: { userId: u2.id, questionId: qOther.id } })) === 0, 'Không ghi event cho câu của video khác');

    section('5. recordVideoQuizSafely: không bao giờ ném lỗi');
    const ghost = await recordVideoQuizSafely({ userId: 'khong-ton-tai', videoId: videoKey, answers, clientCorrectCount: 3, clientTotal: 4 });
    assert(ghost === null, 'User không tồn tại (lỗi khoá ngoại) → null, không ném lỗi');
    prisma.questionBankItem.findMany = (() => Promise.reject(new Error('boom'))) as unknown as FindMany;
    const boom = await recordVideoQuizSafely({ userId: u2.id, videoId: videoKey, answers, clientCorrectCount: 3, clientTotal: 4 });
    prisma.questionBankItem.findMany = realFindMany;
    assert(boom === null, 'DB lỗi → null, không ném lỗi');

    section('6. saveQuizAttemptAction: phần Quiz không đổi (so sánh 5 user)');
    const base = { videoId: videoKey, videoTitle: `${marker} video`, channelName: 'kênh', score: 3, correctCount: 3, totalQuizzes: 4, questionsData: quizzes };
    const sA = await newUser('sa');
    const sB = await newUser('sb');
    const sC = await newUser('sc');
    const sD = await newUser('sd');

    process.env.FEATURE_ADAPTIVE = 'false';
    const resA = await saveQuizAttemptAction({ ...base, userId: sA.id });
    const resB = await saveQuizAttemptAction({ ...base, userId: sB.id, answers });
    process.env.FEATURE_ADAPTIVE = 'true';
    const resC = await saveQuizAttemptAction({ ...base, userId: sC.id });
    const resD = await saveQuizAttemptAction({ ...base, userId: sD.id, answers });

    const responses = [resA, resB, resC, resD].map((r) => JSON.stringify(r));
    assert(resA.success === true, 'Nộp bài thành công', JSON.stringify(resA));
    assert(responses.every((r) => r === responses[0]), 'Response giống hệt nhau: cờ tắt/bật × có/không answers', responses.join(' | '));
    const snaps = await Promise.all([sA, sB, sC, sD].map((u) => quizSnapshot(u.id)));
    assert(snaps.every((s) => s === snaps[0]), 'DB phần Quiz giống hệt nhau (XP, xu, năng lượng, streak, stats, QuizAttempt, UserProgress)');
    const counts = await Promise.all([sA, sB, sC, sD].map((u) => eventCount(u.id)));
    assert(JSON.stringify(counts) === JSON.stringify([0, 0, 0, 3]), 'Chỉ khi cờ bật và có answers mới ghi event', JSON.stringify(counts));

    const sE = await newUser('se');
    prisma.questionBankItem.findMany = (() => Promise.reject(new Error('boom'))) as unknown as FindMany;
    const resE = await saveQuizAttemptAction({ ...base, userId: sE.id, answers });
    prisma.questionBankItem.findMany = realFindMany;
    assert(JSON.stringify(resE) === responses[0], 'Phần adaptive lỗi → nộp bài vẫn thành công như cũ');
    assert((await quizSnapshot(sE.id)) === snaps[0], 'Phần adaptive lỗi → DB phần Quiz vẫn như cũ');

    const sF = await newUser('sf');
    const sG = await newUser('sg');
    const lie = { ...base, score: 1000, correctCount: 1000 };
    process.env.FEATURE_ADAPTIVE = 'false';
    const resF = await saveQuizAttemptAction({ ...lie, userId: sF.id });
    process.env.FEATURE_ADAPTIVE = 'true';
    const resG = await saveQuizAttemptAction({ ...lie, userId: sG.id, answers });
    assert(JSON.stringify(resF) === JSON.stringify(resG), 'Chế độ ngầm: không thay điểm/thưởng do client gửi (P4b mới thay)');
    const evG = await prisma.learningEvent.findMany({ where: { userId: sG.id } });
    assert(evG.filter((e) => e.isCorrect).length === 2, 'Mastery vẫn ghi theo kết quả thật, không theo số client gửi');

    section('7. Route POST /api/v1/videos/quiz/submit');
    const sH = await newUser('sh');
    const tokenH = signAccessToken({ id: sH.id, email: sH.email });
    const post = (body: unknown, token?: string) =>
      submitRoute(new Request('http://localhost/api/v1/videos/quiz/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      }));
    const resH = await post({ ...base, answers }, tokenH);
    const jsonH = await resH.json();
    assert(resH.status === 200 && jsonH.success === true, 'Có answers → 200');
    assert(JSON.stringify(Object.keys(jsonH.data).sort()) === JSON.stringify(['correctCount', 'earnedCoins', 'earnedXP', 'score', 'totalQuizzes']), 'Response giữ nguyên các trường cũ, không thêm trường', JSON.stringify(jsonH.data));
    assert((await eventCount(sH.id)) === 3, 'Route chuyển tiếp answers → ghi event');
    const sI = await newUser('si');
    const resI = await post({ ...base }, signAccessToken({ id: sI.id, email: sI.email }));
    assert(resI.status === 200 && (await eventCount(sI.id)) === 0, 'Không có answers (mobile hiện tại) → 200, không ghi event');
    const resNoAuth = await post({ ...base, answers });
    assert(resNoAuth.status === 401, 'Thiếu token → 401 như cũ');
  } finally {
    prisma.questionBankItem.findMany = realFindMany;
    process.env.FEATURE_ADAPTIVE = realFlag;
    section('Dọn dữ liệu test');
    await prisma.quizAttempt.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.userProgress.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.questionBankItem.deleteMany({ where: { sourceRefId: { in: [videoKey, otherVideoKey] } } });
    await prisma.knowledgeTopic.deleteMany({ where: { slug: { startsWith: slugMarker } } });
    await prisma.video.deleteMany({ where: { youtubeUrl: { contains: marker } } });
    const residue =
      (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
      (await prisma.learningEvent.count({ where: { userId: { in: userIds } } })) +
      (await prisma.knowledgeTopic.count({ where: { slug: { startsWith: slugMarker } } })) +
      (await prisma.questionBankItem.count({ where: { sourceRefId: { in: [videoKey, otherVideoKey] } } })) +
      (await prisma.video.count({ where: { youtubeUrl: { contains: marker } } })) +
      (await prisma.quizAttempt.count({ where: { userId: { in: userIds } } }));
    assert(residue === 0, 'Không còn dữ liệu test', `residue=${residue}`);
    await prisma.$disconnect();
  }

  console.log(`\n==================================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS, ${failCount} FAIL`);
  console.log('==================================================');
  if (failCount > 0) process.exit(1);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
