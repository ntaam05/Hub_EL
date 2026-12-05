export type PronunciationAccent = "en-US" | "en-GB";

export type PronunciationProviderStatus = "ready" | "unconfigured";

export type PronunciationAssessmentStatus =
  | "assessed"
  | "unconfigured"
  | "no_speech"
  | "provider_error"
  | "timeout"
  | "unsupported_language"
  | "unknown_language";

export type PronunciationLanguageSupportStatus =
  | "supported"
  | "unsupported_language"
  | "unknown_language";

export type PhonemeErrorType =
  | "None"
  | "Mispronunciation"
  | "Omission"
  | "Insertion"
  | "Uncertain";

export interface PhonemeAlternative {
  symbol: string;
  score: number;
}

export interface PhonemeAssessment {
  symbol: string;
  accuracyScore: number | null;
  errorType: PhonemeErrorType;
  expectedSymbol?: string | null;
  nBestAlternatives?: PhonemeAlternative[];
  isUncertain?: boolean;
}

export interface SyllableAssessment {
  syllable: string;
  grapheme?: string | null;
  accuracyScore: number | null;
}

export type WordErrorType =
  | "None"
  | "Mispronunciation"
  | "Omission"
  | "Insertion"
  | "UnexpectedBreak"
  | "MissingBreak";

export interface WordAssessment {
  word: string;
  accuracyScore: number | null;
  errorType: WordErrorType;
  phonemes: PhonemeAssessment[];
  syllables?: SyllableAssessment[] | null;
}

export interface PronunciationScoreBand {
  key: "excellent" | "good" | "needs_practice" | "retry";
  label: string;
  minScore: number;
  maxScore: number;
}

export const PRONUNCIATION_SCORE_BANDS: readonly PronunciationScoreBand[] = [
  { key: "excellent", label: "Rất tốt", minScore: 90, maxScore: 100 },
  { key: "good", label: "Tốt", minScore: 75, maxScore: 89 },
  { key: "needs_practice", label: "Cần luyện thêm", minScore: 60, maxScore: 74 },
  { key: "retry", label: "Nên luyện lại", minScore: 0, maxScore: 59 },
] as const;

export function getPronunciationScoreBand(
  score: number | null | undefined
): PronunciationScoreBand | null {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return null;
  }
  const rounded = Math.max(0, Math.min(100, Math.round(score)));
  for (const band of PRONUNCIATION_SCORE_BANDS) {
    if (rounded >= band.minScore && rounded <= band.maxScore) {
      return band;
    }
  }
  return PRONUNCIATION_SCORE_BANDS[PRONUNCIATION_SCORE_BANDS.length - 1];
}

export interface PronunciationCapabilities {
  providerName: string;
  configured: boolean;
  statusMessage: string;
  supportedAccents: PronunciationAccent[];
  supportsPhonemeAssessment: boolean;
  supportsSyllableAssessment: boolean;
  supportsStressAssessment: boolean;
  supportsReferenceAudio: boolean;
  supportsFluencyForSingleWord: boolean;
  supportsProsodyForSingleWord: boolean;
  maxAudioBytes: number;
  maxDurationSeconds: number;
  acceptedAudioFormats: string[];
}

export interface PronunciationPhonemeTip {
  symbol: string;
  status: "error" | "uncertain";
  message: string;
}

export interface PronunciationFeedbackSummary {
  headline: string;
  summary: string;
  syllableNote: string | null;
  stressNote: string | null;
  phonemeTips: PronunciationPhonemeTip[];
  nextAttemptTips: string[];
}

export interface PronunciationProviderMetadata {
  provider: string;
  configured: boolean;
  latencyMs?: number;
  recognitionStatus?: string;
}

export interface NormalizedPronunciationAssessment {
  assessmentStatus: PronunciationAssessmentStatus;
  overallScore: number | null;
  accuracyScore: number | null;
  completenessScore: number | null;
  fluencyScore?: number | null;
  prosodyScore?: number | null;
  scoreBand: PronunciationScoreBand | null;
  recognizedText: string | null;
  targetText: string;
  accent: PronunciationAccent;
  isSingleWord: boolean;
  wordResults: WordAssessment[];
  phonemeResults: PhonemeAssessment[];
  syllableResults?: SyllableAssessment[] | null;
  feedback: PronunciationFeedbackSummary;
  providerMetadata: PronunciationProviderMetadata;
}

export interface PronunciationAssessmentRequest {
  audioBuffer: Buffer;
  mimeType: string;
  referenceText: string;
  accent: PronunciationAccent;
  durationMs?: number;
  timeoutMs?: number;
}

export type ReferenceAudioResult =
  | {
      ok: true;
      audioBuffer: Buffer;
      contentType: string;
      accent: PronunciationAccent;
      provider: string;
    }
  | {
      ok: false;
      code: "UNCONFIGURED" | "PROVIDER_ERROR" | "TIMEOUT" | "UNSUPPORTED";
      message: string;
    };

export interface PronunciationProvider {
  readonly name: string;
  getSupportedCapabilities(): PronunciationCapabilities;
  assess(
    input: PronunciationAssessmentRequest
  ): Promise<NormalizedPronunciationAssessment>;
  getReferenceAudio?(input: {
    text: string;
    accent: PronunciationAccent;
    timeoutMs?: number;
  }): Promise<ReferenceAudioResult>;
}

export interface VocabularyPronunciationMetadata {
  vocabId: number;
  cardId: number;
  cardTitle: string;
  word: string;
  meaning: string;
  pos: string | null;
  language: string | null;
  isEnglishEligible: boolean;
  languageSupportStatus: PronunciationLanguageSupportStatus;
  languageSupportMessage: string | null;
  contextSentence: string | null;
  readingSnippet: string | null;
  ipa: string | null;
  ipaAvailable: boolean;
  ipaSource: "vocabulary_record" | "none";
  syllables: string[] | null;
  primaryStressIndex: number | null;
  rawPhoneticHint: string | null;
  capabilities: PronunciationCapabilities;
}

export const PRONUNCIATION_MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const PRONUNCIATION_MAX_DURATION_MS = 10_000;
export const PRONUNCIATION_MIN_DURATION_MS = 200;
