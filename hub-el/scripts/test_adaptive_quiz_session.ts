import { prisma } from '../src/lib/prisma';
import {
  buildTopicClassifierPrompt,
  matchSessionAnswers,
  parseSessionQuestions,
  recordQuizSessionLearning,
  recordQuizSessionLearningSafely,
} from '../src/services/adaptive/quiz-session-learning.service';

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

const marker = `Aqs${Date.now()}`;
const slug = marker.toLowerCase();
const yt = (k: string) => `${marker}${k}`;
const userIds: string[] = [];

type Mode = { kind: 'topics'; topics: unknown } | { kind: 'throw' } | { kind: 'delay'; ms: number; topics: unknown };
const realFetch = globalThis.fetch;
let calls: string[] = [];
let queue: Mode[] = [];
globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? '{}'));
  calls.push(body?.contents?.[0]?.parts?.[0]?.text ?? '');
  const mode = queue.shift() ?? { kind: 'throw' };
  if (mode.kind === 'throw') throw new Error('network down');
  if (mode.kind === 'delay') await new Promise((r) => setTimeout(r, mode.ms));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ topics: mode.topics }) }] } }] }), { status: 200 });
}) as typeof fetch;
const reset = (q: Mode[] = []) => {
  calls = [];
  queue = q;
};

const storedQuestion = (id: string, correct: 'A' | 'B' | 'C' | 'D', extra: Record<string, unknown> = {}) => ({
  id,
  questionText: `${marker} Câu ${id}: Con trỏ trong C++ là gì?`,
  optionA: 'Biến lưu địa chỉ',
  optionB: 'Biến lưu giá trị',
  optionC: 'Một hàm',
  optionD: 'Một lớp',
  correctAnswer: correct,
  explanation: 'Con trỏ lưu địa chỉ bộ nhớ.',
  createdAt: new Date().toISOString(),
  ...extra,
});
const verified = (questionId: string, selectedOption: string, correctAnswer: string) => ({
  questionId,
  selectedOption,
  isCorrect: selectedOption === correctAnswer,
  correctAnswer,
  explanation: 'Con trỏ lưu địa chỉ bộ nhớ.',
  answeredAt: new Date().toISOString(),
});

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE QUIZ-SESSION ADAPTER TESTS');
  console.log('==================================================');
  const realFlag = process.env.FEATURE_ADAPTIVE;
  const realKeys = process.env.GEMINI_API_KEYS;
  process.env.GEMINI_API_KEYS = 'k1';
  process.env.FEATURE_ADAPTIVE = 'true';

  const cat = await prisma.category.create({ data: { name: `${marker} Lập trình C++` } });
  await prisma.video.create({ data: { youtubeUrl: yt('v1'), title: `${marker} video`, channelName: 'K', thumbnail: '', duration: 60, categoryId: cat.id } });
  const existingTopic = await prisma.knowledgeTopic.create({ data: { slug: `${slug}-con-tro`, name: `${marker} Con trỏ`, categoryId: cat.id } });
  const mkUser = async (s: string) => {
    const u = await prisma.user.create({ data: { email: `${marker}${s}@test.local`, username: `${marker}${s}` } });
    userIds.push(u.id);
    return u;
  };
  const userA = await mkUser('a');
  const userB = await mkUser('b');

  try {
    section('1. Đọc dữ liệu QuizSession (đúng cấu trúc nhánh TanThanh)');
    const qs = parseSessionQuestions([
      storedQuestion('q1', 'A', { difficultyLevel: 4 }),
      storedQuestion('q2', 'C'),
      storedQuestion('q1', 'B'),
      { ...storedQuestion('q3', 'A'), optionD: '' },
      { ...storedQuestion('q4', 'A'), correctAnswer: 'E' },
      'rác',
      null,
      storedQuestion('x'.repeat(60), 'A'),
    ], 2);
    assert(qs.length === 2 && qs[0].id === 'q1' && qs[1].id === 'q2', 'Bỏ câu trùng id, thiếu đáp án, đáp án sai, id quá dài, phần tử rác', `got ${qs.map((q) => q.id)}`);
    assert(qs[0].difficulty === 4 && qs[1].difficulty === 2, 'difficultyLevel riêng từng câu, không có thì dùng độ khó mặc định');
    assert(qs[0].correctIndex === 0 && qs[1].correctIndex === 2 && qs[0].options.length === 4, 'Đổi đáp án A-D sang chỉ số 0-3');
    assert(parseSessionQuestions('[]').length === 0 && parseSessionQuestions(undefined).length === 0, 'Dữ liệu không phải mảng → rỗng');
    const ans = matchSessionAnswers(qs, [verified('q1', 'B', 'A'), verified('q1', 'A', 'A'), verified('zz', 'A', 'A'), { questionId: 'q2', selectedOption: 'X' }, verified('q2', 'c', 'C')]);
    assert(ans.length === 2 && ans[0].selectedIndex === 1 && ans[1].selectedIndex === 2, 'Bỏ câu trả lời trùng, không có câu hỏi, lựa chọn sai; chấp nhận chữ thường');
    const prompt = buildTopicClassifierPrompt(qs, [`${marker} Con trỏ`]);
    assert(prompt.includes(`"${marker} Con trỏ"`) && prompt.includes('đúng 2 phần tử') && !prompt.includes('Biến lưu địa chỉ'), 'Prompt phân loại chỉ gửi đề bài và gợi ý chủ đề, không gửi đáp án');

    section('2. Ghi nhận một phiên đã nộp');
    const questions = [
      storedQuestion('s1q1', 'A', { difficultyLevel: 2 }),
      storedQuestion('s1q2', 'B', { difficultyLevel: 3 }),
      storedQuestion('s1q3', 'C', { difficultyLevel: 3 }),
      storedQuestion('s1q4', 'D', { difficultyLevel: 4 }),
    ];
    const answers = [verified('s1q1', 'B', 'A'), verified('s1q2', 'B', 'B'), verified('s1q3', 'A', 'C'), verified('s1q4', 'D', 'D')];
    reset([{ kind: 'topics', topics: [`${marker} con trỏ`, `${marker} Con trỏ`, `${marker} Mảng động`, `${marker} Mảng động`] }]);
    const r1 = await recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s1`, youtubeVideoId: yt('v1'), questions, verifiedAnswers: answers });
    assert(r1.status === 'RECORDED' && r1.recorded === 4 && r1.aiTopics === true, 'Ghi nhận 4 câu, chủ đề do AI phân loại', JSON.stringify({ ...r1, changes: undefined }));
    assert(calls.length === 1, 'Chỉ gọi AI 1 lần cho cả phiên');
    const bank = await prisma.questionBankItem.findMany({ where: { sourceRefId: yt('v1') }, orderBy: { id: 'asc' } });
    assert(bank.length === 4, 'Lưu 4 câu vào ngân hàng câu hỏi', `got ${bank.length}`);
    assert(bank.filter((b) => b.topicId === existingTopic.id).length === 2, 'Tên chủ đề khác hoa/thường → gộp vào chủ đề đã có');
    const newTopic = await prisma.knowledgeTopic.findFirst({ where: { name: `${marker} Mảng động` } });
    assert(!!newTopic && newTopic.categoryId === cat.id && bank.filter((b) => b.topicId === newTopic.id).length === 2, 'Chủ đề mới được tạo đúng danh mục của video');
    assert(bank.map((b) => b.difficulty).sort().join(',') === '2,3,3,4', 'Giữ độ khó riêng từng câu');
    const events = await prisma.learningEvent.findMany({ where: { userId: userA.id } });
    assert(events.length === 4 && events.every((e) => e.sessionId === `qs-${marker}s1` && e.source === 'VIDEO_QUIZ'), 'Ghi 4 LearningEvent với sessionId qs-<id>, nguồn VIDEO_QUIZ');
    assert(events.filter((e) => e.isCorrect).length === 2, 'Đúng 2/4 câu');
    const mastery = await prisma.userTopicMastery.findMany({ where: { userId: userA.id } });
    assert(mastery.length === 2 && mastery.every((m) => m.attemptsCount === 2), 'Cập nhật mastery 2 chủ đề');
    assert(r1.status === 'RECORDED' && r1.changes.length === 2, 'Trả về thay đổi mastery theo chủ đề');

    section('3. Gọi lại / gọi đồng thời');
    reset([{ kind: 'topics', topics: [] }]);
    const r2 = await recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s1`, youtubeVideoId: yt('v1'), questions, verifiedAnswers: answers });
    assert(r2.status === 'ALREADY_RECORDED' && calls.length === 0, 'Cùng phiên gọi lại → bỏ qua, không gọi AI');
    assert((await prisma.learningEvent.count({ where: { userId: userA.id } })) === 4 && (await prisma.questionBankItem.count({ where: { sourceRefId: yt('v1') } })) === 4, 'Không ghi thêm event hay câu hỏi');
    const q2 = [storedQuestion('s2q1', 'A'), storedQuestion('s2q2', 'A')];
    const a2 = [verified('s2q1', 'A', 'A'), verified('s2q2', 'A', 'A')];
    reset([{ kind: 'delay', ms: 300, topics: [`${marker} Con trỏ`, `${marker} Con trỏ`] }, { kind: 'delay', ms: 300, topics: [`${marker} Con trỏ`, `${marker} Con trỏ`] }]);
    const both = await Promise.all([
      recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s2`, youtubeVideoId: yt('v1'), questions: q2, verifiedAnswers: a2 }),
      recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s2`, youtubeVideoId: yt('v1'), questions: q2, verifiedAnswers: a2 }),
    ]);
    assert(both.filter((r) => r.status === 'RECORDED').length === 1 && both.filter((r) => r.status === 'ALREADY_RECORDED').length === 1, 'Hai lần gọi đồng thời → chỉ 1 lần ghi');
    assert((await prisma.learningEvent.count({ where: { sessionId: `qs-${marker}s2` } })) === 2, 'Phiên 2 có đúng 2 event');

    section('4. AI lỗi / trả sai');
    reset([{ kind: 'throw' }]);
    const r3 = await recordQuizSessionLearning({ userId: userB.id, sessionId: `${marker}s3`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s3q1', 'A')], verifiedAnswers: [verified('s3q1', 'A', 'A')] });
    assert(r3.status === 'RECORDED' && r3.recorded === 1 && r3.aiTopics === false, 'AI lỗi → vẫn ghi nhận với chủ đề mặc định');
    const fb = await prisma.learningEvent.findFirst({ where: { userId: userB.id }, include: { topic: true } });
    assert(!!fb && fb.topic.name.includes(`${marker} Lập trình C++`), 'Chủ đề mặc định theo danh mục video', fb?.topic.name ?? '');
    reset([{ kind: 'topics', topics: [`${marker} Con trỏ`] }]);
    const r4 = await recordQuizSessionLearning({ userId: userB.id, sessionId: `${marker}s4`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s4q1', 'A'), storedQuestion('s4q2', 'B')], verifiedAnswers: [verified('s4q1', 'A', 'A'), verified('s4q2', 'A', 'B')] });
    assert(r4.status === 'RECORDED' && r4.recorded === 2, 'AI trả thiếu phần tử → câu thiếu dùng chủ đề mặc định');
    reset([{ kind: 'topics', topics: 'không phải mảng' }]);
    const r5 = await recordQuizSessionLearning({ userId: userB.id, sessionId: `${marker}s5`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s5q1', 'A')], verifiedAnswers: [verified('s5q1', 'B', 'A')] });
    assert(r5.status === 'RECORDED' && r5.aiTopics === false, 'AI trả sai định dạng → chủ đề mặc định');

    section('5. Câu hỏi đã có sẵn topic');
    reset();
    const r6 = await recordQuizSessionLearning({ userId: userB.id, sessionId: `${marker}s6`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s6q1', 'A', { topic: `${marker} Con trỏ` })], verifiedAnswers: [verified('s6q1', 'A', 'A')] });
    assert(r6.status === 'RECORDED' && calls.length === 0, 'Có sẵn topic → không gọi AI');
    const ev6 = await prisma.learningEvent.findFirst({ where: { sessionId: `qs-${marker}s6` } });
    assert(ev6?.topicId === existingTopic.id, 'Dùng đúng topic có sẵn');

    section('6. isCorrect từ client/khác lệch');
    reset([{ kind: 'topics', topics: [`${marker} Con trỏ`] }]);
    await recordQuizSessionLearning({ userId: userB.id, sessionId: `${marker}s7`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s7q1', 'C')], verifiedAnswers: [{ questionId: 's7q1', selectedOption: 'A', isCorrect: true }] });
    const ev7 = await prisma.learningEvent.findFirst({ where: { sessionId: `qs-${marker}s7` } });
    assert(ev7?.isCorrect === false, 'Tự chấm theo đáp án lưu trên server, không tin isCorrect lệch');

    section('7. Trường hợp không ghi');
    process.env.FEATURE_ADAPTIVE = 'false';
    reset();
    const off = await recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s8`, youtubeVideoId: yt('v1'), questions, verifiedAnswers: answers });
    assert(off.status === 'DISABLED' && calls.length === 0, 'Cờ tắt → không làm gì');
    process.env.FEATURE_ADAPTIVE = 'true';
    const none = await recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s9`, youtubeVideoId: yt('v1'), questions, verifiedAnswers: [] });
    assert(none.status === 'NO_ANSWERS' && (await prisma.syncReceipt.count({ where: { clientOpId: `qsession:${marker}s9` } })) === 0, 'Không có câu trả lời → không tạo biên nhận');
    const bad = await recordQuizSessionLearningSafely({ userId: userA.id, sessionId: '', youtubeVideoId: yt('v1'), questions, verifiedAnswers: answers });
    assert(bad === null, 'Thiếu sessionId → bản Safely trả null, không ném lỗi');

    section('8. Lỗi giữa chừng không làm kẹt phiên');
    const realFind = prisma.questionBankItem.findMany;
    const failingDelegate = prisma.questionBankItem as unknown as { findMany: unknown };
    failingDelegate.findMany = () => Promise.reject(new Error("db down"));
    reset([{ kind: 'topics', topics: [`${marker} Con trỏ`] }]);
    const crashed = await recordQuizSessionLearningSafely({ userId: userA.id, sessionId: `${marker}s10`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s10q1', 'A')], verifiedAnswers: [verified('s10q1', 'A', 'A')] });
    failingDelegate.findMany = realFind;
    const eventsAfterCrash = await prisma.learningEvent.count({ where: { sessionId: `qs-${marker}s10` } });
    const receiptAfterCrash = await prisma.syncReceipt.count({ where: { clientOpId: `qsession:${marker}s10` } });
    console.log(`   (crashed=${crashed === null ? 'null' : crashed.status}, events=${eventsAfterCrash}, receipt=${receiptAfterCrash})`);
    assert(crashed === null && eventsAfterCrash === 0 && receiptAfterCrash === 0, 'Lỗi trước khi ghi event → xoá biên nhận để có thể ghi lại');
    reset([{ kind: 'topics', topics: [`${marker} Con trỏ`] }]);
    const retry = await recordQuizSessionLearning({ userId: userA.id, sessionId: `${marker}s10`, youtubeVideoId: yt('v1'), questions: [storedQuestion('s10q1', 'A')], verifiedAnswers: [verified('s10q1', 'A', 'A')] });
    assert(retry.status === "RECORDED", 'Gọi lại sau lỗi → ghi được đúng 1 lần');
    assert((await prisma.learningEvent.count({ where: { sessionId: `qs-${marker}s10` } })) === 1, 'Phiên 10 có đúng 1 event');

    section('9. Cô lập user');
    const evB = await prisma.learningEvent.findMany({ where: { userId: userB.id } });
    assert(evB.length > 0 && evB.every((e) => ['s3', 's4', 's5', 's6', 's7'].some((s) => e.sessionId === `qs-${marker}${s}`)), 'Event của B chỉ thuộc các phiên của B');
    assert((await prisma.learningEvent.count({ where: { userId: userA.id, sessionId: { in: [`qs-${marker}s3`, `qs-${marker}s4`] } } })) === 0, 'A không nhận event của phiên B');
  } finally {
    globalThis.fetch = realFetch;
    process.env.FEATURE_ADAPTIVE = realFlag;
    if (realKeys === undefined) delete process.env.GEMINI_API_KEYS; else process.env.GEMINI_API_KEYS = realKeys;
    section('Dọn dữ liệu test');
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.questionBankItem.deleteMany({ where: { sourceRefId: { startsWith: marker } } });
    await prisma.knowledgeTopic.deleteMany({ where: { OR: [{ slug: { startsWith: slug } }, { categoryId: cat.id }, { name: { startsWith: marker } }] } });
    await prisma.video.deleteMany({ where: { youtubeUrl: { startsWith: marker } } });
    await prisma.category.deleteMany({ where: { id: cat.id } });
    const residue =
      (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
      (await prisma.questionBankItem.count({ where: { sourceRefId: { startsWith: marker } } })) +
      (await prisma.knowledgeTopic.count({ where: { name: { contains: marker } } })) +
      (await prisma.syncReceipt.count({ where: { clientOpId: { startsWith: `qsession:${marker}` } } })) +
      (await prisma.video.count({ where: { youtubeUrl: { startsWith: marker } } }));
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
