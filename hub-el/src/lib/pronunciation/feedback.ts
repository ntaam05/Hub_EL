import {
  PhonemeAssessment,
  PronunciationFeedbackSummary,
  PronunciationPhonemeTip,
  SyllableAssessment,
  WordAssessment,
} from "./types";

interface PhonemeCoachingRule {
  displaySymbol: string;
  tip: string;
}

const PHONEME_ARTICULATION_TIPS: Record<string, PhonemeCoachingRule> = {
  θ: {
    displaySymbol: "/θ/",
    tip: "Âm /θ/ (như 'th' trong 'think'): đặt nhẹ đầu lưỡi giữa hai răng cửa và thổi hơi đều, không rung cổ họng.",
  },
  th: {
    displaySymbol: "/θ/",
    tip: "Âm /θ/: đặt nhẹ đầu lưỡi giữa hai răng cửa và thổi hơi ra ngoài, tránh đọc thành /t/ hoặc /s/.",
  },
  ð: {
    displaySymbol: "/ð/",
    tip: "Âm /ð/ (như 'th' trong 'this'): đặt đầu lưỡi giữa hai răng và rung nhẹ dây thanh.",
  },
  dh: {
    displaySymbol: "/ð/",
    tip: "Âm /ð/: đặt đầu lưỡi giữa hai răng và tạo độ rung ở cổ họng thay vì đọc thành /d/.",
  },
  ʃ: {
    displaySymbol: "/ʃ/",
    tip: "Âm /ʃ/ (như 'sh'): chu tròn môi nhẹ, nâng mặt lưỡi và đẩy luồng hơi mạnh hơn âm /s/.",
  },
  sh: {
    displaySymbol: "/ʃ/",
    tip: "Âm /ʃ/: chu môi nhẹ và đẩy luồng hơi rộng, tránh đọc phẳng thành /s/.",
  },
  ʒ: {
    displaySymbol: "/ʒ/",
    tip: "Âm /ʒ/: khẩu hình giống âm /ʃ/ nhưng có rung dây thanh.",
  },
  tʃ: {
    displaySymbol: "/tʃ/",
    tip: "Âm /tʃ/ (như 'ch' trong 'chair'): bật dứt khoát với môi hơi chu tròn.",
  },
  ch: {
    displaySymbol: "/tʃ/",
    tip: "Âm /tʃ/: chạm đầu lưỡi vào gờ lợi trên rồi bật hơi mạnh ra ngoài.",
  },
  dʒ: {
    displaySymbol: "/dʒ/",
    tip: "Âm /dʒ/ (như 'j' trong 'job'): bật âm có rung cổ họng và chu nhẹ môi.",
  },
  jh: {
    displaySymbol: "/dʒ/",
    tip: "Âm /dʒ/: nén hơi sau gờ lợi trên rồi bật ra kèm rung thanh quản.",
  },
  r: {
    displaySymbol: "/r/",
    tip: "Âm /r/: cuộn nhẹ đầu lưỡi về phía sau và tròn môi nhẹ, đầu lưỡi không chạm vòm miệng.",
  },
  ɹ: {
    displaySymbol: "/ɹ/",
    tip: "Âm /r/: cuộn nhẹ đầu lưỡi vào trong, không rung lưỡi và không chạm lợi.",
  },
  l: {
    displaySymbol: "/l/",
    tip: "Âm /l/: chạm đầu lưỡi vào chân răng trên; nếu đứng cuối từ, giữ lưỡi ở vị trí này một nhịp ngắn.",
  },
  s: {
    displaySymbol: "/s/",
    tip: "Âm /s/: khép nhẹ răng, đẩy luồng gió mảnh qua khe răng, đặc biệt chú ý bật rõ khi là âm cuối.",
  },
  z: {
    displaySymbol: "/z/",
    tip: "Âm /z/: vị trí lưỡi như /s/ nhưng phải rung cổ họng rõ ràng.",
  },
  t: {
    displaySymbol: "/t/",
    tip: "Âm /t/: bật hơi dứt khoát từ đầu lưỡi sau răng trên, không nuốt âm cuối.",
  },
  d: {
    displaySymbol: "/d/",
    tip: "Âm /d/: chạm đầu lưỡi vào gờ lợi rồi bật nhẹ có rung cổ họng.",
  },
  k: {
    displaySymbol: "/k/",
    tip: "Âm /k/: nâng cuống lưỡi chạm vòm mềm rồi bật hơi rõ, giữ hơi ở âm cuối.",
  },
  g: {
    displaySymbol: "/g/",
    tip: "Âm /g/: giống /k/ nhưng rung cổ họng rõ ràng.",
  },
  ɡ: {
    displaySymbol: "/g/",
    tip: "Âm /g/: nâng cuống lưỡi chạm vòm mềm và bật ra kèm rung thanh quản.",
  },
  p: {
    displaySymbol: "/p/",
    tip: "Âm /p/: mím chặt hai môi rồi bật hơi mạnh ra ngoài (phân biệt với /b/).",
  },
  b: {
    displaySymbol: "/b/",
    tip: "Âm /b/: mím môi và mở ra kèm rung cổ họng.",
  },
  f: {
    displaySymbol: "/f/",
    tip: "Âm /f/: răng trên chạm nhẹ môi dưới và thổi hơi đều.",
  },
  v: {
    displaySymbol: "/v/",
    tip: "Âm /v/: răng trên chạm nhẹ môi dưới kèm rung cổ họng.",
  },
  ŋ: {
    displaySymbol: "/ŋ/",
    tip: "Âm /ŋ/ (như 'ng'): nâng cuống lưỡi ra sau và để luồng hơi thoát qua mũi.",
  },
  æ: {
    displaySymbol: "/æ/",
    tip: "Nguyên âm /æ/ (như 'cat'): mở rộng hàm dưới và kéo nhẹ khóe miệng sang hai bên.",
  },
  "iː": {
    displaySymbol: "/iː/",
    tip: "Nguyên âm dài /iː/: kéo căng khóe miệng như đang mỉm cười và ngân dài hơn âm /ɪ/.",
  },
  ɪ: {
    displaySymbol: "/ɪ/",
    tip: "Nguyên âm ngắn /ɪ/: thả lỏng môi và phát âm nhanh, gọn hơn âm /iː/.",
  },
  "uː": {
    displaySymbol: "/uː/",
    tip: "Nguyên âm dài /uː/: chu tròn môi nhỏ và giữ âm dài ổn định.",
  },
  ʊ: {
    displaySymbol: "/ʊ/",
    tip: "Nguyên âm ngắn /ʊ/: môi hơi tròn tự nhiên và phát âm ngắn gọn.",
  },
  ə: {
    displaySymbol: "/ə/",
    tip: "Âm schwa /ə/: thả lỏng hoàn toàn môi và lưỡi ở các âm tiết không nhấn trọng âm.",
  },
  ɜ: {
    displaySymbol: "/ɜː/",
    tip: "Nguyên âm /ɜː/: miệng mở vừa, lưỡi giữ ở giữa và kéo dài âm ổn định.",
  },
  "ɜː": {
    displaySymbol: "/ɜː/",
    tip: "Nguyên âm /ɜː/: miệng mở vừa, lưỡi giữ ở giữa và kéo dài âm ổn định.",
  },
  ɑ: {
    displaySymbol: "/ɑː/",
    tip: "Nguyên âm /ɑː/: hạ thấp hàm dưới, mở rộng khoang miệng và ngân nhẹ.",
  },
  ɔ: {
    displaySymbol: "/ɔː/",
    tip: "Nguyên âm /ɔː/: tròn môi vừa phải và hạ nhẹ lưỡi ra sau.",
  },
};

function getPhonemeCoachingTip(symbol: string): string {
  const key = symbol.trim().replace(/^\/|\/$/g, "");
  const lower = key.toLowerCase();
  const rule = PHONEME_ARTICULATION_TIPS[key] || PHONEME_ARTICULATION_TIPS[lower];
  if (rule) {
    return rule.tip;
  }
  return `Chú ý phát âm rõ âm /${key}/ và giữ luồng hơi ổn định trong lần đọc tiếp theo.`;
}

export function buildPronunciationFeedback(input: {
  targetText: string;
  recognizedText: string | null;
  overallScore: number | null;
  accuracyScore: number | null;
  completenessScore: number | null;
  isSingleWord: boolean;
  wordResults: WordAssessment[];
  phonemeResults: PhonemeAssessment[];
  syllableResults?: SyllableAssessment[] | null;
}): PronunciationFeedbackSummary {
  const {
    targetText,
    recognizedText,
    overallScore,
    completenessScore,
    wordResults,
    phonemeResults,
    syllableResults,
  } = input;

  if (overallScore === null) {
    return {
      headline: "Chưa nhận diện được giọng nói rõ ràng",
      summary:
        "Hệ thống không nghe rõ từ mục tiêu trong bản ghi. Hãy thử nói to và gần micro hơn trong môi trường ít tiếng ồn.",
      syllableNote: null,
      stressNote: null,
      phonemeTips: [],
      nextAttemptTips: [
        "Giữ khoảng cách ổn định với micro (khoảng 15–20 cm).",
        "Nghe lại phát âm mẫu 1–2 lần rồi bắt đầu ghi âm.",
      ],
    };
  }

  const rounded = Math.round(overallScore);
  let headline = "Cần luyện lại";
  let summary = `Điểm tổng thể cho "${targetText}" đạt ${rounded}/100.`;

  if (rounded >= 90) {
    headline = "Phát âm rất tốt!";
    summary = `Bạn phát âm "${targetText}" đạt ${rounded}/100 với độ rõ ràng và chính xác cao.`;
  } else if (rounded >= 75) {
    headline = "Phát âm khá tốt";
    summary = `Bạn phát âm "${targetText}" đạt ${rounded}/100. Chỉ cần tinh chỉnh thêm vài chi tiết nhỏ để tự nhiên hơn.`;
  } else if (rounded >= 60) {
    headline = "Cần luyện thêm";
    summary = `Bạn phát âm "${targetText}" đạt ${rounded}/100. Hãy chậm lại một chút để làm rõ từng âm.`;
  } else {
    headline = "Nên luyện lại từ đầu";
    summary = `Điểm đạt ${rounded}/100${recognizedText ? ` (hệ thống nghe gần với "${recognizedText}")` : ""}. Hãy nghe chậm phát âm mẫu và đọc lại rõ ràng từng âm tiết.`;
  }

  // Omission / insertion / word completeness check
  const omittedWords = wordResults.filter((w) => w.errorType === "Omission");
  const insertedWords = wordResults.filter((w) => w.errorType === "Insertion");
  const omittedPhonemes = phonemeResults.filter((p) => p.errorType === "Omission");
  const insertedPhonemes = phonemeResults.filter((p) => p.errorType === "Insertion");

  let syllableNote: string | null = null;
  if (omittedWords.length > 0 || omittedPhonemes.length > 0) {
    const missingSounds = omittedPhonemes.map((p) => `/${p.symbol}/`).join(", ");
    syllableNote = missingSounds
      ? `Phát hiện âm bị bỏ sót (${missingSounds}). Hãy chú ý đọc đầy đủ cả âm đầu, âm giữa và âm cuối.`
      : "Phát hiện phần âm thanh bị thiếu so với từ mục tiêu. Hãy phát âm trọn vẹn toàn bộ từ.";
  } else if (insertedWords.length > 0 || insertedPhonemes.length > 0) {
    const extraSounds = insertedPhonemes.map((p) => `/${p.symbol}/`).join(", ");
    syllableNote = extraSounds
      ? `Có âm phát sinh thêm (${extraSounds}). Tránh thêm nguyên âm đệm sau phụ âm cuối.`
      : "Phát hiện có âm dư thêm ngoài từ mục tiêu.";
  } else if (
    typeof completenessScore === "number" &&
    completenessScore < 85
  ) {
    syllableNote = `Độ đầy đủ đạt ${Math.round(completenessScore)}%. Đảm bảo nói đủ âm tiết và không ngắt giữa chừng.`;
  } else if (Array.isArray(syllableResults) && syllableResults.length > 1) {
    const weakSyllables = syllableResults.filter(
      (s) => typeof s.accuracyScore === "number" && s.accuracyScore < 70
    );
    if (weakSyllables.length > 0) {
      syllableNote = `Âm tiết cần chú ý hơn: ${weakSyllables
        .map((s) => `"${s.grapheme || s.syllable}"`)
        .join(", ")}.`;
    }
  }

  // Stress note: only mention when multiple syllables exist and score variance shows weak stress contrast
  let stressNote: string | null = null;
  if (Array.isArray(syllableResults) && syllableResults.length > 1) {
    const scoredSyllables = syllableResults.filter(
      (s) => typeof s.accuracyScore === "number"
    );
    if (scoredSyllables.length >= 2) {
      const lowest = [...scoredSyllables].sort(
        (a, b) => (a.accuracyScore ?? 100) - (b.accuracyScore ?? 100)
      )[0];
      if (lowest && (lowest.accuracyScore ?? 100) < 65) {
        stressNote = `Kiểm tra lại nhấn trọng âm và độ rõ của âm tiết "${lowest.grapheme || lowest.syllable}".`;
      }
    }
  }

  // Separate confirmed errors from uncertain phoneme detections
  const phonemeTips: PronunciationPhonemeTip[] = [];
  const seenSymbols = new Set<string>();

  for (const p of phonemeResults) {
    const cleanSymbol = p.symbol?.trim();
    if (!cleanSymbol || seenSymbols.has(cleanSymbol)) continue;

    if (p.errorType === "Omission") {
      seenSymbols.add(cleanSymbol);
      phonemeTips.push({
        symbol: cleanSymbol,
        status: "error",
        message: `Âm /${cleanSymbol}/ bị bỏ sót. ${getPhonemeCoachingTip(cleanSymbol)}`,
      });
    } else if (p.errorType === "Insertion") {
      seenSymbols.add(cleanSymbol);
      phonemeTips.push({
        symbol: cleanSymbol,
        status: "error",
        message: `Xuất hiện âm /${cleanSymbol}/ dư thêm không có trong từ chuẩn. Tránh bật âm phụ ngoài từ.`,
      });
    } else if (
      p.errorType === "Mispronunciation" ||
      (typeof p.accuracyScore === "number" && p.accuracyScore < 60)
    ) {
      seenSymbols.add(cleanSymbol);
      phonemeTips.push({
        symbol: cleanSymbol,
        status: "error",
        message: `${getPhonemeCoachingTip(cleanSymbol)}${typeof p.accuracyScore === "number" ? ` (Điểm âm vị: ${Math.round(p.accuracyScore)}/100)` : ""}`,
      });
    } else if (
      p.isUncertain ||
      p.errorType === "Uncertain" ||
      (typeof p.accuracyScore === "number" && p.accuracyScore < 75)
    ) {
      seenSymbols.add(cleanSymbol);
      phonemeTips.push({
        symbol: cleanSymbol,
        status: "uncertain",
        message: `Hệ thống chưa chắc chắn ở âm /${cleanSymbol}/ (có thể do nhiễu nền hoặc phát âm chưa dứt khoát). ${getPhonemeCoachingTip(cleanSymbol)}`,
      });
    }

    if (phonemeTips.length >= 4) break;
  }

  const nextAttemptTips: string[] = [];
  if (phonemeTips.length > 0) {
    const primaryError = phonemeTips.find((t) => t.status === "error") || phonemeTips[0];
    nextAttemptTips.push(
      `Tập trung chỉnh âm /${primaryError.symbol}/ ở lần thử tiếp theo.`
    );
  }
  if (rounded < 75) {
    nextAttemptTips.push(
      "Nghe lại âm thanh mẫu 1 lần, đọc chậm hơn 10–15% để khẩu hình kịp chuyển âm."
    );
  } else if (rounded < 90) {
    nextAttemptTips.push(
      "Duy trì tốc độ vừa phải và bật rõ phụ âm cuối để nâng điểm lên mức Rất tốt (≥90)."
    );
  } else {
    nextAttemptTips.push(
      "Phát âm chuẩn xác. Bạn có thể chuyển sang giọng Anh-Anh hoặc từ vựng tiếp theo."
    );
  }

  return {
    headline,
    summary,
    syllableNote,
    stressNote,
    phonemeTips,
    nextAttemptTips: nextAttemptTips.slice(0, 3),
  };
}
