import {
  NormalizedPronunciationAssessment,
  PRONUNCIATION_MAX_AUDIO_BYTES,
  PRONUNCIATION_MAX_DURATION_MS,
  PronunciationAssessmentRequest,
  PronunciationCapabilities,
  PronunciationProvider,
  ReferenceAudioResult,
} from "./types";

export const UNCONFIGURED_STATUS_MESSAGE =
  "Chưa cấu hình dịch vụ đánh giá phát âm";

export class UnconfiguredPronunciationProvider implements PronunciationProvider {
  readonly name = "unconfigured";

  getSupportedCapabilities(): PronunciationCapabilities {
    return {
      providerName: this.name,
      configured: false,
      statusMessage: UNCONFIGURED_STATUS_MESSAGE,
      supportedAccents: ["en-US", "en-GB"],
      supportsPhonemeAssessment: false,
      supportsSyllableAssessment: false,
      supportsStressAssessment: false,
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

    return {
      assessmentStatus: "unconfigured",
      overallScore: null,
      accuracyScore: null,
      completenessScore: null,
      fluencyScore: null,
      prosodyScore: null,
      scoreBand: null,
      recognizedText: null,
      targetText,
      accent: input.accent,
      isSingleWord,
      wordResults: [],
      phonemeResults: [],
      syllableResults: null,
      feedback: {
        headline: UNCONFIGURED_STATUS_MESSAGE,
        summary:
          "Máy chủ chưa cấu hình khóa API đánh giá phát âm chuyên sâu. Bạn vẫn có thể nghe phát âm mẫu và ghi âm lại giọng đọc của mình để tự đối chiếu.",
        syllableNote: null,
        stressNote: null,
        phonemeTips: [],
        nextAttemptTips: [
          "Nghe lại phát âm chuẩn và nghe lại bản thu của bạn để tự kiểm tra âm đầu, trọng âm và âm cuối.",
          "Quản trị viên có thể cấu hình AZURE_SPEECH_KEY và AZURE_SPEECH_REGION để bật chấm điểm âm vị thực tế.",
        ],
      },
      providerMetadata: {
        provider: this.name,
        configured: false,
      },
    };
  }

  async getReferenceAudio(): Promise<ReferenceAudioResult> {
    return {
      ok: false,
      code: "UNCONFIGURED",
      message: "Chưa cấu hình dịch vụ phát âm mẫu từ máy chủ.",
    };
  }
}
