export type QuizOptionKey = "A" | "B" | "C" | "D";

export interface GeneratedQuizQuestion {
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: QuizOptionKey;
  explanation: string;
}

const VALID_OPTION_KEYS = new Set<string>(["A", "B", "C", "D"]);

function readNonEmptyString(value: unknown, fieldName: string, index: number): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Câu hỏi #${index + 1} thiếu hoặc rỗng trường ${fieldName}`);
  }
  return value.trim();
}

export function validateGeneratedQuizQuestions(
  raw: unknown,
  expectedCount: number
): GeneratedQuizQuestion[] {
  if (!Number.isInteger(expectedCount) || expectedCount < 1) {
    throw new Error("Số lượng câu hỏi yêu cầu không hợp lệ");
  }

  if (!Array.isArray(raw)) {
    throw new Error("Dữ liệu AI trả về không phải danh sách câu hỏi");
  }

  if (raw.length !== expectedCount) {
    throw new Error(
      `Số lượng câu hỏi AI trả về (${raw.length}) không khớp yêu cầu (${expectedCount})`
    );
  }

  return raw.map((item, index) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new Error(`Câu hỏi #${index + 1} không đúng định dạng đối tượng`);
    }

    const record = item as Record<string, unknown>;
    const questionText = readNonEmptyString(record.questionText, "questionText", index);
    const optionA = readNonEmptyString(record.optionA, "optionA", index);
    const optionB = readNonEmptyString(record.optionB, "optionB", index);
    const optionC = readNonEmptyString(record.optionC, "optionC", index);
    const optionD = readNonEmptyString(record.optionD, "optionD", index);
    const explanation = readNonEmptyString(record.explanation, "explanation", index);

    const rawAnswer =
      typeof record.correctAnswer === "string" ? record.correctAnswer.trim() : "";
    if (!VALID_OPTION_KEYS.has(rawAnswer)) {
      throw new Error(`Câu hỏi #${index + 1} có correctAnswer không hợp lệ`);
    }

    return {
      questionText,
      optionA,
      optionB,
      optionC,
      optionD,
      correctAnswer: rawAnswer as QuizOptionKey,
      explanation,
    };
  });
}

export function parseAndValidateGeminiQuizResponse(
  rawResponseText: unknown,
  expectedCount: number
): GeneratedQuizQuestion[] {
  if (typeof rawResponseText !== "string" || rawResponseText.trim().length === 0) {
    throw new Error("Dữ liệu trống");
  }

  const cleanedText = rawResponseText
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleanedText);
  } catch {
    throw new Error("Dữ liệu JSON từ AI không hợp lệ");
  }

  return validateGeneratedQuizQuestions(parsed, expectedCount);
}

export async function generateQuizService(
  context: string,
  count: number,
  difficulty: string,
  previousQuestions: string[] = []
): Promise<GeneratedQuizQuestion[] | { questions?: GeneratedQuizQuestion[] }> {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error("Số lượng câu hỏi không hợp lệ");
  }

  const apiKeys = (process.env.GEMINI_API_KEYS || "")
    .split(",")
    .map((key) => key.trim())
    .filter((key) => key.length > 0);

  const apiUrl =
    process.env.GEMINI_API_URL ||
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
  const maxRetries = apiKeys.length > 0 ? apiKeys.length : 1;
  let attempt = 0;

  const avoidDuplicateBlock =
    previousQuestions.length > 0
      ? `\n🚫 KHÔNG TRÙNG LẶP:\n- Tuyệt đối không tạo câu hỏi trùng ý hoặc lặp lại nội dung với các câu hỏi đã tạo trước đó:\n${previousQuestions
          .map((q, idx) => `  ${idx + 1}. ${q}`)
          .join("\n")}\n`
      : "";

  // THIẾT KẾ PROMPT TỔNG LỰC: PHÂN LOẠI VÀ ÁP DẠNG BÀI TẬP ĐẶC THÙ
  const prompt = `Bạn là một Chuyên gia ra đề thi chuyên nghiệp. 
Dựa vào nội dung bài học sau: [${context}]

🎯 NHIỆM VỤ: 
Tạo đúng ${count} câu hỏi trắc nghiệm. Bạn được phép sáng tạo tình huống/ví dụ mới nhưng PHẢI bám sát chủ đề và kiến thức trong video.

📊 MỨC ĐỘ ĐỘ KHÓ YÊU CẦU: ${difficulty}
- Hãy điều chỉnh độ sâu kiến thức, mức độ suy luận và độ nhiễu của các đáp án đúng theo mức độ yêu cầu trên.
${avoidDuplicateBlock}

🛑 QUY TẮC RIÊNG CHO TỪNG MÔN HỌC:

1. NẾU LÀ NGOẠI NGỮ (Anh, Trung, Hàn, Nhật...):
   - Dạng câu hỏi: 
     + Dịch nghĩa: Hỏi nghĩa của từ/cụm từ.
     + Dịch câu: Chọn bản dịch đúng cho một câu.
     + Điền từ: Cho 1 câu ngoại ngữ bị trống một chỗ và bắt chọn từ đúng để hoàn thành (BẮT BUỘC dùng ngoại ngữ đó trong câu hỏi).
     + Tìm từ sai: Chọn từ bị dùng sai ngữ pháp hoặc ngữ cảnh.
   - Yêu cầu: Không đục lỗ câu tiếng Việt.

2. NẾU LÀ IT / LẬP TRÌNH:
   - Dạng câu hỏi:
     + Tìm lỗi sai: Đưa ra đoạn code có lỗi và hỏi lỗi ở đâu.
     + Điền code còn thiếu: Cho đoạn code bị khuyết và bắt chọn phần bù vào.
     + Đoán Output: Đoạn code này in ra kết quả gì?
     + Chọn đoạn code sai: Trong các đáp án, đoạn code nào bị lỗi cú pháp?
   - Yêu cầu: Bắt buộc dùng \\n để xuống dòng khi viết code trong questionText.

3. NẾU LÀ CÁC MÔN KHÁC (Toán, Lý, Lịch sử...):
   - Hỏi về khái niệm, công thức, nguyên nhân, hệ quả hoặc bài tập áp dụng tương tự bài học.

🚫 CẤM TUYỆT ĐỐI:
- Không hỏi về link, website, quảng cáo, tên kênh, hoặc các thông tin ngoài lề không thuộc kiến thức chuyên môn.

========================================
📤 OUTPUT FORMAT (JSON ONLY):
- Chỉ trả về duy nhất một mảng JSON.
- Toàn bộ câu hỏi, đáp án, giải thích viết bằng TIẾNG VIỆT (trừ các thuật ngữ/câu ngoại ngữ hoặc code).

[
  {
    "questionText": "Nội dung câu hỏi...",
    "optionA": "Đáp án A",
    "optionB": "Đáp án B",
    "optionC": "Đáp án C",
    "optionD": "Đáp án D",
    "correctAnswer": "A",
    "explanation": "Giải thích chi tiết tại sao đúng."
  }
]`;

  const requestBody = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { response_mime_type: "application/json" },
  };

  const requestTimeoutMs = Math.max(
    5000,
    Number(process.env.GEMINI_REQUEST_TIMEOUT_MS) || 25000
  );

  while (attempt < maxRetries) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
    try {
      const currentKey = apiKeys[attempt % apiKeys.length]?.trim();
      if (!currentKey) throw new Error("Key không hợp lệ");

      const fullUrl = `${apiUrl}?key=${currentKey}`;
      console.log(`🤖 Đang tạo ${count} câu hỏi (Key ${attempt + 1})...`);

      const response = await fetch(fullUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      const data = (await response.json()) as {
        error?: { message?: string };
        candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>;
      };
      if (!response.ok) throw new Error(data?.error?.message || "Lỗi API");

      const aiResponseText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return parseAndValidateGeminiQuizResponse(aiResponseText, count);
    } catch (e: unknown) {
      attempt++;
      const message =
        e instanceof Error && e.name === "AbortError"
          ? "Gemini API hết thời gian chờ"
          : e instanceof Error
            ? e.message
            : "Lỗi không xác định";
      console.error(`⚠️ Thử lại lần ${attempt}: ${message}`);
      if (attempt >= maxRetries) {
        throw new Error("AI đang quá tải hoặc trả về dữ liệu không hợp lệ, hãy thử lại sau!");
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw new Error("Lỗi không xác định");
}
