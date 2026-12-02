import { Prisma } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { applySession, classifyMastery, createInitialState, MASTERY_STATUS, LEARNING_SOURCE } from '../src/lib/adaptive';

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
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

async function expectUniqueViolation(fn: () => Promise<unknown>, testName: string) {
  try {
    await fn();
    assert(false, testName, '(không bị chặn)');
  } catch (e) {
    assert(isUniqueViolation(e), testName, isUniqueViolation(e) ? '' : String(e));
  }
}

const marker = `adaptive-test-${Date.now()}`;

async function run() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE SCHEMA TESTS (DB thật, tự dọn dữ liệu)');
  console.log('==================================================');

  const user = await prisma.user.create({ data: { email: `${marker}@test.local`, username: marker } });
  const category = await prisma.category.create({ data: { name: `${marker}-category` } });
  const topicIds: number[] = [];
  const questionIds: number[] = [];

  try {
    const topic = await prisma.knowledgeTopic.create({
      data: { slug: `${marker}-con-tro-cpp`, name: 'Con trỏ C++', categoryId: category.id },
    });
    topicIds.push(topic.id);
    assert(topic.id > 0, 'Tạo KnowledgeTopic');

    await expectUniqueViolation(
      () => prisma.knowledgeTopic.create({ data: { slug: topic.slug, name: 'Trùng' } }),
      'Slug chủ đề là duy nhất'
    );

    const questions = await Promise.all(
      [0, 1, 2].map((i) =>
        prisma.questionBankItem.create({
          data: {
            sourceType: 'VIDEO',
            sourceRefId: marker,
            topicId: topic.id,
            difficulty: 3,
            questionText: `Câu hỏi ${i}`,
            optionsJson: JSON.stringify(['A', 'B', 'C', 'D']),
            correctIndex: i,
            explanation: 'Giải thích',
          },
        })
      )
    );
    questionIds.push(...questions.map((q) => q.id));
    assert(questions.length === 3 && questions[0].difficulty === 3, 'Tạo 3 câu trong QuestionBankItem');

    const sessions = [
      { id: `${marker}-s1`, correct: [false, false, true] },
      { id: `${marker}-s2`, correct: [true, true, true] },
    ];
    let state = createInitialState();
    for (const s of sessions) {
      const answeredAt = new Date();
      const answers = s.correct.map((isCorrect) => ({ isCorrect, difficulty: 3, sessionId: s.id, answeredAt }));
      const result = applySession(state, answers);
      state = result.state;

      await prisma.$transaction([
        prisma.learningEvent.createMany({
          data: s.correct.map((isCorrect, i) => ({
            userId: user.id,
            topicId: topic.id,
            questionId: questions[i].id,
            sessionId: s.id,
            source: LEARNING_SOURCE.VIDEO_QUIZ,
            difficulty: 3,
            isCorrect,
            answeredAt,
          })),
        }),
        prisma.userTopicMastery.upsert({
          where: { userId_topicId: { userId: user.id, topicId: topic.id } },
          create: {
            userId: user.id,
            topicId: topic.id,
            masteryScore: state.masteryScore,
            status: result.statusAfter,
            attemptsCount: state.attemptsCount,
            correctCount: state.correctCount,
            sessionsCount: state.sessionsCount,
            consecutiveWrong: state.consecutiveWrong,
            lastSessionId: state.lastSessionId,
            lastPracticedAt: state.lastPracticedAt,
          },
          update: {
            masteryScore: state.masteryScore,
            status: result.statusAfter,
            attemptsCount: state.attemptsCount,
            correctCount: state.correctCount,
            sessionsCount: state.sessionsCount,
            consecutiveWrong: state.consecutiveWrong,
            lastSessionId: state.lastSessionId,
            lastPracticedAt: state.lastPracticedAt,
          },
        }),
        prisma.masterySnapshot.create({
          data: {
            userId: user.id,
            topicId: topic.id,
            sessionId: s.id,
            scoreBefore: result.scoreBefore,
            scoreAfter: result.scoreAfter,
            status: result.statusAfter,
          },
        }),
      ]);
    }

    const events = await prisma.learningEvent.count({ where: { userId: user.id } });
    assert(events === 6, 'Ghi 6 LearningEvent qua 2 phiên', `(= ${events})`);

    const mastery = await prisma.userTopicMastery.findUnique({
      where: { userId_topicId: { userId: user.id, topicId: topic.id } },
      include: { topic: true },
    });
    assert(!!mastery && mastery.masteryScore === state.masteryScore, 'Điểm lưu DB khớp mastery engine', `(= ${mastery?.masteryScore})`);
    assert(mastery?.status === classifyMastery(state), 'Trạng thái lưu DB khớp engine', `(= ${mastery?.status})`);
    assert(mastery?.sessionsCount === 2 && mastery?.attemptsCount === 6, 'Upsert cập nhật đúng (2 phiên, 6 câu) - không tạo dòng trùng');
    assert(mastery?.topic.name === 'Con trỏ C++', 'Quan hệ mastery -> topic đọc được');

    const snapshots = await prisma.masterySnapshot.findMany({ where: { userId: user.id }, orderBy: { id: 'asc' } });
    assert(snapshots.length === 2, 'Ghi 2 MasterySnapshot');
    assert(snapshots[0].scoreAfter === snapshots[1].scoreBefore, 'Snapshot nối tiếp: sau phiên 1 = trước phiên 2');
    assert(snapshots[1].scoreAfter > snapshots[0].scoreAfter, 'Điểm tăng sau phiên 2', `(${snapshots[0].scoreAfter} -> ${snapshots[1].scoreAfter})`);

    await expectUniqueViolation(
      () => prisma.userTopicMastery.create({ data: { userId: user.id, topicId: topic.id } }),
      'Một user chỉ có 1 dòng mastery cho mỗi chủ đề'
    );

    const fresh = await prisma.userTopicMastery.create({
      data: {
        userId: user.id,
        topicId: (await prisma.knowledgeTopic.create({ data: { slug: `${marker}-mang`, name: 'Mảng' } })).id,
      },
    });
    topicIds.push(fresh.topicId);
    assert(fresh.masteryScore === 50 && fresh.status === MASTERY_STATUS.NEW, 'Giá trị mặc định mastery: 50 / NEW');

    await prisma.syncReceipt.create({ data: { clientOpId: `${marker}-op1`, userId: user.id, opType: 'QUIZ_SUBMIT', resultJson: '{}' } });
    await expectUniqueViolation(
      () => prisma.syncReceipt.create({ data: { clientOpId: `${marker}-op1`, userId: user.id, opType: 'QUIZ_SUBMIT' } }),
      'clientOpId trùng bị chặn (chống cộng thưởng 2 lần)'
    );

    await prisma.adaptiveInsightCache.create({ data: { userId: user.id, content: 'Nhận xét', basisHash: 'h1' } });
    await expectUniqueViolation(
      () => prisma.adaptiveInsightCache.create({ data: { userId: user.id, content: 'x', basisHash: 'h2' } }),
      'Mỗi user chỉ có 1 cache nhận xét AI'
    );

    const withRelations = await prisma.user.findUnique({
      where: { id: user.id },
      include: { topicMasteries: true, learningEvents: true, masterySnapshots: true, syncReceipts: true, adaptiveInsight: true },
    });
    assert(
      withRelations?.topicMasteries.length === 2 && withRelations.learningEvents.length === 6 && !!withRelations.adaptiveInsight,
      'Quan hệ ngược trên User hoạt động'
    );

    await prisma.user.delete({ where: { id: user.id } });
    const leftovers = await Promise.all([
      prisma.learningEvent.count({ where: { userId: user.id } }),
      prisma.userTopicMastery.count({ where: { userId: user.id } }),
      prisma.masterySnapshot.count({ where: { userId: user.id } }),
      prisma.syncReceipt.count({ where: { userId: user.id } }),
      prisma.adaptiveInsightCache.count({ where: { userId: user.id } }),
    ]);
    assert(leftovers.every((n) => n === 0), 'Xoá user -> dữ liệu học của user tự xoá theo', JSON.stringify(leftovers));
    assert((await prisma.knowledgeTopic.count({ where: { id: { in: topicIds } } })) === 2, 'Chủ đề dùng chung không bị xoá theo user');

    await prisma.category.delete({ where: { id: category.id } });
    const orphan = await prisma.knowledgeTopic.findUnique({ where: { id: topic.id } });
    assert(orphan?.categoryId === null, 'Xoá Category -> topic.categoryId = null');
  } finally {
    await prisma.user.deleteMany({ where: { email: `${marker}@test.local` } });
    await prisma.learningEvent.deleteMany({ where: { sessionId: { startsWith: marker } } });
    await prisma.questionBankItem.deleteMany({ where: { id: { in: questionIds } } });
    await prisma.knowledgeTopic.deleteMany({ where: { slug: { startsWith: marker } } });
    await prisma.category.deleteMany({ where: { name: { startsWith: marker } } });
  }

  const residue =
    (await prisma.knowledgeTopic.count({ where: { slug: { startsWith: marker } } })) +
    (await prisma.questionBankItem.count({ where: { sourceRefId: marker } })) +
    (await prisma.user.count({ where: { email: { startsWith: marker } } })) +
    (await prisma.category.count({ where: { name: { startsWith: marker } } }));
  assert(residue === 0, 'Dọn sạch dữ liệu test', `(còn ${residue})`);

  console.log('\n==================================================');
  console.log(`📊 KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL (tổng ${passCount + failCount})`);
  console.log('==================================================');
}

run()
  .catch((e) => {
    console.error('💥 Lỗi không mong muốn:', e);
    failCount++;
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(failCount > 0 ? 1 : 0);
  });
