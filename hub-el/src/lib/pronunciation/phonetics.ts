export interface ReliablePhoneticsResult {
  ipa: string | null;
  ipaAvailable: boolean;
  ipaSource: "vocabulary_record" | "none";
  syllables: string[] | null;
  primaryStressIndex: number | null;
  rawPhoneticHint: string | null;
  contextSentence: string | null;
}

const VIETNAMESE_DIACRITIC_REGEX =
  /[ăâđêôơưáàảãạắằẳẵặấầẩẫậéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/i;

const UNAMBIGUOUS_IPA_SYMBOLS_REGEX =
  /[əɪʊɛɔæɑɒʌɜɝθðʃʒŋʧʤɾɹɫɡˈˌːˑ̩ʰʷʲ]/;

const ALLOWED_IPA_CHARS_REGEX =
  /^[a-zəɪʊɛɔæɑɒʌɜɝθðʃʒŋʧʤɾɹɫɡʔɲɳɭçxɣʁˈˌːˑ̩ʰʷʲ.\-()\s͡~]+$/i;

const NON_ENGLISH_SCRIPT_REGEX =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/;

export type LanguageSupportStatus =
  | "supported"
  | "unsupported_language"
  | "unknown_language";

export interface VocabularyLanguageClassification {
  status: LanguageSupportStatus;
  message: string | null;
}

export const UNSUPPORTED_LANGUAGE_MESSAGE =
  "Ngôn ngữ này hiện chưa được hỗ trợ đánh giá phát âm.";
export const UNKNOWN_LANGUAGE_MESSAGE =
  "Chưa xác định được ngôn ngữ của từ vựng này nên hệ thống không thể đánh giá phát âm.";

export function isEnglishLanguageLabel(language?: string | null): boolean {
  if (!language || typeof language !== "string") {
    return false;
  }
  const normalized = language.trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === "tiếng anh" ||
    normalized === "tieng anh" ||
    normalized === "english" ||
    normalized === "en" ||
    normalized === "en-us" ||
    normalized === "en-gb" ||
    normalized === "en_us" ||
    normalized === "en_gb"
  );
}

/**
 * Classifies whether a vocabulary item is eligible for English pronunciation assessment
 * strictly from the item/lesson language metadata (never from UI locale, and never
 * defaulting missing/unknown metadata to English).
 */
export function classifyVocabularyLanguage(
  language?: string | null,
  word?: string | null
): VocabularyLanguageClassification {
  const trimmedLang = typeof language === "string" ? language.trim() : "";
  const normalizedLang = trimmedLang.toLowerCase();

  if (
    !normalizedLang ||
    normalizedLang === "unknown" ||
    normalizedLang === "chưa xác định" ||
    normalizedLang === "chua xac dinh" ||
    normalizedLang === "n/a" ||
    normalizedLang === "none"
  ) {
    return {
      status: "unknown_language",
      message: UNKNOWN_LANGUAGE_MESSAGE,
    };
  }

  if (isEnglishLanguageLabel(trimmedLang)) {
    if (typeof word === "string" && word.trim() && !isEnglishPracticeWord(word)) {
      return {
        status: "unsupported_language",
        message: UNSUPPORTED_LANGUAGE_MESSAGE,
      };
    }
    return { status: "supported", message: null };
  }

  return {
    status: "unsupported_language",
    message: UNSUPPORTED_LANGUAGE_MESSAGE,
  };
}

export function isEnglishPracticeWord(word: string): boolean {
  if (!word || typeof word !== "string") return false;
  const trimmed = word.trim();
  if (trimmed.length === 0 || trimmed.length > 80) return false;
  if (NON_ENGLISH_SCRIPT_REGEX.test(trimmed)) return false;
  if (VIETNAMESE_DIACRITIC_REGEX.test(trimmed)) return false;
  if (!/[A-Za-z]/.test(trimmed)) return false;
  return /^[A-Za-z0-9][A-Za-z0-9\s'’-]*$/.test(trimmed);
}

function sanitizeLineText(text: string): string {
  return text
    .replace(/\?(?=[a-z])/gi, (m, offset: number, str: string) =>
      offset > 0 && /[a-z]/i.test(str[offset - 1] || "") ? " " : m
    )
    .replace(/\s+/g, " ")
    .trim();
}

function isValidIpaBody(candidate: string, requireUnambiguousMarker: boolean): boolean {
  const cleaned = candidate.trim();
  if (!cleaned || cleaned.length > 64) return false;
  if (/\d/.test(cleaned)) return false;
  if (VIETNAMESE_DIACRITIC_REGEX.test(cleaned)) return false;
  if (!ALLOWED_IPA_CHARS_REGEX.test(cleaned)) return false;
  if (requireUnambiguousMarker && !UNAMBIGUOUS_IPA_SYMBOLS_REGEX.test(cleaned)) {
    return false;
  }
  // Reject multi-word hints unless it actually uses IPA symbols
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length > 4) return false;
  if (words.length > 1 && !UNAMBIGUOUS_IPA_SYMBOLS_REGEX.test(cleaned)) {
    return false;
  }
  return true;
}

/**
 * Splits a verified IPA transcription into syllables ONLY when explicit syllable
 * separators (`.`) or explicit internal stress markers (`ˈ` / `ˌ`) are present.
 * Never guesses syllable breaks by heuristics.
 */
function extractSyllablesAndStressFromVerifiedIpa(ipaBody: string): {
  syllables: string[] | null;
  primaryStressIndex: number | null;
} {
  if (!ipaBody) {
    return { syllables: null, primaryStressIndex: null };
  }

  const dotParts = ipaBody
    .split(".")
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: string[] = [];
  for (const part of dotParts) {
    const subParts = part
      .replace(/([ˈˌ])/g, "|$1")
      .split("|")
      .map((s) => s.trim())
      .filter(Boolean);
    segments.push(...subParts);
  }

  if (segments.length <= 1) {
    return { syllables: null, primaryStressIndex: null };
  }

  const stressIdx = segments.findIndex((seg) => seg.includes("ˈ"));
  return {
    syllables: segments,
    primaryStressIndex: stressIdx >= 0 ? stressIdx : null,
  };
}

/**
 * Extracts reliable IPA transcription, syllable boundaries, primary stress index,
 * and learning context sentence from a Vocabulary record's `englishDesc`.
 *
 * Strictly rejects informal Vietnamese phonetic approximations (e.g. `[áp-pồ]`,
 * `[ek-sơ-sai]`) or plain spelling hints so unverified IPA is never fabricated.
 */
export function extractReliablePhonetics(
  englishDesc?: string | null
): ReliablePhoneticsResult {
  if (!englishDesc || typeof englishDesc !== "string" || !englishDesc.trim()) {
    return {
      ipa: null,
      ipaAvailable: false,
      ipaSource: "none",
      syllables: null,
      primaryStressIndex: null,
      rawPhoneticHint: null,
      contextSentence: null,
    };
  }

  const normalized = englishDesc.replace(/\r\n/g, "\n");
  const lines = normalized
    .split("\n")
    .map((line) => sanitizeLineText(line))
    .filter(Boolean);

  const line1 = lines[0] || "";
  const contextSentence = lines.length > 1 ? lines.slice(1).join(" ").trim() : null;

  const slashMatch = line1.match(/\/([^/\n]{1,64})\//);
  const bracketMatch = line1.match(/\[([^\]\n]{1,64})\]/);

  const rawPhoneticHint = slashMatch?.[0] || bracketMatch?.[0] || null;

  let verifiedBody: string | null = null;
  if (slashMatch?.[1] && isValidIpaBody(slashMatch[1], false)) {
    verifiedBody = slashMatch[1].trim();
  } else if (bracketMatch?.[1] && isValidIpaBody(bracketMatch[1], true)) {
    verifiedBody = bracketMatch[1].trim();
  }

  if (!verifiedBody) {
    // Handle single-line English explanation where line 1 has no phonetic delimiters
    const singleLineContext =
      lines.length === 1 && !slashMatch && !bracketMatch ? line1 : contextSentence;
    return {
      ipa: null,
      ipaAvailable: false,
      ipaSource: "none",
      syllables: null,
      primaryStressIndex: null,
      rawPhoneticHint,
      contextSentence: singleLineContext || null,
    };
  }

  const { syllables, primaryStressIndex } =
    extractSyllablesAndStressFromVerifiedIpa(verifiedBody);

  return {
    ipa: `/${verifiedBody}/`,
    ipaAvailable: true,
    ipaSource: "vocabulary_record",
    syllables,
    primaryStressIndex,
    rawPhoneticHint,
    contextSentence: contextSentence || null,
  };
}
