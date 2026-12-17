import { prisma } from '../src/lib/prisma';
import { generateQuizService } from '../src/lib/quiz/gemini';
import {
  parseCorrectIndex,
  parseGeneratedQuestion,
  sanitizeTopicHints,
  buildTopicPromptRules,
  MAX_TOPIC_HINTS,
} from '../src/lib/adaptive';
import {
  prepareAdaptiveQuizContext,
  attachQuestionBankSafely,
  toPromptOptions,
  type AdaptiveQuizContext,
} from '../src/services/adaptive/question-bank.service';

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

const marker = `Aqb${Date.now()}`;
const slugMarker = marker.toLowerCase();
const sampleQuestion = (overrides: Record<string, unknown> = {}) => ({
  questionText: 'int *p; p là gì?',
  optionA: 'Biến số nguyên',
  optionB: 'Con trỏ tới int',
  optionC: 'Mảng',
  optionD: 'Hàm',
  correctAnswer: 'B',
  explanation: 'p lưu địa chỉ của biến int',
  ...overrides,
});

function partA() {
  section('A. Đọc câu hỏi AI trả về');
  const opts = ['Biến số nguyên', 'Con trỏ tới int', 'Mảng', 'Hàm'];
  assert(parseCorrectIndex('B', opts) === 1, 'Đáp án "B" -> 1');
  assert(parseCorrectIndex('b', opts) === 1, 'Đáp án chữ thường "b" -> 1');
  assert(parseCorrectIndex('C. Mảng', opts) === 2, 'Đáp án "C. Mảng" -> 2');
  assert(parseCorrectIndex('D)', opts) === 3, 'Đáp án "D)" -> 3');
  assert(parseCorrectIndex('Con trỏ tới int', opts) === 1, 'Đáp án ghi nguyên văn nội dung -> 1');
  assert(parseCorrectIndex('E', opts) === null, 'Đáp án "E" -> null');
  assert(parseCorrectIndex('', opts) === null && parseCorrectIndex(undefined, opts) === null, 'Đáp án rỗng -> null');
  assert(parseCorrectIndex('Không có', opts) === null, 'Đáp án không khớp lựa chọn nào -> null');

  const p = parseGeneratedQuestion(sampleQuestion({ topic: 'Con trỏ C++' }));
  assert(!!p && p.correctIndex === 1 && p.options.length === 4 && p.topic === 'Con trỏ C++', 'Câu hỏi chuẩn được đọc đủ, giữ topic');
  const prefixed = parseGeneratedQuestion(sampleQuestion({ optionA: 'A. Biến số nguyên', correctAnswer: 'A' }));
  assert(prefixed?.options[0] === 'Biến số nguyên', 'Bỏ tiền tố "A." trong nội dung đáp án');
  const arr = parseGeneratedQuestion({ question: 'Q', options: ['x', 'y', 'z', 'w'], answer: 'z' });
  assert(arr?.correctIndex === 2, 'Dạng options mảng + answer nguyên văn');
  assert(parseGeneratedQuestion(sampleQuestion({ questionText: '' })) === null, 'Thiếu nội dung câu hỏi -> null');
  assert(parseGeneratedQuestion(sampleQuestion({ correctAnswer: 'Z' })) === null, 'Đáp án không hợp lệ -> null');
  assert(parseGeneratedQuestion({ questionText: 'Q', optionA: 'a' }) === null, 'Ít hơn 2 lựa chọn -> null');
  assert(parseGeneratedQuestion(sampleQuestion({ correctAnswer: 'C', optionC: '' })) === null, 'Đáp án đúng trỏ vào lựa chọn rỗng -> null');
  assert(parseGeneratedQuestion(null) === null && parseGeneratedQuestion('x') === null && parseGeneratedQuestion([1]) === null, 'Không phải object -> null');

  const hints = sanitizeTopicHints(['  con trỏ ', 'Con trỏ', 'Mảng\n"tiêm"', 42, '', ...Array.from({ length: 60 }, (_, i) => `T${i}`)]);
  assert(hints[0] === 'Con trỏ' && hints.filter((h) => h.toLowerCase() === 'con trỏ').length === 1, 'Gợi ý: chuẩn hoá và bỏ trùng');
  assert(hints.includes("Mảng 'tiêm'"), 'Gợi ý: bỏ xuống dòng, đổi dấu " để không phá prompt');
  assert(hints.length === MAX_TOPIC_HINTS, `Gợi ý: tối đa ${MAX_TOPIC_HINTS}`);
  assert(sanitizeTopicHints('x') .length === 0, 'Gợi ý không phải mảng -> rỗng');

  const rulesNoHints = buildTopicPromptRules({});
  const rulesHints = buildTopicPromptRules({ topicHints: ['Con trỏ C++'] });
  assert(rulesNoHints.includes('"topic"') && !rulesNoHints.includes('danh sách'), 'Luật prompt không gợi ý: chỉ yêu cầu trường topic');
  assert(rulesHints.includes('"Con trỏ C++"'), 'Luật prompt có gợi ý: liệt kê chủ đề đã có');
}

async function partB() {
  section('B. Prompt Gemini (fetch giả, không tốn quota)');
  const realFetch = globalThis.fetch;
  const realKeys = process.env.GEMINI_API_KEYS;
  const prompts: string[] = [];
  let reply: unknown = [sampleQuestion()];
  process.env.GEMINI_API_KEYS = 'fake-key';
  globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
    prompts.push(JSON.parse(init?.body ?? '{}').contents[0].parts[0].text);
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }) };
  }) as unknown as typeof fetch;

  try {
    const off = await generateQuizService('Bài học về con trỏ', 1, 'vừa');
    const offExplicit = await generateQuizService('Bài học về con trỏ', 1, 'vừa', [], undefined);
    assert(!prompts[0].includes('"topic"'), 'Không truyền tuỳ chọn -> prompt không có "topic"');
    assert(prompts[0] === prompts[1], 'Truyền undefined giống hệt không truyền');
    assert(prompts[0].includes('"explanation": "Giải thích chi tiết tại sao đúng."\n  }\n]'), 'Mẫu JSON gốc giữ nguyên');
    assert(Array.isArray(off) && off[0].correctAnswer === 'B' && Array.isArray(offExplicit), 'Kết quả trả về như cũ');

    reply = [sampleQuestion({ topic: 'Con trỏ C++' })];
    const on = await generateQuizService('Bài học về con trỏ', 1, 'vừa', [], { topicHints: ['Con trỏ C++', 'Mảng'] });
    assert(prompts[2].includes('"topic": "Tên chủ đề kiến thức của câu hỏi"'), 'Bật -> mẫu JSON có trường topic');
    assert(prompts[2].includes('"Con trỏ C++", "Mảng"'), 'Bật -> prompt chứa danh sách chủ đề gợi ý');
    assert(prompts[2].startsWith(prompts[0].split('- Toàn bộ câu hỏi')[0]), 'Bật -> phần đầu prompt (nội dung, độ khó, luật môn học) không đổi');
    assert(on[0].topic === 'Con trỏ C++', 'Bật -> đọc được topic từ AI');
  } finally {
    globalThis.fetch = realFetch;
    process.env.GEMINI_API_KEYS = realKeys;
  }
}

async function partC() {
  section('C. Ngân hàng câu hỏi (DB thật, tự dọn dữ liệu)');
  const realFlag = process.env.FEATURE_ADAPTIVE;
  const fakeVideoId = `${marker}vid`;
  const category = await prisma.category.create({ data: { name: `${marker} Lap trinh C` } });
  const video = await prisma.video.create({
    data: {
      youtubeUrl: `https://www.youtube.com/watch?v=${fakeVideoId}`,
      title: 'Test',
      channelName: 'Test',
      thumbnail: 'x',
      duration: 1,
      categoryId: category.id,
    },
  });
  const existingTopic = await prisma.knowledgeTopic.create({
    data: { slug: `${slugMarker}-con-tro-cpp`, name: `${marker} Con trỏ C++`, categoryId: category.id },
  });

  try {
    process.env.FEATURE_ADAPTIVE = 'false';
    const offCtx = await prepareAdaptiveQuizContext(fakeVideoId);
    const raw = [sampleQuestion()];
    assert(!offCtx.enabled && toPromptOptions(offCtx) === undefined, 'Cờ tắt -> context tắt, không đổi prompt');
    assert((await attachQuestionBankSafely(raw, offCtx, { sourceRefId: fakeVideoId, difficulty: 2 })) === raw, 'Cờ tắt -> trả lại đúng đối tượng cũ');
    assert((await prisma.questionBankItem.count({ where: { sourceRefId: fakeVideoId } })) === 0, 'Cờ tắt -> không ghi gì vào DB');

    process.env.FEATURE_ADAPTIVE = 'true';
    const ctx = await prepareAdaptiveQuizContext(fakeVideoId);
    assert(ctx.enabled && ctx.categoryId === category.id, 'Cờ bật -> tìm được Category của video');
    assert(ctx.topicHints.includes(existingTopic.name), 'Gợi ý gồm chủ đề cùng Category');

    const aiOutput = [
      sampleQuestion({ topic: `${existingTopic.name} trong` }),
      sampleQuestion({ questionText: 'Mảng 2 chiều?', correctAnswer: 'C', topic: `${marker} Mảng hai chiều` }),
      sampleQuestion({ questionText: 'Không có topic', correctAnswer: 'A' }),
      { questionText: 'Câu lỗi', optionA: 'chỉ một' },
    ];
    const snapshot = JSON.stringify(aiOutput);
    const result = (await attachQuestionBankSafely(aiOutput, ctx, { sourceRefId: fakeVideoId, difficulty: 7 })) as Array<Record<string, unknown>>;

    assert(JSON.stringify(aiOutput) === snapshot, 'Không sửa mảng gốc của AI');
    assert(result.length === 4, 'Giữ nguyên số câu và thứ tự');
    assert(typeof result[0].questionId === 'number' && result[0].topic === existingTopic.name, 'Câu 1: khớp lỏng chủ đề đã có, dùng tên gốc');
    assert(result[1].topic === `${marker} Mảng hai chiều`, 'Câu 2: tạo chủ đề mới');
    assert(result[2].topic === `Tổng quan - ${category.name}`, 'Câu 3: không có topic -> chủ đề dự phòng theo Category');
    assert(result[3].questionId === undefined && result[3] === aiOutput[3], 'Câu 4 lỗi định dạng: trả nguyên, không lưu');
    assert(result[0].correctAnswer === 'B' && result[0].optionB === 'Con trỏ tới int', 'Các trường cũ vẫn còn nguyên');

    const rows = await prisma.questionBankItem.findMany({ where: { sourceRefId: fakeVideoId }, orderBy: { id: 'asc' } });
    assert(rows.length === 3, 'Lưu 3 câu hợp lệ vào QuestionBankItem');
    assert(rows[0].correctIndex === 1 && rows[1].correctIndex === 2 && rows[2].correctIndex === 0, 'correctIndex lưu đúng (B=1, C=2, A=0)');
    assert(rows.every((r) => r.difficulty === 5 && r.sourceType === 'VIDEO'), 'Độ khó 7 được chặn về 5; sourceType = VIDEO');
    assert(JSON.parse(rows[0].optionsJson).length === 4, 'optionsJson có 4 lựa chọn');
    const newTopic = await prisma.knowledgeTopic.findFirst({ where: { name: `${marker} Mảng hai chiều` } });
    assert(newTopic?.categoryId === category.id, 'Chủ đề mới gắn đúng Category');

    const ctx2 = await prepareAdaptiveQuizContext(fakeVideoId);
    assert(ctx2.topicHints.includes(`${marker} Mảng hai chiều`), 'Lần sinh sau: chủ đề vừa tạo có trong gợi ý');
    const again = (await attachQuestionBankSafely([sampleQuestion({ topic: `${marker} mang hai chieu` })], ctx2, { sourceRefId: fakeVideoId, difficulty: 2 })) as Array<Record<string, unknown>>;
    const topicCount = await prisma.knowledgeTopic.count({ where: { name: `${marker} Mảng hai chiều` } });
    assert(again[0].topic === `${marker} Mảng hai chiều` && topicCount === 1, 'Viết không dấu vẫn gộp vào chủ đề cũ, không tạo trùng');

    const single = (await attachQuestionBankSafely(sampleQuestion({ topic: `${marker} Con trỏ C++` }), ctx, { sourceRefId: fakeVideoId, difficulty: 2 })) as Record<string, unknown>;
    assert(!Array.isArray(single) && typeof single.questionId === 'number', 'Đầu vào 1 object (adaptive next) -> trả 1 object có questionId');

    section('D. An toàn khi DB lỗi (không được làm hỏng luồng tạo quiz)');
    const before = await prisma.questionBankItem.count({ where: { sourceRefId: fakeVideoId } });
    const badCtx: AdaptiveQuizContext = { enabled: true, topicHints: [], categoryId: -999, categoryName: null };
    const badInput = [sampleQuestion({ topic: `${marker} Chủ đề lỗi FK` })];
    const badResult = await attachQuestionBankSafely(badInput, badCtx, { sourceRefId: fakeVideoId, difficulty: 2 });
    assert(badResult === badInput, 'Lỗi khoá ngoại khi tạo chủ đề -> trả nguyên câu hỏi, không ném lỗi');

    const realTx = prisma.$transaction;
    (prisma as unknown as { $transaction: unknown }).$transaction = async () => {
      throw new Error('DB sập giả lập');
    };
    let txResult: unknown;
    try {
      txResult = await attachQuestionBankSafely(raw, ctx, { sourceRefId: fakeVideoId, difficulty: 2 });
    } finally {
      (prisma as unknown as { $transaction: unknown }).$transaction = realTx;
    }
    assert(txResult === raw, 'Lỗi khi lưu câu hỏi -> trả nguyên câu hỏi, không ném lỗi');
    const after = await prisma.questionBankItem.count({ where: { sourceRefId: fakeVideoId } });
    assert(after === before, 'Không có câu nào được lưu dở dang', `(${before} -> ${after})`);
  } finally {
    process.env.FEATURE_ADAPTIVE = realFlag;
    await prisma.questionBankItem.deleteMany({ where: { sourceRefId: fakeVideoId } });
    await prisma.knowledgeTopic.deleteMany({
      where: { OR: [{ slug: { startsWith: slugMarker } }, { categoryId: category.id }, { name: { startsWith: marker } }] },
    });
    await prisma.video.delete({ where: { id: video.id } });
    await prisma.category.delete({ where: { id: category.id } });
  }

  const residue =
    (await prisma.knowledgeTopic.count({ where: { OR: [{ slug: { contains: slugMarker } }, { name: { contains: marker } }] } })) +
    (await prisma.questionBankItem.count({ where: { sourceRefId: { contains: marker } } })) +
    (await prisma.video.count({ where: { youtubeUrl: { contains: marker } } })) +
    (await prisma.category.count({ where: { name: { contains: marker } } }));
  assert(residue === 0, 'Dọn sạch dữ liệu test', `(còn ${residue})`);
}

async function main() {
  console.log('==================================================');
  console.log('🧪 RUNNING ADAPTIVE QUESTION BANK TESTS');
  console.log('==================================================');
  partA();
  await partB();
  await partC();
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
