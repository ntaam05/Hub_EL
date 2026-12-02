import {
  ADAPTIVE_CONFIG,
  MASTERY_STATUS,
  createInitialState,
  applyAnswer,
  applySession,
  classifyMastery,
  recomputeFromEvents,
  normalizeDifficulty,
  correctRate,
  toTopicSlug,
  normalizeTopicName,
  toLooseKey,
  matchExistingTopic,
  resolveTopic,
  fallbackTopicName,
  gradeAnswers,
  groupResultsByTopic,
  type AnswerInput,
  type TopicMasteryState,
} from '../src/lib/adaptive';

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
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const section = (t: string) => console.log(`\n--- ${t} ---`);

let clock = Date.UTC(2026, 11, 1);
function ans(isCorrect: boolean, difficulty: number | null = 3, sessionId = 's1'): AnswerInput {
  clock += 1000;
  return { isCorrect, difficulty, sessionId, answeredAt: new Date(clock) };
}
function run(answers: AnswerInput[], from: TopicMasteryState = createInitialState()) {
  return answers.reduce(applyAnswer, from);
}

section('1. Công thức mastery (giá trị tính tay)');
{
  const s0 = createInitialState();
  assert(s0.masteryScore === 50, 'Điểm khởi đầu = 50');
  assert(run([ans(true, 3)]).masteryScore === 62.5, 'Đúng câu độ khó 3: 50 -> 62.5');
  assert(run([ans(true, 5)]).masteryScore === 67.5, 'Đúng câu độ khó 5: 50 -> 67.5 (thưởng nhiều hơn)');
  assert(run([ans(true, 1)]).masteryScore === 57.5, 'Đúng câu độ khó 1: 50 -> 57.5 (thưởng ít hơn)');
  assert(run([ans(false, 5)]).masteryScore === 32.5, 'Sai câu độ khó 5: 50 -> 32.5');
  assert(run([ans(false, 1)]).masteryScore === 42.5, 'Sai câu độ khó 1: 50 -> 42.5');
  assert(run([ans(true, null)]).masteryScore === 60, 'Độ khó null -> mặc định 2: 50 -> 60');
  assert(run([ans(true, 3), ans(true, 3)]).masteryScore === 71.88, 'Hai câu đúng liên tiếp: 62.5 -> 71.88');
}

section('2. Chuẩn hoá độ khó');
{
  assert(normalizeDifficulty(0) === 1 && normalizeDifficulty(-9) === 1, 'Độ khó < 1 -> 1');
  assert(normalizeDifficulty(99) === 5, 'Độ khó > 5 -> 5');
  assert(normalizeDifficulty(3.6) === 4, 'Độ khó 3.6 -> làm tròn 4');
  assert(normalizeDifficulty('3') === 2 && normalizeDifficulty(NaN) === 2, 'Độ khó không phải số -> mặc định 2');
}

section('3. Biên điểm 0..100');
{
  const high = run(Array.from({ length: 200 }, () => ans(true, 5)));
  const low = run(Array.from({ length: 200 }, () => ans(false, 5)));
  assert(high.masteryScore <= 100 && high.masteryScore > 99, `200 câu đúng không vượt 100 (= ${high.masteryScore})`);
  assert(low.masteryScore >= 0 && low.masteryScore < 1, `200 câu sai không âm (= ${low.masteryScore})`);
}

section('4. Phân loại trạng thái');
{
  assert(classifyMastery(createInitialState()) === MASTERY_STATUS.NEW, 'Chưa làm câu nào -> NEW');
  assert(classifyMastery(run([ans(false, 5), ans(false, 5)])) === MASTERY_STATUS.NEW, '2 câu (dưới ngưỡng 3) -> NEW dù sai hết');

  const threeWrong = run([ans(false, 2), ans(false, 2), ans(false, 2)]);
  assert(classifyMastery(threeWrong) === MASTERY_STATUS.WEAK, `3 câu sai liên tiếp -> WEAK (M=${threeWrong.masteryScore})`);
  assert(threeWrong.consecutiveWrong === 3, 'Đếm sai liên tiếp = 3');

  const mixedLow = run([ans(false, 2), ans(true, 2), ans(false, 2)]);
  assert(mixedLow.masteryScore === 41.6, `Sai-Đúng-Sai (độ khó 2): M = 41.6`);
  assert(classifyMastery(mixedLow) === MASTERY_STATUS.WEAK, 'M < 60 và đủ 3 câu -> WEAK');

  const recovered = run([ans(true, 3)], threeWrong);
  assert(recovered.consecutiveWrong === 0, 'Trả lời đúng -> reset chuỗi sai liên tiếp');

  const mid = run([ans(true, 3), ans(false, 3), ans(true, 3), ans(true, 3)]);
  assert(
    mid.masteryScore >= 60 && mid.masteryScore < 80 && classifyMastery(mid) === MASTERY_STATUS.LEARNING,
    `Điểm 60..80 -> LEARNING (M=${mid.masteryScore})`
  );

  const oneSession = run(Array.from({ length: 5 }, () => ans(true, 5, 'A')));
  assert(oneSession.masteryScore >= 80, `5 câu khó đúng trong 1 phiên đạt M=${oneSession.masteryScore} >= 80`);
  assert(classifyMastery(oneSession) === MASTERY_STATUS.LEARNING, 'Nhưng chỉ 1 phiên -> chưa MASTERED (LEARNING)');

  const twoSessions = run([ans(true, 3, 'B')], oneSession);
  assert(twoSessions.sessionsCount === 2, 'Đếm phiên = 2');
  assert(classifyMastery(twoSessions) === MASTERY_STATUS.MASTERED, 'M >= 80, >= 5 câu, >= 2 phiên -> MASTERED');

  const fewAttempts = run([ans(true, 5, 'X'), ans(true, 5, 'Y'), ans(true, 5, 'Z'), ans(true, 5, 'W')]);
  assert(
    fewAttempts.masteryScore >= 80 && classifyMastery(fewAttempts) === MASTERY_STATUS.LEARNING,
    `M=${fewAttempts.masteryScore} nhưng chỉ 4 câu (< 5) -> chưa MASTERED`
  );

  const fallFromMastered = run([ans(false, 1, 'C'), ans(false, 1, 'C'), ans(false, 1, 'C')], twoSessions);
  assert(classifyMastery(fallFromMastered) === MASTERY_STATUS.WEAK, 'Đã MASTERED nhưng sai liên tiếp 3 câu -> WEAK (cảnh báo sớm)');
}

section('5. Đếm phiên, tỷ lệ đúng, thời điểm học gần nhất');
{
  const s = run([ans(true, 3, 'a'), ans(false, 3, 'a'), ans(true, 3, 'b'), ans(true, 3, 'c')]);
  assert(s.sessionsCount === 3, 'Phiên a, a, b, c -> 3 phiên');
  assert(s.attemptsCount === 4 && s.correctCount === 3, '4 câu, 3 đúng');
  assert(correctRate(s) === 75, 'Tỷ lệ đúng = 75%');
  assert(correctRate(createInitialState()) === 0, 'Tỷ lệ đúng khi chưa làm = 0 (không chia cho 0)');

  const late = ans(true, 3, 'x');
  const early: AnswerInput = { ...ans(true, 3, 'y'), answeredAt: new Date(Date.UTC(2020, 0, 1)) };
  const t = run([late, early]);
  assert(t.lastPracticedAt?.getTime() === late.answeredAt.getTime(), 'Bài offline đồng bộ muộn không làm lùi lastPracticedAt');
}

section('6. Tính bất biến (không sửa dữ liệu đầu vào)');
{
  const s0 = createInitialState();
  const snapshot = JSON.stringify(s0);
  applyAnswer(s0, ans(true));
  assert(JSON.stringify(s0) === snapshot, 'applyAnswer không làm thay đổi state cũ');

  const input = [ans(true), ans(false)];
  const before = JSON.stringify(input);
  applySession(null, [...input].reverse());
  assert(JSON.stringify(input) === before, 'applySession không làm thay đổi mảng đầu vào');
}

section('7. applySession (dữ liệu cho MasterySnapshot)');
{
  const a1 = ans(true, 3, 'S');
  const a2 = ans(true, 3, 'S');
  const r = applySession(null, [a2, a1]);
  assert(r.scoreBefore === 50 && r.scoreAfter === 71.88, `Trước 50 -> sau ${r.scoreAfter}`);
  assert(r.statusBefore === MASTERY_STATUS.NEW, 'Trạng thái trước = NEW');
  assert(r.state.sessionsCount === 1, 'Cùng 1 phiên -> sessionsCount = 1');
  const empty = applySession(r.state, []);
  assert(empty.scoreBefore === empty.scoreAfter, 'Phiên rỗng không đổi điểm');
}

section('8. Tính lại từ lịch sử LearningEvent');
{
  const events = [
    { ...ans(true, 3, 'p1'), topicId: 1, id: 1 },
    { ...ans(false, 4, 'p1'), topicId: 2, id: 2 },
    { ...ans(true, 2, 'p2'), topicId: 1, id: 3 },
    { ...ans(false, 1, 'p2'), topicId: 1, id: 4 },
    { ...ans(true, 5, 'p3'), topicId: 2, id: 5 },
  ];
  const map = recomputeFromEvents([...events].reverse());
  const incremental1 = run(events.filter((e) => e.topicId === 1));
  const incremental2 = run(events.filter((e) => e.topicId === 2));
  assert(map.size === 2, 'Tách đúng 2 chủ đề');
  assert(eq(map.get(1), incremental1), 'Chủ đề 1: tính lại = tính dần (thứ tự đầu vào bị đảo)');
  assert(eq(map.get(2), incremental2), 'Chủ đề 2: tính lại = tính dần');

  const sameTime = new Date(Date.UTC(2026, 0, 1));
  const tie = [
    { isCorrect: false, difficulty: 3, sessionId: 'q', answeredAt: sameTime, topicId: 9, id: 2 },
    { isCorrect: true, difficulty: 3, sessionId: 'q', answeredAt: sameTime, topicId: 9, id: 1 },
  ];
  assert(eq(recomputeFromEvents(tie).get(9), recomputeFromEvents([...tie].reverse()).get(9)), 'Trùng thời điểm -> sắp theo id, kết quả xác định');
}

section('9. Chuẩn hoá tên chủ đề');
{
  const variants = ['Con trỏ (C++)', 'con tro c++', '  CON TRỎ   (c++) ', 'Con-trỏ C++'];
  const slugs = variants.map(toTopicSlug);
  assert(slugs.every((s) => s === 'con-tro-cpp'), `Các biến thể -> "con-tro-cpp"`, JSON.stringify(slugs));
  assert(toTopicSlug('Đệ quy') === 'de-quy', 'Chữ đ -> d');
  assert(toTopicSlug('Lập trình C#') === 'lap-trinh-csharp', 'C# -> csharp');
  assert(toTopicSlug('Lập trình C') !== toTopicSlug('Lập trình C++'), 'C và C++ không bị gộp');
  assert(toTopicSlug('ASP.NET Core') === 'asp-dotnet-core', '.NET -> dotnet');
  assert(toTopicSlug('') === null && toTopicSlug('   ') === null, 'Chuỗi rỗng -> null');
  assert(toTopicSlug('!!!') === null, 'Chỉ có ký tự đặc biệt -> null');
  assert(toTopicSlug(123) === null && toTopicSlug(undefined) === null, 'Không phải chuỗi -> null');
  assert((toTopicSlug('a'.repeat(400)) ?? '').length <= 150, 'Slug tối đa 150 ký tự');
  assert(normalizeTopicName('  vòng   lặp  for ') === 'Vòng lặp for', 'Tên hiển thị: gộp khoảng trắng, viết hoa chữ đầu');
  assert((normalizeTopicName('x'.repeat(300)) ?? '').length === 150, 'Tên hiển thị tối đa 150 ký tự');
}

section('10. So khớp chủ đề đã có');
{
  const existing = [
    { slug: 'con-tro-cpp', name: 'Con trỏ C++' },
    { slug: 'mang-mot-chieu', name: 'Mảng một chiều' },
    { slug: 'ke-thua', name: 'Kế thừa' },
  ];
  assert(matchExistingTopic('con trỏ (c++)', existing)?.slug === 'con-tro-cpp', 'Khớp tuyệt đối theo slug');
  assert(matchExistingTopic('Con trỏ trong C++', existing)?.slug === 'con-tro-cpp', 'Khớp lỏng: bỏ từ nối "trong"');
  assert(matchExistingTopic('C++ con trỏ', existing)?.slug === 'con-tro-cpp', 'Khớp lỏng: không phụ thuộc thứ tự từ');
  assert(matchExistingTopic('Mảng hai chiều', existing) === null, 'Chủ đề khác nghĩa không bị gộp nhầm');
  assert(matchExistingTopic('', existing) === null, 'Tên rỗng -> không khớp');
  assert(toLooseKey('Kế thừa') === toLooseKey('Thừa kế'), 'Đảo từ vẫn cùng khoá lỏng');

  const r1 = resolveTopic('Con trỏ trong C++', existing);
  assert(r1.slug === 'con-tro-cpp' && r1.name === 'Con trỏ C++' && !r1.isNew, 'resolveTopic dùng lại chủ đề đã có (giữ tên gốc)');
  const r2 = resolveTopic('Đa hình', existing);
  assert(r2.slug === 'da-hinh' && r2.isNew, 'resolveTopic tạo chủ đề mới khi không khớp');
  const r3 = resolveTopic(undefined, existing, 'Lập trình Java');
  assert(r3.name === 'Tổng quan - Lập trình Java' && r3.slug === 'tong-quan-lap-trinh-java', 'Không có topic -> chủ đề dự phòng theo Category');
  assert(fallbackTopicName(null) === 'Tổng quan - Chung', 'Không có Category -> "Tổng quan - Chung"');
  const r4 = resolveTopic(null, [{ slug: 'tong-quan-chung', name: 'Tổng quan - Chung' }]);
  assert(!r4.isNew, 'Chủ đề dự phòng đã tồn tại -> không tạo trùng');
}

section('11. Chấm điểm phía server');
{
  const questions = [
    { id: 10, correctIndex: 0, optionsCount: 4, topicId: 1, difficulty: 2 },
    { id: 11, correctIndex: 2, optionsCount: 4, topicId: 1, difficulty: 3 },
    { id: 12, correctIndex: 3, optionsCount: 4, topicId: 2, difficulty: 4 },
    { id: 13, correctIndex: 1, optionsCount: 4, topicId: null, difficulty: null },
  ];

  const all = gradeAnswers(questions, [
    { questionId: 10, selectedIndex: 0 },
    { questionId: 11, selectedIndex: 2 },
    { questionId: 12, selectedIndex: 3 },
    { questionId: 13, selectedIndex: 1 },
  ]);
  assert(all.correctCount === 4 && all.scorePercent === 100, 'Đúng hết -> 4/4, 100%');

  const partial = gradeAnswers(questions, [
    { questionId: 10, selectedIndex: 0 },
    { questionId: 11, selectedIndex: 1 },
  ]);
  assert(partial.totalQuestions === 4, 'Tổng số câu do server quyết định (4), không phải số câu client gửi (2)');
  assert(partial.correctCount === 1 && partial.scorePercent === 25, 'Bỏ trống tính sai -> 1/4 = 25%');
  assert(partial.results[2].selectedIndex === null && !partial.results[2].isCorrect, 'Câu bỏ trống: selectedIndex = null');

  const dup = gradeAnswers(questions, [
    { questionId: 11, selectedIndex: 0 },
    { questionId: 11, selectedIndex: 2 },
  ]);
  assert(!dup.results[1].isCorrect && dup.ignoredAnswers === 1, 'Trả lời trùng 1 câu -> chỉ lấy lần đầu (chống đoán thử)');

  const foreign = gradeAnswers(questions, [{ questionId: 999, selectedIndex: 0 }]);
  assert(foreign.correctCount === 0 && foreign.ignoredAnswers === 1, 'Câu hỏi không thuộc bài thi -> bỏ qua');

  const invalid = gradeAnswers(questions, [
    { questionId: 10, selectedIndex: 7 },
    { questionId: 11, selectedIndex: -1 },
    { questionId: 12, selectedIndex: '3' },
    { questionId: '13', selectedIndex: 1 },
  ]);
  assert(!invalid.results[0].isCorrect && !invalid.results[1].isCorrect, 'Chỉ số đáp án ngoài phạm vi -> sai');
  assert(!invalid.results[2].isCorrect, 'selectedIndex dạng chuỗi -> không hợp lệ, tính sai');
  assert(invalid.results[3].isCorrect, 'questionId dạng chuỗi số vẫn được nhận');
  assert(invalid.ignoredAnswers === 3, 'Đếm 3 câu trả lời không hợp lệ');

  assert(gradeAnswers(questions, null).correctCount === 0, 'answers = null -> không lỗi, 0 điểm');
  assert(gradeAnswers(questions, 'hack' as unknown).correctCount === 0, 'answers sai kiểu -> không lỗi, 0 điểm');
  assert(gradeAnswers([], []).scorePercent === 0, 'Bài thi rỗng -> 0% (không chia cho 0)');

  const forged: unknown = [{ questionId: 10, selectedIndex: 0, score: 100, correctCount: 4 }];
  const cheat = gradeAnswers(questions, forged);
  assert(cheat.correctCount === 1, 'Trường score/correctCount giả mạo từ client bị bỏ qua');

  const groups = groupResultsByTopic(all.results);
  assert(groups.size === 2 && groups.get(1)?.length === 2 && groups.get(2)?.length === 1, 'Gom theo chủ đề: topic 1 có 2 câu, topic 2 có 1 câu; câu không topic bị loại');
}

section('12. Kịch bản tích hợp: chấm bài -> cập nhật mastery qua nhiều lần học');
{
  const q = [
    { id: 1, correctIndex: 0, optionsCount: 4, topicId: 7, difficulty: 3 },
    { id: 2, correctIndex: 1, optionsCount: 4, topicId: 7, difficulty: 3 },
    { id: 3, correctIndex: 2, optionsCount: 4, topicId: 7, difficulty: 3 },
  ];
  let state: TopicMasteryState | null = null;
  const history: string[] = [];
  const sessions = [
    [9, 9, 9],
    [0, 9, 2],
    [0, 1, 2],
    [0, 1, 2],
  ];
  sessions.forEach((picks, i) => {
    const graded = gradeAnswers(q, picks.map((p, k) => ({ questionId: k + 1, selectedIndex: p })));
    const answers = graded.results.map((r) => ans(r.isCorrect, r.difficulty, `session-${i + 1}`));
    const res = applySession(state, answers);
    state = res.state;
    history.push(`${res.statusAfter}(${res.scoreAfter})`);
  });
  console.log('   Tiến trình:', history.join(' -> '));
  assert(history[0].startsWith(MASTERY_STATUS.WEAK), 'Lần 1 sai hết -> WEAK');
  assert(!history[1].startsWith(MASTERY_STATUS.MASTERED), 'Lần 2 chưa thể MASTERED');
  assert(history[3].startsWith(MASTERY_STATUS.MASTERED), 'Lần 4 -> MASTERED');
  const scores = history.map((h) => Number(h.match(/\(([\d.]+)\)/)![1]));
  assert(scores[1] > scores[0] && scores[2] > scores[1] && scores[3] > scores[2], 'Điểm tăng dần qua từng lần học');
}

console.log('\n==================================================');
console.log(`📊 KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL (tổng ${passCount + failCount})`);
console.log(`   Cấu hình: α=${ADAPTIVE_CONFIG.learningRate}, MASTERED>=${ADAPTIVE_CONFIG.masteredScore}, WEAK<${ADAPTIVE_CONFIG.weakScore}`);
console.log('==================================================');
process.exit(failCount > 0 ? 1 : 0);
