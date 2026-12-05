import { validatePronunciationAudioBuffer } from "./audio-validation";
import { buildPronunciationFeedback } from "./feedback";
import {
  getPronunciationScoreBand,
  NormalizedPronunciationAssessment,
  PhonemeAlternative,
  PhonemeAssessment,
  PhonemeErrorType,
  PRONUNCIATION_MAX_AUDIO_BYTES,
  PRONUNCIATION_MAX_DURATION_MS,
  PronunciationAccent,
  PronunciationAssessmentRequest,
  PronunciationCapabilities,
  PronunciationProvider,
  ReferenceAudioResult,
  SyllableAssessment,
  WordAssessment,
} from "./types";
import { UNCONFIGURED_STATUS_MESSAGE } from "./unconfigured-provider";

const DEFAULT_PRONUNCIADA_TIMEOUT_MS = 5000;

interface SidecarContrastItem {
  against?: unknown;
  prob?: unknown;
  margin?: unknown;
}

interface SidecarPhoneItem {
  ipa?: unknown;
  prob?: unknown;
  heard?: unknown;
  contrasts?: unknown;
}

interface SidecarSyllableItem {
  text?: unknown;
  stress_expected?: unknown;
  stress_prob?: unknown;
}

interface SidecarWordItem {
  text?: unknown;
  prob?: unknown;
  sounds_prob?: unknown;
  stress_prob?: unknown;
  present_prob?: unknown;
  omitted?: unknown;
  syllables?: unknown;
  phones?: unknown;
}

interface SidecarCoachingItem {
  kind?: unknown;
  word_index?: unknown;
  phone_index?: unknown;
  expected_ipa?: unknown;
  heard_ipa?: unknown;
  error_prob?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function clamp01(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(1, value));
}

function clamp100(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Strips combining diacritics (e.g. ZIPA dark-L tilde \u0334 on l̴) and aspiration/rhotic
 * modifiers so UI labels and Vietnamese articulation coaching rules match consistently.
 */
function normalizeDisplayIpa(raw: string): string {
  const withoutCombining = raw
    .trim()
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .normalize("NFC");
  return withoutCombining.replace(/ʰ/g, "").replace(/˞/g, "");
}

function buildPronunciadaErrorResult(params: {
  status: "no_speech" | "provider_error" | "timeout" | "unconfigured";
  targetText: string;
  accent: PronunciationAccent;
  isSingleWord: boolean;
  configured: boolean;
  headline: string;
  summary: string;
  nextAttemptTips: string[];
  latencyMs?: number;
  recognitionStatus?: string;
}): NormalizedPronunciationAssessment {
  return {
    assessmentStatus: params.status,
    overallScore: null,
    accuracyScore: null,
    completenessScore: null,
    fluencyScore: null,
    prosodyScore: null,
    scoreBand: null,
    recognizedText: null,
    targetText: params.targetText,
    accent: params.accent,
    isSingleWord: params.isSingleWord,
    wordResults: [],
    phonemeResults: [],
    syllableResults: null,
    feedback: {
      headline: params.headline,
      summary: params.summary,
      syllableNote: null,
      stressNote: null,
      phonemeTips: [],
      nextAttemptTips: params.nextAttemptTips,
    },
    providerMetadata: {
      provider: "pronunciada",
      configured: params.configured,
      latencyMs: params.latencyMs,
      recognitionStatus: params.recognitionStatus,
    },
  };
}

/**
 * Normalizes Pronunciada sidecar JSON into Hub-EL's provider-independent result model.
 * Deliberately avoids using `sentence_prob` directly for isolated words; instead combines
 * word acceptance probability, phoneme scores, omission signals, targeted contrast() checks,
 * and lexical word stress probability.
 */
export function normalizePronunciadaResponse(
  rawJson: unknown,
  context: {
    targetText: string;
    accent: PronunciationAccent;
    latencyMs?: number;
  }
): NormalizedPronunciationAssessment {
  const targetText = context.targetText.trim();
  const isSingleWord = targetText.split(/\s+/).filter(Boolean).length <= 1;

  const root = asRecord(rawJson);
  if (!root || !Array.isArray(root.words)) {
    return buildPronunciadaErrorResult({
      status: "provider_error",
      targetText,
      accent: context.accent,
      isSingleWord,
      configured: true,
      headline: "Phản hồi từ dịch vụ Pronunciada không hợp lệ",
      summary:
        "Dịch vụ nội bộ trả về cấu trúc dữ liệu không đọc được. Vui lòng thử lại sau.",
      nextAttemptTips: ["Kiểm tra trạng thái dịch vụ Pronunciada (/health)."],
      latencyMs: context.latencyMs,
    });
  }

  const audioNode = asRecord(root.audio);
  const audioIssues = Array.isArray(audioNode?.issues)
    ? audioNode.issues.filter((item): item is string => typeof item === "string")
    : [];
  const speechShare = clamp01(audioNode?.speech_share);
  const snrDb =
    typeof audioNode?.snr_db === "number" && Number.isFinite(audioNode.snr_db)
      ? audioNode.snr_db
      : null;
  const retryRecommended = Boolean(audioNode?.retry_recommended);

  const rawWords = root.words as SidecarWordItem[];
  const rawCoaching = Array.isArray(root.coaching)
    ? (root.coaching as SidecarCoachingItem[])
    : [];

  // Map coaching error flags by (word_index:phone_index)
  const coachingPhoneMap = new Map<
    string,
    { kind: string; errorProb: number; heardIpa: string | null }
  >();
  for (const item of rawCoaching) {
    if (
      typeof item?.word_index === "number" &&
      typeof item?.phone_index === "number"
    ) {
      const key = `${item.word_index}:${item.phone_index}`;
      const errorProb = clamp01(item.error_prob) ?? 0;
      const existing = coachingPhoneMap.get(key);
      if (!existing || errorProb > existing.errorProb) {
        coachingPhoneMap.set(key, {
          kind: typeof item.kind === "string" ? item.kind : "substitution",
          errorProb,
          heardIpa:
            typeof item.heard_ipa === "string" && item.heard_ipa.trim()
              ? normalizeDisplayIpa(item.heard_ipa)
              : null,
        });
      }
    }
  }

  const wordResults: WordAssessment[] = [];
  const allPhonemes: PhonemeAssessment[] = [];
  const allSyllables: SyllableAssessment[] = [];
  const heardSubstitutions: Array<{ expected: string; heard: string }> = [];

  let firstWordProb: number | null = null;
  let firstWordStressProb: number | null = null;
  let maxPhoneProb = 0;

  for (let wi = 0; wi < rawWords.length; wi++) {
    const w = rawWords[wi];
    const wordText = typeof w?.text === "string" ? w.text.trim() : "";
    if (!wordText) continue;

    const wordProb = clamp01(w.prob) ?? 0;
    const wordOmitted = Boolean(w.omitted);
    const wordStressProb = clamp01(w.stress_prob);
    if (wi === 0) {
      firstWordProb = wordProb;
      firstWordStressProb = wordStressProb;
    }

    const rawPhones = Array.isArray(w.phones)
      ? (w.phones as SidecarPhoneItem[])
      : [];
    const wordPhonemes: PhonemeAssessment[] = [];

    for (let pi = 0; pi < rawPhones.length; pi++) {
      const p = rawPhones[pi];
      const rawIpa = typeof p?.ipa === "string" ? p.ipa.trim() : "";
      if (!rawIpa) continue;

      const displaySymbol = normalizeDisplayIpa(rawIpa) || rawIpa;
      const rawPhoneProb = clamp01(p.prob) ?? 0;
      if (rawPhoneProb > maxPhoneProb) {
        maxPhoneProb = rawPhoneProb;
      }

      const rawHeard = typeof p.heard === "string" ? p.heard : null;
      const heardEmptyOmission = rawHeard === "";
      const heardRival =
        rawHeard && rawHeard.trim().length > 0
          ? normalizeDisplayIpa(rawHeard)
          : null;

      // Inspect contrast() rivals computed by the sidecar
      const contrasts = Array.isArray(p.contrasts)
        ? (p.contrasts as SidecarContrastItem[])
        : [];
      let strongestContrastError: {
        against: string;
        prob: number;
        margin: number;
      } | null = null;
      let borderlineContrast: {
        against: string;
        prob: number;
        margin: number;
      } | null = null;

      const alternatives: PhonemeAlternative[] = [
        { symbol: displaySymbol, score: clamp100(rawPhoneProb * 100) },
      ];

      for (const c of contrasts) {
        const againstRaw = typeof c?.against === "string" ? c.against.trim() : "";
        const cProb = clamp01(c?.prob);
        const cMargin =
          typeof c?.margin === "number" && Number.isFinite(c.margin)
            ? c.margin
            : 0;
        if (!againstRaw || cProb === null) continue;

        const cleanAgainst = normalizeDisplayIpa(againstRaw);
        if (cProb < 0.25 && cMargin <= -1.5) {
          alternatives.push({
            symbol: cleanAgainst,
            score: clamp100((1 - cProb) * 100),
          });
        }

        if (
          cProb < 0.20 &&
          cMargin <= -2.0 &&
          (!strongestContrastError || cProb < strongestContrastError.prob)
        ) {
          strongestContrastError = {
            against: cleanAgainst,
            prob: cProb,
            margin: cMargin,
          };
        } else if (
          cProb < 0.45 &&
          cMargin < 0 &&
          (!borderlineContrast || cProb < borderlineContrast.prob)
        ) {
          borderlineContrast = {
            against: cleanAgainst,
            prob: cProb,
            margin: cMargin,
          };
        }
      }

      if (heardRival && !alternatives.some((a) => a.symbol === heardRival)) {
        alternatives.push({
          symbol: heardRival,
          score: clamp100((1 - rawPhoneProb) * 100),
        });
      }
      alternatives.sort((a, b) => b.score - a.score);

      const coachEntry = coachingPhoneMap.get(`${wi}:${pi}`);
      let effectiveScore = clamp100(rawPhoneProb * 100);
      let errorType: PhonemeErrorType = "None";
      let isUncertain = false;

      if (wordOmitted || heardEmptyOmission) {
        errorType = "Omission";
        effectiveScore = Math.min(effectiveScore, 25);
      } else if (strongestContrastError) {
        errorType = "Mispronunciation";
        effectiveScore = Math.min(
          effectiveScore,
          clamp100(strongestContrastError.prob * 100)
        );
        heardSubstitutions.push({
          expected: displaySymbol,
          heard: strongestContrastError.against,
        });
      } else if (
        heardRival ||
        effectiveScore < 60 ||
        (coachEntry && coachEntry.errorProb >= 0.7)
      ) {
        errorType = "Mispronunciation";
        if (heardRival) {
          heardSubstitutions.push({ expected: displaySymbol, heard: heardRival });
        } else if (coachEntry?.heardIpa) {
          heardSubstitutions.push({
            expected: displaySymbol,
            heard: coachEntry.heardIpa,
          });
        }
      } else if (
        (effectiveScore >= 60 && effectiveScore < 75) ||
        borderlineContrast !== null
      ) {
        errorType = "Uncertain";
        isUncertain = true;
      }

      const phoneItem: PhonemeAssessment = {
        symbol: displaySymbol,
        accuracyScore: effectiveScore,
        errorType,
        expectedSymbol: displaySymbol,
        nBestAlternatives: alternatives.length > 0 ? alternatives : undefined,
        isUncertain,
      };
      wordPhonemes.push(phoneItem);
      allPhonemes.push(phoneItem);
    }

    // Build syllable accuracy estimates from word's syllables + phonemes
    const rawSyllables = Array.isArray(w.syllables)
      ? (w.syllables as SidecarSyllableItem[])
      : [];
    const wordSyllables: SyllableAssessment[] = [];
    if (rawSyllables.length > 0) {
      const phonesPerSyl = Math.max(
        1,
        Math.ceil(wordPhonemes.length / rawSyllables.length)
      );
      for (let si = 0; si < rawSyllables.length; si++) {
        const syl = rawSyllables[si];
        const slice = wordPhonemes.slice(
          si * phonesPerSyl,
          (si + 1) * phonesPerSyl
        );
        const sylLabel =
          (typeof syl?.text === "string" && syl.text.trim()) ||
          slice.map((ph) => ph.symbol).join("") ||
          `Âm tiết ${si + 1}`;
        const avgSylScore =
          slice.length > 0
            ? clamp100(
                slice.reduce((sum, ph) => sum + (ph.accuracyScore ?? 0), 0) /
                  slice.length
              )
            : clamp100(wordProb * 100);
        const sylItem: SyllableAssessment = {
          syllable: sylLabel,
          grapheme: null,
          accuracyScore: avgSylScore,
        };
        wordSyllables.push(sylItem);
        allSyllables.push(sylItem);
      }
    }

    const wordMeanPhone =
      wordPhonemes.length > 0
        ? wordPhonemes.reduce((s, p) => s + (p.accuracyScore ?? 0), 0) /
          wordPhonemes.length
        : wordProb * 100;
    const wordScore = clamp100(0.5 * wordMeanPhone + 0.5 * wordProb * 100);
    const hasWordError =
      wordPhonemes.some(
        (p) => p.errorType === "Mispronunciation" || p.errorType === "Omission"
      ) || wordProb < 0.6;

    wordResults.push({
      word: wordText,
      accuracyScore: wordScore,
      errorType: wordOmitted
        ? "Omission"
        : hasWordError
          ? "Mispronunciation"
          : "None",
      phonemes: wordPhonemes,
      syllables: wordSyllables.length > 0 ? wordSyllables : null,
    });
  }

  // Silence / non-speech detection: check Pronunciada's audio quality gate + alignment confidence
  const hasQuietOrSilenceIssue =
    audioIssues.includes("mostly_silence") || audioIssues.includes("too_quiet");
  const hasZeroSnrNoiseFloor = snrDb !== null && snrDb <= 1.0;
  const isSilentOrNonSpeech =
    rawWords.length === 0 ||
    allPhonemes.length === 0 ||
    (speechShare !== null && speechShare < 0.1) ||
    (retryRecommended &&
      (hasQuietOrSilenceIssue || hasZeroSnrNoiseFloor) &&
      (firstWordProb ?? 0) < 0.25 &&
      maxPhoneProb < 0.85);

  if (isSilentOrNonSpeech) {
    return buildPronunciadaErrorResult({
      status: "no_speech",
      targetText,
      accent: context.accent,
      isSingleWord,
      configured: true,
      headline: "Không nhận diện được giọng nói rõ ràng",
      summary:
        "Bản ghi gần như im lặng hoặc quá ngắn nên không đủ tín hiệu để chấm phát âm. Hãy kiểm tra micro và đọc rõ từ mục tiêu.",
      nextAttemptTips: [
        "Giữ khoảng cách gần micro (15–20 cm) và tránh tiếng ồn nền.",
        "Bấm ghi âm, đợi nửa giây rồi phát âm dứt khoát từ mục tiêu.",
      ],
      latencyMs: context.latencyMs,
      recognitionStatus: audioIssues.join(",") || "no_speech",
    });
  }

  const omittedPhonemeCount = allPhonemes.filter(
    (p) => p.errorType === "Omission"
  ).length;
  const completenessScore =
    allPhonemes.length > 0
      ? clamp100(
          ((allPhonemes.length - omittedPhonemeCount) / allPhonemes.length) *
            100
        )
      : 100;

  const phoneScores = allPhonemes.map((p) => p.accuracyScore ?? 0);
  const meanPhoneScore =
    phoneScores.length > 0
      ? phoneScores.reduce((sum, s) => sum + s, 0) / phoneScores.length
      : (firstWordProb ?? 0) * 100;
  const minPhoneScore =
    phoneScores.length > 0 ? Math.min(...phoneScores) : meanPhoneScore;
  const avgWordProb100 =
    wordResults.length > 0
      ? wordResults.reduce((s, w) => s + (w.accuracyScore ?? 0), 0) /
        wordResults.length
      : (firstWordProb ?? 0) * 100;

  const allOmitted = wordResults.every((w) => w.errorType === "Omission");

  let accuracyScore: number;
  let overallScore: number;

  if (allOmitted) {
    accuracyScore = Math.min(25, clamp100(avgWordProb100));
    overallScore = Math.min(20, accuracyScore);
  } else {
    const hasSeverePhonemeIssue = minPhoneScore < 50 || omittedPhonemeCount > 0;
    accuracyScore = hasSeverePhonemeIssue
      ? clamp100(0.45 * meanPhoneScore + 0.25 * avgWordProb100 + 0.3 * minPhoneScore)
      : clamp100(0.55 * meanPhoneScore + 0.45 * avgWordProb100);

    const stressPenalty =
      isSingleWord &&
      firstWordStressProb !== null &&
      firstWordStressProb < 0.65
        ? Math.round((0.65 - firstWordStressProb) * 20)
        : 0;

    overallScore = clamp100(
      0.85 * accuracyScore + 0.15 * completenessScore - stressPenalty
    );
  }

  const scoreBand = getPronunciationScoreBand(overallScore);

  const feedback = buildPronunciationFeedback({
    targetText,
    recognizedText: null,
    overallScore,
    accuracyScore,
    completenessScore,
    isSingleWord,
    wordResults,
    phonemeResults: allPhonemes,
    syllableResults: allSyllables.length > 0 ? allSyllables : null,
  });

  // Enrich feedback with exact detected substitution sounds, lexical stress, and audio quality notes
  if (heardSubstitutions.length > 0) {
    const firstSub = heardSubstitutions[0];
    const subTip = `Âm /${firstSub.expected}/ đang nghe gần với /${firstSub.heard}/ — chú ý điều chỉnh khẩu hình để phân biệt rõ hai âm này.`;
    if (!feedback.nextAttemptTips.includes(subTip)) {
      feedback.nextAttemptTips = [subTip, ...feedback.nextAttemptTips].slice(0, 3);
    }
  }

  if (
    isSingleWord &&
    firstWordStressProb !== null &&
    firstWordStressProb < 0.65
  ) {
    feedback.stressNote = `Trọng âm từ chưa rõ nét (độ khớp trọng âm: ${clamp100(
      firstWordStressProb * 100
    )}%). Hãy nhấn mạnh và cao giọng nhẹ ở âm tiết mang trọng âm chính.`;
  }

  if (audioIssues.includes("clipped")) {
    feedback.nextAttemptTips = [
      ...feedback.nextAttemptTips,
      "Âm thanh hơi bị rè/vượt ngưỡng (clipped), hãy đặt micro xa miệng hơn một chút.",
    ].slice(0, 3);
  } else if (audioIssues.includes("noisy")) {
    feedback.nextAttemptTips = [
      ...feedback.nextAttemptTips,
      "Môi trường ghi âm có tạp âm nền, thử giảm tiếng ồn xung quanh để kết quả chính xác hơn.",
    ].slice(0, 3);
  }

  // Honest single-word policy: omit Fluency & Prosody for isolated single words
  const scoresNode = asRecord(root.scores);
  const fluencyScore = isSingleWord
    ? null
    : (() => {
        const v = clamp01(scoresNode?.fluency);
        return v !== null ? clamp100(v * 100) : null;
      })();
  const prosodyScore = isSingleWord
    ? null
    : (() => {
        const v = clamp01(scoresNode?.prosodic);
        return v !== null ? clamp100(v * 100) : null;
      })();

  return {
    assessmentStatus: "assessed",
    overallScore,
    accuracyScore,
    completenessScore,
    fluencyScore,
    prosodyScore,
    scoreBand,
    recognizedText: null,
    targetText,
    accent: context.accent,
    isSingleWord,
    wordResults,
    phonemeResults: allPhonemes,
    syllableResults: allSyllables.length > 0 ? allSyllables : null,
    feedback,
    providerMetadata: {
      provider: "pronunciada",
      configured: true,
      latencyMs: context.latencyMs,
      recognitionStatus: "Success",
    },
  };
}

export class PronunciadaPronunciationProvider implements PronunciationProvider {
  readonly name = "pronunciada";
  private readonly serverUrl: string;
  private readonly internalToken: string;
  private readonly defaultTimeoutMs: number;

  constructor(config: {
    serverUrl: string;
    internalToken: string;
    timeoutMs?: number;
  }) {
    this.serverUrl = config.serverUrl.trim().replace(/\/+$/, "");
    this.internalToken = config.internalToken.trim();
    this.defaultTimeoutMs =
      config.timeoutMs && config.timeoutMs >= 1000
        ? config.timeoutMs
        : DEFAULT_PRONUNCIADA_TIMEOUT_MS;
  }

  getSupportedCapabilities(): PronunciationCapabilities {
    const configured = Boolean(this.serverUrl && this.internalToken);
    return {
      providerName: this.name,
      configured,
      statusMessage: configured
        ? "Dịch vụ đánh giá phát âm nội bộ Pronunciada đã sẵn sàng."
        : UNCONFIGURED_STATUS_MESSAGE,
      supportedAccents: ["en-US", "en-GB"],
      supportsPhonemeAssessment: configured,
      supportsSyllableAssessment: configured,
      supportsStressAssessment: configured,
      supportsReferenceAudio: false,
      supportsFluencyForSingleWord: false,
      supportsProsodyForSingleWord: false,
      maxAudioBytes: PRONUNCIATION_MAX_AUDIO_BYTES,
      maxDurationSeconds: Math.round(PRONUNCIATION_MAX_DURATION_MS / 1000),
      acceptedAudioFormats: ["audio/wav"],
    };
  }

  async assess(
    input: PronunciationAssessmentRequest
  ): Promise<NormalizedPronunciationAssessment> {
    const targetText = input.referenceText.trim();
    const isSingleWord = targetText.split(/\s+/).filter(Boolean).length <= 1;
    const timeoutMs = input.timeoutMs || this.defaultTimeoutMs;

    if (!this.serverUrl || !this.internalToken) {
      return buildPronunciadaErrorResult({
        status: "unconfigured",
        targetText,
        accent: input.accent,
        isSingleWord,
        configured: false,
        headline: UNCONFIGURED_STATUS_MESSAGE,
        summary:
          "Thiếu cấu hình PRONUNCIADA_SERVER_URL hoặc PRONUNCIADA_INTERNAL_TOKEN cho dịch vụ nội bộ.",
        nextAttemptTips: [
          "Khởi động local Pronunciada sidecar và cấu hình đầy đủ biến môi trường.",
        ],
      });
    }

    // Refuse invalid or silent audio locally before calling the Python sidecar
    const audioCheck = validatePronunciationAudioBuffer(
      input.audioBuffer,
      input.mimeType
    );
    if (!audioCheck.ok) {
      const isNoSpeech =
        audioCheck.code === "SILENT_AUDIO" ||
        audioCheck.code === "EMPTY_AUDIO" ||
        audioCheck.code === "AUDIO_TOO_SHORT";
      return buildPronunciadaErrorResult({
        status: isNoSpeech ? "no_speech" : "provider_error",
        targetText,
        accent: input.accent,
        isSingleWord,
        configured: true,
        headline: isNoSpeech
          ? "Không có âm thanh hợp lệ để chấm phát âm"
          : "Tệp âm thanh không hợp lệ",
        summary: audioCheck.message,
        nextAttemptTips: ["Kiểm tra micro và thử ghi âm lại từ mục tiêu."],
        recognitionStatus: audioCheck.code,
      });
    }

    const startedAt = Date.now();
    try {
      const formData = new FormData();
      const audioBlob = new Blob([new Uint8Array(input.audioBuffer)], {
        type: "audio/wav",
      });
      formData.append("audio", audioBlob, "recording.wav");
      formData.append("text", targetText);

      const response = await fetch(`${this.serverUrl}/v1/assess`, {
        method: "POST",
        headers: {
          "X-Internal-Token": this.internalToken,
        },
        body: formData,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });

      const latencyMs = Date.now() - startedAt;

      if (response.status === 401 || response.status === 403) {
        return buildPronunciadaErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          configured: true,
          headline: "Xác thực tới Pronunciada sidecar không thành công",
          summary:
            "PRONUNCIADA_INTERNAL_TOKEN giữa Next.js và Python sidecar không khớp.",
          nextAttemptTips: [
            "Kiểm tra lại PRONUNCIADA_INTERNAL_TOKEN khi khởi động sidecar và trong .env.",
          ],
          latencyMs,
          recognitionStatus: `HTTP_${response.status}`,
        });
      }

      if (!response.ok) {
        return buildPronunciadaErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          configured: true,
          headline: "Dịch vụ Pronunciada nội bộ gặp sự cố",
          summary: `Sidecar trả về mã HTTP ${response.status}. Vui lòng thử lại hoặc kiểm tra log của sidecar.`,
          nextAttemptTips: ["Kiểm tra trạng thái /health của sidecar rồi thử lại."],
          latencyMs,
          recognitionStatus: `HTTP_${response.status}`,
        });
      }

      let parsedJson: unknown;
      try {
        parsedJson = await response.json();
      } catch {
        return buildPronunciadaErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          configured: true,
          headline: "Dữ liệu phản hồi từ Pronunciada không hợp lệ",
          summary: "Không thể giải mã JSON từ sidecar Pronunciada.",
          nextAttemptTips: ["Khởi động lại sidecar và thử chấm lại."],
          latencyMs,
          recognitionStatus: "INVALID_JSON",
        });
      }

      return normalizePronunciadaResponse(parsedJson, {
        targetText,
        accent: input.accent,
        latencyMs,
      });
    } catch (error: unknown) {
      const latencyMs = Date.now() - startedAt;
      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");

      if (isTimeout) {
        return buildPronunciadaErrorResult({
          status: "timeout",
          targetText,
          accent: input.accent,
          isSingleWord,
          configured: true,
          headline: "Hết thời gian chờ dịch vụ Pronunciada",
          summary: `Sidecar không phản hồi trong giới hạn ${timeoutMs}ms. Bạn có thể giữ bản ghi và thử gửi lại.`,
          nextAttemptTips: [
            "Kiểm tra sidecar trên 127.0.0.1:8001 có đang bận hoặc bị treo không.",
          ],
          latencyMs,
          recognitionStatus: "TIMEOUT",
        });
      }

      return buildPronunciadaErrorResult({
        status: "provider_error",
        targetText,
        accent: input.accent,
        isSingleWord,
        configured: true,
        headline: "Không thể kết nối tới dịch vụ Pronunciada nội bộ",
        summary: `Không kết nối được tới ${this.serverUrl}. Có thể Python sidecar chưa được khởi động hoặc đã dừng.`,
        nextAttemptTips: [
          "Chạy start-sidecar.bat hoặc kiểm tra http://127.0.0.1:8001/health trước khi chấm lại.",
        ],
        latencyMs,
        recognitionStatus: "CONNECTION_ERROR",
      });
    }
  }

  async getReferenceAudio(): Promise<ReferenceAudioResult> {
    return {
      ok: false,
      code: "UNSUPPORTED",
      message:
        "Pronunciada không hỗ trợ phát âm mẫu TTS; hệ thống dùng giọng trình duyệt.",
    };
  }
}
