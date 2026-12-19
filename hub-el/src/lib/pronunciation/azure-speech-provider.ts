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
  WordErrorType,
} from "./types";

const DEFAULT_AZURE_TIMEOUT_MS = 12_000;

const AZURE_VOICES: Record<PronunciationAccent, string> = {
  "en-US": "en-US-JennyNeural",
  "en-GB": "en-GB-SoniaNeural",
};

function clampScore(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, Math.round(value)));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function normalizeWordErrorType(raw: unknown): WordErrorType {
  switch (raw) {
    case "Mispronunciation":
    case "Omission":
    case "Insertion":
    case "UnexpectedBreak":
    case "MissingBreak":
      return raw;
    default:
      return "None";
  }
}

function normalizePhonemeErrorType(
  raw: unknown,
  accuracyScore: number | null,
  isUncertain: boolean
): PhonemeErrorType {
  if (raw === "Omission" || raw === "Insertion" || raw === "Mispronunciation") {
    return raw;
  }
  if (isUncertain) {
    return "Uncertain";
  }
  if (accuracyScore !== null && accuracyScore < 60) {
    return "Mispronunciation";
  }
  return "None";
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildErrorResult(params: {
  status: "no_speech" | "provider_error" | "timeout";
  targetText: string;
  accent: PronunciationAccent;
  isSingleWord: boolean;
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
      provider: "azure-speech",
      configured: true,
      latencyMs: params.latencyMs,
      recognitionStatus: params.recognitionStatus,
    },
  };
}

/**
 * Pure normalizer converting Azure AI Speech REST Pronunciation Assessment JSON
 * (supporting both nested `PronunciationAssessment` and flat fields) into the
 * provider-independent Hub-EL assessment model.
 */
export function normalizeAzurePronunciationResponse(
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
  if (!root) {
    return buildErrorResult({
      status: "provider_error",
      targetText,
      accent: context.accent,
      isSingleWord,
      headline: "Phản hồi từ dịch vụ chấm phát âm không hợp lệ",
      summary: "Dịch vụ trả về cấu trúc dữ liệu không đọc được. Vui lòng thử lại sau.",
      nextAttemptTips: ["Kiểm tra lại kết nối và thử gửi lại bản ghi âm."],
      latencyMs: context.latencyMs,
    });
  }

  const recognitionStatus =
    typeof root.RecognitionStatus === "string" ? root.RecognitionStatus : "";

  if (
    recognitionStatus === "NoMatch" ||
    recognitionStatus === "InitialSilenceTimeout" ||
    recognitionStatus === "BabbleTimeout"
  ) {
    return buildErrorResult({
      status: "no_speech",
      targetText,
      accent: context.accent,
      isSingleWord,
      headline: "Không nhận diện được giọng nói trong bản ghi",
      summary:
        "Bản ghi không có tiếng nói rõ hoặc bị ngắt quãng quá sớm. Hãy đọc rõ từ mục tiêu gần micro hơn.",
      nextAttemptTips: [
        "Giữ khoảng cách gần micro (15–20 cm) và tránh tiếng ồn nền.",
        "Bấm ghi âm, đợi nửa giây rồi đọc rõ từ mục tiêu.",
      ],
      latencyMs: context.latencyMs,
      recognitionStatus,
    });
  }

  const nBestList = Array.isArray(root.NBest) ? root.NBest : [];
  const topCandidate = asRecord(nBestList[0]);

  if (!topCandidate) {
    return buildErrorResult({
      status: recognitionStatus === "Success" ? "no_speech" : "provider_error",
      targetText,
      accent: context.accent,
      isSingleWord,
      headline: "Chưa đủ dữ liệu nhận diện phát âm",
      summary:
        "Hệ thống chưa nhận diện được âm tiết nào khớp với giọng nói. Vui lòng thu âm lại.",
      nextAttemptTips: ["Thử đọc lại to và rõ ràng hơn."],
      latencyMs: context.latencyMs,
      recognitionStatus: recognitionStatus || undefined,
    });
  }

  const paNode = asRecord(topCandidate.PronunciationAssessment) ?? topCandidate;
  const accuracyScore = clampScore(paNode.AccuracyScore);
  const completenessScore = clampScore(paNode.CompletenessScore);
  const rawOverall = clampScore(paNode.PronScore ?? paNode.PronunciationScore);

  // Never fabricate Fluency/Prosody for single-word practice items
  const fluencyScore = isSingleWord ? null : clampScore(paNode.FluencyScore);
  const prosodyScore = isSingleWord ? null : clampScore(paNode.ProsodyScore);

  const recognizedText =
    typeof root.DisplayText === "string" && root.DisplayText.trim()
      ? root.DisplayText.trim()
      : typeof topCandidate.Display === "string" && topCandidate.Display.trim()
        ? topCandidate.Display.trim()
        : typeof topCandidate.Lexical === "string" && topCandidate.Lexical.trim()
          ? topCandidate.Lexical.trim()
          : null;

  const rawWords = Array.isArray(topCandidate.Words) ? topCandidate.Words : [];
  const wordResults: WordAssessment[] = [];
  const allPhonemes: PhonemeAssessment[] = [];
  const allSyllables: SyllableAssessment[] = [];

  for (const rawWordItem of rawWords) {
    const wNode = asRecord(rawWordItem);
    if (!wNode) continue;

    const wText = typeof wNode.Word === "string" ? wNode.Word.trim() : "";
    if (!wText) continue;

    const wPa = asRecord(wNode.PronunciationAssessment) ?? wNode;
    const wordAccuracy = clampScore(wPa.AccuracyScore);
    const wordErrorType = normalizeWordErrorType(wPa.ErrorType);

    const rawPhonemes = Array.isArray(wNode.Phonemes) ? wNode.Phonemes : [];
    const wordPhonemes: PhonemeAssessment[] = [];

    for (const rawPhonemeItem of rawPhonemes) {
      const pNode = asRecord(rawPhonemeItem);
      if (!pNode) continue;

      const symbol =
        typeof pNode.Phoneme === "string" ? pNode.Phoneme.trim() : "";
      if (!symbol) continue;

      const pPa = asRecord(pNode.PronunciationAssessment) ?? pNode;
      const pScore = clampScore(pPa.AccuracyScore);

      const nBestPhonemesRaw = Array.isArray(pNode.NBestPhonemes)
        ? pNode.NBestPhonemes
        : [];
      const nBestAlternatives: PhonemeAlternative[] = [];
      for (const altRaw of nBestPhonemesRaw) {
        const alt = asRecord(altRaw);
        if (!alt || typeof alt.Phoneme !== "string") continue;
        const altScore = clampScore(alt.Score);
        if (altScore === null) continue;
        nBestAlternatives.push({
          symbol: alt.Phoneme.trim(),
          score: altScore,
        });
      }

      // Mark uncertain detection when score sits in borderline band (60–74) OR when a competing
      // phoneme alternative is nearly tied with the primary recognized phoneme
      const rawErrorType =
        typeof pPa.ErrorType === "string" ? pPa.ErrorType : wordErrorType === "Omission" || wordErrorType === "Insertion" ? wordErrorType : "None";

      const competingAlt = nBestAlternatives.find(
        (alt) =>
          alt.symbol !== symbol &&
          pScore !== null &&
          Math.abs(alt.score - pScore) <= 10
      );

      const isUncertain =
        rawErrorType === "None" &&
        ((pScore !== null && pScore >= 60 && pScore < 75) ||
          Boolean(competingAlt && pScore !== null && pScore < 85));

      const normalizedErrorType = normalizePhonemeErrorType(
        rawErrorType,
        pScore,
        isUncertain
      );

      const phonemeAssessment: PhonemeAssessment = {
        symbol,
        accuracyScore: pScore,
        errorType: normalizedErrorType,
        expectedSymbol: symbol,
        nBestAlternatives:
          nBestAlternatives.length > 0 ? nBestAlternatives : undefined,
        isUncertain,
      };
      wordPhonemes.push(phonemeAssessment);
      allPhonemes.push(phonemeAssessment);
    }

    const rawSyllables = Array.isArray(wNode.Syllables) ? wNode.Syllables : [];
    const wordSyllables: SyllableAssessment[] = [];
    for (const rawSyl of rawSyllables) {
      const sNode = asRecord(rawSyl);
      if (!sNode) continue;
      const sylText =
        typeof sNode.Syllable === "string" ? sNode.Syllable.trim() : "";
      if (!sylText) continue;
      const sPa = asRecord(sNode.PronunciationAssessment) ?? sNode;
      const sylItem: SyllableAssessment = {
        syllable: sylText,
        grapheme:
          typeof sNode.Grapheme === "string" ? sNode.Grapheme.trim() : null,
        accuracyScore: clampScore(sPa.AccuracyScore),
      };
      wordSyllables.push(sylItem);
      allSyllables.push(sylItem);
    }

    wordResults.push({
      word: wText,
      accuracyScore: wordAccuracy,
      errorType: wordErrorType,
      phonemes: wordPhonemes,
      syllables: wordSyllables.length > 0 ? wordSyllables : null,
    });
  }

  const derivedWordScore =
    accuracyScore ??
    (wordResults.length > 0
      ? clampScore(
          wordResults.reduce((sum, w) => sum + (w.accuracyScore ?? 0), 0) /
            wordResults.length
        )
      : null);

  const overallScore = rawOverall ?? derivedWordScore;

  if (overallScore === null && accuracyScore === null && wordResults.length === 0) {
    return buildErrorResult({
      status: "provider_error",
      targetText,
      accent: context.accent,
      isSingleWord,
      headline: "Dịch vụ chưa trả về điểm phát âm",
      summary:
        "Phản hồi từ dịch vụ đánh giá phát âm thiếu chỉ số điểm. Vui lòng thử thu âm lại.",
      nextAttemptTips: ["Kiểm tra micro và thử lại sau ít giây."],
      latencyMs: context.latencyMs,
      recognitionStatus: recognitionStatus || undefined,
    });
  }

  const effectiveAccuracy = accuracyScore ?? derivedWordScore;
  const scoreBand = getPronunciationScoreBand(overallScore);

  const feedback = buildPronunciationFeedback({
    targetText,
    recognizedText,
    overallScore,
    accuracyScore: effectiveAccuracy,
    completenessScore,
    isSingleWord,
    wordResults,
    phonemeResults: allPhonemes,
    syllableResults: allSyllables.length > 0 ? allSyllables : null,
  });

  return {
    assessmentStatus: "assessed",
    overallScore,
    accuracyScore: effectiveAccuracy,
    completenessScore,
    fluencyScore,
    prosodyScore,
    scoreBand,
    recognizedText,
    targetText,
    accent: context.accent,
    isSingleWord,
    wordResults,
    phonemeResults: allPhonemes,
    syllableResults: allSyllables.length > 0 ? allSyllables : null,
    feedback,
    providerMetadata: {
      provider: "azure-speech",
      configured: true,
      latencyMs: context.latencyMs,
      recognitionStatus: recognitionStatus || "Success",
    },
  };
}

export class AzureSpeechPronunciationProvider implements PronunciationProvider {
  readonly name = "azure-speech";
  private readonly subscriptionKey: string;
  private readonly region: string;
  private readonly defaultTimeoutMs: number;
  private readonly sttBaseUrl: string;
  private readonly ttsBaseUrl: string;

  constructor(config: {
    subscriptionKey: string;
    region: string;
    timeoutMs?: number;
    sttBaseUrl?: string;
    ttsBaseUrl?: string;
  }) {
    this.subscriptionKey = config.subscriptionKey.trim();
    this.region = config.region.trim();
    this.defaultTimeoutMs =
      config.timeoutMs && config.timeoutMs > 0
        ? config.timeoutMs
        : DEFAULT_AZURE_TIMEOUT_MS;
    this.sttBaseUrl =
      config.sttBaseUrl?.replace(/\/+$/, "") ||
      `https://${this.region}.stt.speech.microsoft.com`;
    this.ttsBaseUrl =
      config.ttsBaseUrl?.replace(/\/+$/, "") ||
      `https://${this.region}.tts.speech.microsoft.com`;
  }

  getSupportedCapabilities(): PronunciationCapabilities {
    const configured = Boolean(this.subscriptionKey && this.region);
    return {
      providerName: this.name,
      configured,
      statusMessage: configured
        ? "Dịch vụ đánh giá phát âm Azure AI Speech đã sẵn sàng."
        : "Chưa cấu hình dịch vụ đánh giá phát âm",
      supportedAccents: ["en-US", "en-GB"],
      supportsPhonemeAssessment: configured,
      supportsSyllableAssessment: configured,
      supportsStressAssessment: false,
      supportsReferenceAudio: configured,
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
    const startedAt = Date.now();

    const assessmentParams = {
      ReferenceText: targetText,
      GradingSystem: "HundredMark",
      Dimension: "Comprehensive",
      EnableMiscue: true,
      EnableProsodyAssessment: !isSingleWord,
      PhonemeAlphabet: "IPA",
      NBestPhonemeCount: 5,
    };

    const headerValue = Buffer.from(
      JSON.stringify(assessmentParams),
      "utf8"
    ).toString("base64");

    const url = `${this.sttBaseUrl}/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(
      input.accent
    )}&format=detailed`;

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": this.subscriptionKey,
          "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
          Accept: "application/json",
          "Pronunciation-Assessment": headerValue,
        },
        body: new Uint8Array(input.audioBuffer),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });

      const latencyMs = Date.now() - startedAt;

      if (response.status === 401 || response.status === 403) {
        return buildErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          headline: "Xác thực dịch vụ phát âm không thành công",
          summary:
            "Cấu hình khóa truy cập hoặc vùng dịch vụ đánh giá phát âm chưa hợp lệ. Vui lòng liên hệ quản trị viên.",
          nextAttemptTips: ["Kiểm tra cấu hình máy chủ và thử lại sau."],
          latencyMs,
        });
      }

      if (response.status === 429) {
        return buildErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          headline: "Dịch vụ đánh giá phát âm đang quá tải",
          summary:
            "Hệ thống tạm chạm ngưỡng giới hạn xử lý hoặc hạn mức sử dụng. Vui lòng đợi ít phút rồi thử lại.",
          nextAttemptTips: ["Chờ khoảng 30–60 giây trước khi gửi lại bản ghi."],
          latencyMs,
        });
      }

      if (!response.ok) {
        return buildErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          headline: "Dịch vụ đánh giá phát âm tạm thời gặp sự cố",
          summary: `Máy chủ đánh giá trả về trạng thái HTTP ${response.status}. Vui lòng thử lại sau.`,
          nextAttemptTips: ["Thử thu âm lại sau ít giây."],
          latencyMs,
        });
      }

      let parsedJson: unknown;
      try {
        parsedJson = await response.json();
      } catch {
        return buildErrorResult({
          status: "provider_error",
          targetText,
          accent: input.accent,
          isSingleWord,
          headline: "Dữ liệu phản hồi từ dịch vụ không hợp lệ",
          summary:
            "Không thể phân tích kết quả JSON từ dịch vụ đánh giá phát âm.",
          nextAttemptTips: ["Vui lòng thử lại sau ít giây."],
          latencyMs,
        });
      }

      return normalizeAzurePronunciationResponse(parsedJson, {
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
        return buildErrorResult({
          status: "timeout",
          targetText,
          accent: input.accent,
          isSingleWord,
          headline: "Hết thời gian chờ đánh giá phát âm",
          summary:
            "Dịch vụ đánh giá phản hồi chậm quá giới hạn cho phép. Bạn vẫn giữ bản ghi hiện tại và có thể thử gửi lại.",
          nextAttemptTips: [
            "Nhấn gửi chấm lại hoặc thu gọn bản ghi dưới 5 giây.",
          ],
          latencyMs,
        });
      }

      return buildErrorResult({
        status: "provider_error",
        targetText,
        accent: input.accent,
        isSingleWord,
        headline: "Không thể kết nối dịch vụ đánh giá phát âm",
        summary:
          "Kết nối tới nhà cung cấp AI Speech bị gián đoạn. Vui lòng thử lại sau.",
        nextAttemptTips: ["Kiểm tra mạng và thử gửi lại."],
        latencyMs,
      });
    }
  }

  async getReferenceAudio(input: {
    text: string;
    accent: PronunciationAccent;
    timeoutMs?: number;
  }): Promise<ReferenceAudioResult> {
    const cleanText = input.text.trim();
    if (!cleanText) {
      return {
        ok: false,
        code: "UNSUPPORTED",
        message: "Thiếu từ vựng cần phát âm mẫu.",
      };
    }

    const voice = AZURE_VOICES[input.accent] || AZURE_VOICES["en-US"];
    const ssml = `<speak version='1.0' xml:lang='${input.accent}'><voice name='${voice}'><prosody rate='-5%'>${escapeXml(cleanText)}</prosody></voice></speak>`;
    const timeoutMs = input.timeoutMs || this.defaultTimeoutMs;

    try {
      const response = await fetch(`${this.ttsBaseUrl}/cognitiveservices/v1`, {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": this.subscriptionKey,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-16khz-64kbitrate-mono-mp3",
          "User-Agent": "HubEL-Vocabulary-Trainer",
        },
        body: ssml,
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });

      if (!response.ok) {
        return {
          ok: false,
          code: "PROVIDER_ERROR",
          message: `Không thể tạo âm thanh mẫu từ máy chủ (HTTP ${response.status}).`,
        };
      }

      const arrayBuffer = await response.arrayBuffer();
      return {
        ok: true,
        audioBuffer: Buffer.from(arrayBuffer),
        contentType: "audio/mpeg",
        accent: input.accent,
        provider: this.name,
      };
    } catch (error: unknown) {
      const isTimeout =
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError");
      return {
        ok: false,
        code: isTimeout ? "TIMEOUT" : "PROVIDER_ERROR",
        message: isTimeout
          ? "Hết thời gian chờ tạo âm thanh mẫu."
          : "Không thể tải âm thanh mẫu từ nhà cung cấp.",
      };
    }
  }
}
