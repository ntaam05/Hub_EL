"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  HelpCircle,
  History,
  Loader2,
  Mic,
  MicOff,
  MinusCircle,
  Play,
  PlusCircle,
  RefreshCw,
  Square,
  Volume2,
  X,
  XCircle,
} from "lucide-react";
import {
  mapRecorderErrorToVietnamese,
  PronunciationAudioRecorder,
  RecordedPronunciationAudio,
} from "@/lib/pronunciation/browser-recorder";
import {
  classifyVocabularyLanguage,
  extractReliablePhonetics,
} from "@/lib/pronunciation/phonetics";
import {
  NormalizedPronunciationAssessment,
  PhonemeAssessment,
  PronunciationAccent,
  VocabularyPronunciationMetadata,
} from "@/lib/pronunciation/types";
import { cn } from "@/lib/utils";

export interface PronunciationTrainerVocabProp {
  id: number;
  cardId: number;
  word: string;
  meaning: string;
  pos?: string | null;
  englishDesc?: string | null;
  language?: string | null;
  cardTitle: string;
}

type PracticeUiState =
  | "idle"
  | "requesting_permission"
  | "recording"
  | "recorded"
  | "submitting"
  | "result"
  | "error";

interface SessionAttemptItem {
  id: string;
  attemptedAt: string;
  accent: PronunciationAccent;
  overallScore: number;
  accuracyScore: number | null;
  completenessScore: number | null;
  bandLabel: string;
  weakPhonemes: string[];
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `pron-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function speakWithBrowserSpeech(word: string, accent: PronunciationAccent): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(word);
  utterance.lang = accent;
  const voices = window.speechSynthesis.getVoices();
  const accentLower = accent.toLowerCase();
  const exactVoice = voices.find(
    (v) => v.lang.replace("_", "-").toLowerCase() === accentLower
  );
  const preferredExact = voices.find(
    (v) =>
      v.lang.replace("_", "-").toLowerCase() === accentLower &&
      /Google|Natural|Microsoft|Jenny|Sonia/i.test(v.name)
  );
  const fallbackEnglish = voices.find((v) =>
    v.lang.toLowerCase().startsWith("en")
  );
  utterance.voice = preferredExact || exactVoice || fallbackEnglish || null;
  utterance.rate = 0.85;
  window.speechSynthesis.speak(utterance);
  return true;
}

function getPhonemeBadgeMeta(phoneme: PhonemeAssessment) {
  if (phoneme.errorType === "Omission") {
    return {
      label: "Thiếu âm",
      icon: MinusCircle,
      classes:
        "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70",
    };
  }
  if (phoneme.errorType === "Insertion") {
    return {
      label: "Dư âm",
      icon: PlusCircle,
      classes:
        "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70",
    };
  }
  if (
    phoneme.errorType === "Mispronunciation" ||
    (typeof phoneme.accuracyScore === "number" && phoneme.accuracyScore < 60)
  ) {
    return {
      label: "Cần chỉnh",
      icon: XCircle,
      classes:
        "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70",
    };
  }
  if (
    phoneme.isUncertain ||
    phoneme.errorType === "Uncertain" ||
    (typeof phoneme.accuracyScore === "number" && phoneme.accuracyScore < 75)
  ) {
    return {
      label: "Chưa rõ",
      icon: HelpCircle,
      classes:
        "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/70",
    };
  }
  return {
    label: "Đúng",
    icon: CheckCircle2,
    classes:
      "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70",
  };
}

function getScoreColorClasses(score: number): string {
  if (score >= 90) {
    return "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70";
  }
  if (score >= 75) {
    return "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70";
  }
  if (score >= 60) {
    return "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70";
  }
  return "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70";
}

export function PronunciationTrainerModal({
  vocab,
  onClose,
}: {
  vocab: PronunciationTrainerVocabProp;
  onClose: () => void;
}) {
  const initialPhonetics = useMemo(
    () => extractReliablePhonetics(vocab.englishDesc),
    [vocab.englishDesc]
  );

  const [metadata, setMetadata] =
    useState<VocabularyPronunciationMetadata | null>(null);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [accent, setAccent] = useState<PronunciationAccent>("en-US");
  const [uiState, setUiState] = useState<PracticeUiState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recording, setRecording] =
    useState<RecordedPronunciationAudio | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [assessment, setAssessment] =
    useState<NormalizedPronunciationAssessment | null>(null);
  const [attemptHistory, setAttemptHistory] = useState<SessionAttemptItem[]>(
    []
  );

  const [isLoadingRefAudio, setIsLoadingRefAudio] = useState(false);
  const [refAudioSourceNote, setRefAudioSourceNote] = useState<string | null>(
    null
  );

  const recorderRef = useRef<PronunciationAudioRecorder | null>(null);
  const submitLockRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const refAudioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const refObjectUrlRef = useRef<string | null>(null);

  const cleanupRefAudio = useCallback(() => {
    if (refAudioPlayerRef.current) {
      refAudioPlayerRef.current.pause();
      refAudioPlayerRef.current = null;
    }
    if (refObjectUrlRef.current) {
      URL.revokeObjectURL(refObjectUrlRef.current);
      refObjectUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  // Lock background scroll (both body and main shell container) while modal is open
  useEffect(() => {
    const prevBodyOverflow = document.body.style.overflow;
    const mainEl = document.querySelector("main") as HTMLElement | null;
    const prevMainOverflow = mainEl ? mainEl.style.overflow : "";

    document.body.style.overflow = "hidden";
    if (mainEl) mainEl.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = prevBodyOverflow;
      if (mainEl) mainEl.style.overflow = prevMainOverflow;
    };
  }, []);

  // Cleanup microphone stream, timers, object URLs, and pending requests on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      recorderRef.current?.dispose();
      recorderRef.current = null;
      cleanupRefAudio();
    };
  }, [cleanupRefAudio]);

  // Load pronunciation metadata & provider capabilities
  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingMeta(true);
    setMetaError(null);

    const params = new URLSearchParams({
      cardId: String(vocab.cardId),
      word: vocab.word,
      vocabId: String(vocab.id),
    });

    fetch(`/api/v1/vocabulary/pronunciation/metadata?${params.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: VocabularyPronunciationMetadata;
          error?: { message?: string };
        } | null;

        if (!res.ok || !json?.success || !json.data) {
          throw new Error(
            json?.error?.message ||
              "Không thể tải thông tin phát âm của từ vựng."
          );
        }
        setMetadata(json.data);
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setMetaError(
          err instanceof Error
            ? err.message
            : "Lỗi tải thông tin luyện phát âm."
        );
      })
      .finally(() => {
        setIsLoadingMeta(false);
      });

    return () => controller.abort();
  }, [vocab.cardId, vocab.id, vocab.word]);

  const handleCloseModal = useCallback(() => {
    abortControllerRef.current?.abort();
    recorderRef.current?.dispose();
    cleanupRefAudio();
    onClose();
  }, [cleanupRefAudio, onClose]);

  const handlePlayReferenceAudio = useCallback(async () => {
    cleanupRefAudio();

    const canTryServerAudio = metadata?.capabilities?.supportsReferenceAudio;
    if (canTryServerAudio) {
      setIsLoadingRefAudio(true);
      try {
        const params = new URLSearchParams({
          cardId: String(vocab.cardId),
          word: vocab.word,
          vocabId: String(vocab.id),
          accent,
        });
        const res = await fetch(
          `/api/v1/vocabulary/pronunciation/reference-audio?${params.toString()}`,
          { cache: "no-store" }
        );
        if (res.ok && res.headers.get("content-type")?.includes("audio/")) {
          const audioBlob = await res.blob();
          const url = URL.createObjectURL(audioBlob);
          refObjectUrlRef.current = url;
          const audio = new Audio(url);
          refAudioPlayerRef.current = audio;
          setRefAudioSourceNote(`Âm thanh mẫu AI (${accent})`);
          await audio.play();
          setIsLoadingRefAudio(false);
          return;
        }
      } catch {
        // Fallback smoothly to browser Web Speech synthesis below
      } finally {
        setIsLoadingRefAudio(false);
      }
    }

    const spoke = speakWithBrowserSpeech(vocab.word, accent);
    if (spoke) {
      setRefAudioSourceNote(`Âm thanh mẫu từ trình duyệt (${accent})`);
    } else {
      setRefAudioSourceNote("Trình duyệt không hỗ trợ đọc phát âm mẫu.");
    }
  }, [
    accent,
    cleanupRefAudio,
    metadata?.capabilities?.supportsReferenceAudio,
    vocab.cardId,
    vocab.id,
    vocab.word,
  ]);

  const handleStartRecording = useCallback(async () => {
    if (
      uiState === "recording" ||
      uiState === "requesting_permission" ||
      uiState === "submitting"
    ) {
      return;
    }

    if (!PronunciationAudioRecorder.isSupported()) {
      setUiState("error");
      setErrorMessage(
        "Trình duyệt của bạn không hỗ trợ ghi âm trực tiếp qua Web Audio API."
      );
      return;
    }

    cleanupRefAudio();
    recorderRef.current?.revokeActiveObjectUrl();
    setRecording(null);
    setErrorMessage(null);
    setAssessment(null);
    setElapsedMs(0);
    setUiState("requesting_permission");

    if (!recorderRef.current) {
      recorderRef.current = new PronunciationAudioRecorder();
    }

    const maxDurationMs =
      (metadata?.capabilities?.maxDurationSeconds || 10) * 1000;

    try {
      await recorderRef.current.start({
        maxDurationMs: Math.min(8000, maxDurationMs),
        onTick: (ms) => setElapsedMs(ms),
        onAutoStop: (recordedClip) => {
          setRecording(recordedClip);
          setIdempotencyKey(createIdempotencyKey());
          setUiState("recorded");
        },
        onError: (msg) => {
          setErrorMessage(msg);
          setUiState("error");
        },
      });
      setUiState("recording");
    } catch (err: unknown) {
      recorderRef.current?.cancel();
      setErrorMessage(mapRecorderErrorToVietnamese(err));
      setUiState("error");
    }
  }, [cleanupRefAudio, metadata?.capabilities?.maxDurationSeconds, uiState]);

  const handleStopRecording = useCallback(() => {
    if (!recorderRef.current || uiState !== "recording") return;
    try {
      const recordedClip = recorderRef.current.stop();
      setRecording(recordedClip);
      setIdempotencyKey(createIdempotencyKey());
      setUiState("recorded");
    } catch (err: unknown) {
      setErrorMessage(mapRecorderErrorToVietnamese(err));
      setUiState("error");
    }
  }, [uiState]);

  const handleCancelRecording = useCallback(() => {
    recorderRef.current?.cancel();
    setRecording(null);
    setElapsedMs(0);
    setErrorMessage(null);
    setUiState(assessment ? "result" : "idle");
  }, [assessment]);

  const handleSubmitAssessment = useCallback(async () => {
    if (!recording || submitLockRef.current || uiState === "submitting") return;

    submitLockRef.current = true;
    setErrorMessage(null);
    setUiState("submitting");

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const formData = new FormData();
      formData.append("audio", recording.blob, "recording.wav");
      formData.append("cardId", String(vocab.cardId));
      formData.append("word", vocab.word);
      formData.append("vocabId", String(vocab.id));
      formData.append("accent", accent);
      formData.append("idempotencyKey", idempotencyKey || createIdempotencyKey());

      const response = await fetch("/api/v1/vocabulary/pronunciation/assess", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      const json = (await response.json().catch(() => null)) as {
        success?: boolean;
        data?: NormalizedPronunciationAssessment;
        error?: { code?: string; message?: string };
      } | null;

      if (!response.ok || !json?.success || !json.data) {
        if (response.status === 429) {
          throw new Error(
            json?.error?.message ||
              "Bạn gửi yêu cầu quá nhanh. Vui lòng chờ một lát rồi thử lại."
          );
        }
        throw new Error(
          json?.error?.message ||
            "Không thể hoàn tất đánh giá phát âm. Vui lòng thử lại."
        );
      }

      const resultData = json.data;
      setAssessment(resultData);
      setUiState("result");

      if (
        resultData.assessmentStatus === "assessed" &&
        typeof resultData.overallScore === "number"
      ) {
        const weakPhonemes = resultData.phonemeResults
          .filter(
            (p) =>
              p.errorType === "Mispronunciation" ||
              p.errorType === "Omission" ||
              (typeof p.accuracyScore === "number" && p.accuracyScore < 65)
          )
          .map((p) => p.symbol);

        setAttemptHistory((prev) => [
          {
            id: createIdempotencyKey(),
            attemptedAt: new Date().toLocaleTimeString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            }),
            accent: resultData.accent,
            overallScore: resultData.overallScore as number,
            accuracyScore: resultData.accuracyScore,
            completenessScore: resultData.completenessScore,
            bandLabel: resultData.scoreBand?.label || "Đã chấm",
            weakPhonemes,
          },
          ...prev.slice(0, 9),
        ]);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Lỗi kết nối khi gửi bản ghi đánh giá."
      );
      setUiState("error");
    } finally {
      submitLockRef.current = false;
    }
  }, [
    accent,
    idempotencyKey,
    recording,
    uiState,
    vocab.cardId,
    vocab.id,
    vocab.word,
  ]);

  const effectiveIpa = metadata ? metadata.ipa : initialPhonetics.ipa;
  const effectiveIpaAvailable = metadata
    ? metadata.ipaAvailable
    : initialPhonetics.ipaAvailable;
  const effectiveSyllables = metadata
    ? metadata.syllables
    : initialPhonetics.syllables;
  const effectiveStressIdx = metadata
    ? metadata.primaryStressIndex
    : initialPhonetics.primaryStressIndex;
  const effectiveContext =
    metadata?.readingSnippet ||
    metadata?.contextSentence ||
    initialPhonetics.contextSentence;

  const isConfigured = metadata ? metadata.capabilities.configured : false;
  const maxDurationSec = metadata?.capabilities?.maxDurationSeconds || 8;
  const initialLanguageCheck = useMemo(
    () => classifyVocabularyLanguage(vocab.language, vocab.word),
    [vocab.language, vocab.word]
  );
  const languageSupportStatus = metadata
    ? metadata.languageSupportStatus
    : initialLanguageCheck.status;
  const languageSupportMessage =
    metadata?.languageSupportMessage || initialLanguageCheck.message;
  const isSupportedEnglish = languageSupportStatus === "supported";

  // Attempt progression comparison (only claim improvement when latest > previous)
  const attemptComparison = useMemo(() => {
    if (attemptHistory.length < 2) return null;
    const latest = attemptHistory[0];
    const previous = attemptHistory[1];
    const delta = latest.overallScore - previous.overallScore;

    const phonemeCounts = new Map<string, number>();
    for (const item of attemptHistory) {
      for (const sym of new Set(item.weakPhonemes)) {
        phonemeCounts.set(sym, (phonemeCounts.get(sym) || 0) + 1);
      }
    }
    const recurringWeak = Array.from(phonemeCounts.entries())
      .filter(([, count]) => count >= 2)
      .map(([symbol]) => symbol);

    return {
      latestScore: latest.overallScore,
      previousScore: previous.overallScore,
      delta,
      recurringWeak,
    };
  }, [attemptHistory]);

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/60 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pronunciation-trainer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCloseModal();
        }
      }}
    >
      <div className="w-full max-w-2xl max-h-[calc(100dvh-2rem)] bg-white dark:bg-[#0f172a] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* HEADER */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0b1120] shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                <Mic size={14} /> Luyện phát âm AI
              </span>
              {vocab.pos && (
                <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {vocab.pos.trim().toUpperCase()}
                </span>
              )}
            </div>
            <h2
              id="pronunciation-trainer-title"
              className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white truncate mt-0.5"
            >
              {vocab.word}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isSupportedEnglish && (
              <div
                className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
                role="group"
                aria-label="Chọn giọng phát âm mẫu"
              >
                {(["en-US", "en-GB"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setAccent(option)}
                    className={cn(
                      "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors",
                      accent === option
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    )}
                  >
                    {option === "en-US" ? "Anh-Mỹ" : "Anh-Anh"}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={handleCloseModal}
              aria-label="Đóng hộp thoại luyện phát âm"
              className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* BODY */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-5">
          {metaError && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm font-medium flex items-start gap-2.5">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <span>{metaError}</span>
            </div>
          )}

          {/* TARGET WORD, MEANING, IPA & REFERENCE AUDIO */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1.5">
                <p className="text-base font-bold text-slate-800 dark:text-slate-100">
                  {vocab.meaning}
                </p>

                {effectiveIpaAvailable && effectiveIpa ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-black px-2.5 py-1 rounded-lg bg-indigo-100/80 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300">
                      {effectiveIpa}
                    </span>
                    {effectiveSyllables && effectiveSyllables.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-0.5">
                          Âm tiết:
                        </span>
                        {effectiveSyllables.map((syl, idx) => {
                          const isPrimaryStress = idx === effectiveStressIdx;
                          return (
                            <span
                              key={`${syl}-${idx}`}
                              className={cn(
                                "px-2 py-0.5 rounded-md text-xs font-mono border",
                                isPrimaryStress
                                  ? "bg-indigo-600 text-white border-indigo-600 font-black"
                                  : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              )}
                              title={
                                isPrimaryStress ? "Trọng âm chính" : undefined
                              }
                            >
                              {syl}
                              {isPrimaryStress ? " (trọng âm)" : ""}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5 inline-block">
                    Chưa có phiên âm IPA đáng tin cậy cho từ này — bạn vẫn có thể nghe mẫu và luyện phát âm.
                  </p>
                )}
              </div>

              {isSupportedEnglish && (
                <button
                  type="button"
                  onClick={handlePlayReferenceAudio}
                  disabled={isLoadingRefAudio}
                  className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm font-bold shadow-sm transition-colors"
                >
                  {isLoadingRefAudio ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Volume2 size={16} />
                  )}
                  Nghe mẫu ({accent === "en-US" ? "US" : "UK"})
                </button>
              )}
            </div>

            {effectiveContext && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 italic border-l-2 border-indigo-400 pl-3 leading-relaxed">
                {effectiveContext}
              </p>
            )}

            {isSupportedEnglish && refAudioSourceNote && (
              <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                {refAudioSourceNote}
              </p>
            )}
          </div>

          {/* UNSUPPORTED / UNKNOWN LANGUAGE NOTICE */}
          {!isLoadingMeta && !isSupportedEnglish && (
            <div className="p-4 sm:p-5 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 space-y-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                  Chưa hỗ trợ
                </span>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Ngôn ngữ từ vựng:{" "}
                  {metadata?.language || vocab.language || "Chưa xác định"}
                </span>
              </div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Hiện tại hệ thống chỉ hỗ trợ đánh giá phát âm tiếng Anh.
              </p>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                {languageSupportMessage ||
                  "Ngôn ngữ này hiện chưa được hỗ trợ đánh giá phát âm."}
              </p>
            </div>
          )}

          {/* LOADING METADATA STATE */}
          {isLoadingMeta && (
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] flex items-center gap-2.5 text-sm font-semibold text-slate-500 dark:text-slate-400">
              <Loader2 size={16} className="animate-spin text-indigo-500" />
              <span>Đang kiểm tra ngôn ngữ từ vựng và dịch vụ đánh giá...</span>
            </div>
          )}

          {/* UNCONFIGURED HONESTY BANNER */}
          {!isLoadingMeta && isSupportedEnglish && metadata && !isConfigured && (
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 space-y-1.5">
              <div className="flex items-center gap-2 font-black text-sm">
                <AlertTriangle size={17} className="shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Chưa cấu hình dịch vụ đánh giá phát âm</span>
              </div>
              <p className="text-xs sm:text-sm leading-relaxed text-amber-800/90 dark:text-amber-300/90">
                Máy chủ chưa kết nối dịch vụ đánh giá phát âm tiếng Anh nên chưa thể chấm điểm từng âm vị. Bạn vẫn có thể nghe phát âm mẫu và tự ghi âm — phát lại để đối chiếu giọng đọc của mình.
              </p>
            </div>
          )}

          {/* RECORDING CONTROLS & PLAYBACK (English only) */}
          {!isLoadingMeta && isSupportedEnglish && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Ghi âm giọng đọc của bạn
              </h3>
              <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                {uiState === "recording" ? (
                  <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                    Đang ghi âm: {(elapsedMs / 1000).toFixed(1)}s /{" "}
                    {Math.min(8, maxDurationSec)}.0s
                  </span>
                ) : uiState === "requesting_permission" ? (
                  "Đang xin quyền truy cập micro..."
                ) : uiState === "recorded" && recording ? (
                  `Đã ghi ${(recording.durationMs / 1000).toFixed(1)}s (WAV 16kHz)`
                ) : uiState === "submitting" ? (
                  "Đang phân tích phát âm..."
                ) : (
                  "Nhấn Bắt đầu ghi âm khi bạn sẵn sàng"
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {uiState === "recording" ? (
                <>
                  <button
                    type="button"
                    onClick={handleStopRecording}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-sm transition-colors"
                  >
                    <Square size={15} fill="currentColor" /> Dừng ghi âm
                  </button>
                  <button
                    type="button"
                    onClick={handleCancelRecording}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-bold transition-colors"
                  >
                    <MicOff size={15} /> Hủy
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  disabled={
                    uiState === "requesting_permission" ||
                    uiState === "submitting" ||
                    Boolean(metaError)
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-bold shadow-sm transition-colors"
                >
                  {uiState === "requesting_permission" ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Mic size={16} />
                  )}
                  {recording ? "Thu lại" : "Bắt đầu ghi âm"}
                </button>
              )}

              {recording && uiState !== "recording" && (
                <button
                  type="button"
                  onClick={handleSubmitAssessment}
                  disabled={
                    uiState === "submitting" ||
                    isLoadingMeta ||
                    Boolean(metaError) ||
                    !isConfigured
                  }
                  title={
                    !isConfigured
                      ? "Chưa cấu hình dịch vụ đánh giá phát âm"
                      : "Gửi bản ghi để AI chấm phát âm"
                  }
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold shadow-sm transition-colors"
                >
                  {uiState === "submitting" ? (
                    <>
                      <Loader2 size={16} className="animate-spin" /> Đang chấm điểm...
                    </>
                  ) : (
                    <>
                      <Play size={15} /> Chấm phát âm AI
                    </>
                  )}
                </button>
              )}
            </div>

            {recording && uiState !== "recording" && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5">
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  Nghe lại bản ghi của bạn:
                </p>
                <audio
                  controls
                  src={recording.objectUrl}
                  className="w-full h-10"
                  preload="metadata"
                />
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs sm:text-sm font-medium flex items-start gap-2"
              >
                <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>
          )}

          {/* ASSESSMENT RESULT */}
          {assessment && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-4">
              {assessment.assessmentStatus === "unsupported_language" ||
              assessment.assessmentStatus === "unknown_language" ? (
                <div className="p-3.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 space-y-1.5">
                  <p className="font-black text-sm">Chưa hỗ trợ</p>
                  <p className="text-xs sm:text-sm font-semibold">
                    Hiện tại hệ thống chỉ hỗ trợ đánh giá phát âm tiếng Anh.
                  </p>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                    {assessment.feedback.summary}
                  </p>
                </div>
              ) : assessment.assessmentStatus === "unconfigured" ? (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-sm space-y-1">
                  <p className="font-black">{assessment.feedback.headline}</p>
                  <p className="text-xs sm:text-sm">
                    {assessment.feedback.summary}
                  </p>
                </div>
              ) : assessment.assessmentStatus !== "assessed" ||
                assessment.overallScore === null ? (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-2">
                  <p className="font-black text-sm">
                    {assessment.feedback.headline}
                  </p>
                  <p className="text-xs sm:text-sm">
                    {assessment.feedback.summary}
                  </p>
                  {assessment.feedback.nextAttemptTips.length > 0 && (
                    <ul className="list-disc pl-5 text-xs space-y-1">
                      {assessment.feedback.nextAttemptTips.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <>
                  {/* SCORE SUMMARY */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-3.5">
                      <div
                        className={cn(
                          "w-16 h-16 rounded-2xl border-2 flex flex-col items-center justify-center shrink-0",
                          getScoreColorClasses(assessment.overallScore)
                        )}
                      >
                        <span className="text-2xl font-black leading-none">
                          {assessment.overallScore}
                        </span>
                        <span className="text-[10px] font-bold opacity-80">
                          /100
                        </span>
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-black text-slate-900 dark:text-white">
                            {assessment.feedback.headline}
                          </h3>
                          {assessment.scoreBand && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black border",
                                getScoreColorClasses(assessment.overallScore)
                              )}
                            >
                              <Award size={12} />
                              {assessment.scoreBand.label}
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
                          {assessment.feedback.summary}
                        </p>
                        {assessment.recognizedText && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Hệ thống nhận diện:{" "}
                            <strong className="text-slate-700 dark:text-slate-200">
                              {assessment.recognizedText}
                            </strong>
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleStartRecording}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-black transition-colors"
                    >
                      <RefreshCw size={14} /> Thử lại
                    </button>
                  </div>

                  {/* SUPPORTED METRICS (omit Fluency/Prosody when null for single words) */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {typeof assessment.accuracyScore === "number" && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block">
                          Độ chính xác âm
                        </span>
                        <span className="text-lg font-black text-slate-900 dark:text-white">
                          {assessment.accuracyScore}/100
                        </span>
                      </div>
                    )}
                    {typeof assessment.completenessScore === "number" && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block">
                          Độ đầy đủ từ
                        </span>
                        <span className="text-lg font-black text-slate-900 dark:text-white">
                          {assessment.completenessScore}/100
                        </span>
                      </div>
                    )}
                    {!assessment.isSingleWord &&
                      typeof assessment.fluencyScore === "number" && (
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase block">
                            Độ trôi chảy
                          </span>
                          <span className="text-lg font-black text-slate-900 dark:text-white">
                            {assessment.fluencyScore}/100
                          </span>
                        </div>
                      )}
                  </div>

                  {/* PHONEME SEQUENCE (color + icon + text labels) */}
                  {assessment.phonemeResults.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Chi tiết từng âm vị (Phonemes)
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {assessment.phonemeResults.map((p, idx) => {
                          const meta = getPhonemeBadgeMeta(p);
                          const StatusIcon = meta.icon;
                          return (
                            <div
                              key={`${p.symbol}-${idx}`}
                              className={cn(
                                "px-2.5 py-1.5 rounded-xl border flex items-center gap-1.5 text-xs",
                                meta.classes
                              )}
                            >
                              <StatusIcon size={14} aria-hidden="true" />
                              <span className="font-mono font-black text-sm">
                                /{p.symbol}/
                              </span>
                              {typeof p.accuracyScore === "number" && (
                                <span className="font-bold opacity-85">
                                  {p.accuracyScore}%
                                </span>
                              )}
                              <span className="text-[10px] font-bold uppercase tracking-wide">
                                • {meta.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* PROVIDER SYLLABLE ASSESSMENT (if returned) */}
                  {assessment.syllableResults &&
                    assessment.syllableResults.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Đánh giá theo âm tiết
                        </h4>
                        <div className="flex flex-wrap gap-2">
                          {assessment.syllableResults.map((s, idx) => (
                            <span
                              key={`${s.syllable}-${idx}`}
                              className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                            >
                              <span className="font-mono">
                                {s.grapheme || s.syllable}
                              </span>
                              {typeof s.accuracyScore === "number" && (
                                <span className="ml-1.5 font-black text-indigo-600 dark:text-indigo-400">
                                  {s.accuracyScore}%
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* VIETNAMESE COACHING FEEDBACK */}
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
                    {assessment.feedback.syllableNote && (
                      <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
                        • {assessment.feedback.syllableNote}
                      </p>
                    )}
                    {assessment.feedback.stressNote && (
                      <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300">
                        • {assessment.feedback.stressNote}
                      </p>
                    )}
                    {assessment.feedback.phonemeTips.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                          Gợi ý chỉnh phát âm:
                        </p>
                        <ul className="space-y-1 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                          {assessment.feedback.phonemeTips.map((tip, idx) => (
                            <li key={`${tip.symbol}-${idx}`}>
                              <span
                                className={cn(
                                  "inline-block font-bold mr-1.5",
                                  tip.status === "error"
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-amber-600 dark:text-amber-400"
                                )}
                              >
                                [{tip.status === "error" ? "Cần chỉnh" : "Chưa rõ"}]
                              </span>
                              {tip.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {assessment.feedback.nextAttemptTips.length > 0 && (
                      <div className="space-y-1 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                        <p className="text-xs font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                          Bước cải thiện tiếp theo:
                        </p>
                        <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-700 dark:text-slate-300 space-y-0.5">
                          {assessment.feedback.nextAttemptTips.map((t, idx) => (
                            <li key={idx}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TEMPORARY SESSION ATTEMPT HISTORY */}
          {attemptHistory.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <History size={14} className="text-indigo-500" />
                  Lịch sử tạm thời trong phiên hiện tại
                </h4>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  (Chỉ lưu tạm khi mở từ vựng, chưa lưu CSDL)
                </span>
              </div>

              {attemptComparison && (
                <div className="text-xs sm:text-sm font-semibold px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
                  <p>
                    So với lần trước ({attemptComparison.previousScore} →{" "}
                    {attemptComparison.latestScore}):{" "}
                    {attemptComparison.delta > 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400 font-black">
                        Cải thiện +{attemptComparison.delta} điểm
                      </span>
                    ) : attemptComparison.delta === 0 ? (
                      <span className="text-slate-600 dark:text-slate-300 font-bold">
                        Giữ nguyên điểm số
                      </span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400 font-bold">
                        Giảm {Math.abs(attemptComparison.delta)} điểm — thử đọc chậm lại một nhịp
                      </span>
                    )}
                  </p>
                  {attemptComparison.recurringWeak.length > 0 && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Âm lặp lại lỗi nhiều lần:{" "}
                      <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                        {attemptComparison.recurringWeak
                          .map((s) => `/${s}/`)
                          .join(", ")}
                      </span>
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                {attemptHistory.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-400">
                        #{attemptHistory.length - idx}
                      </span>
                      <span className="font-semibold text-slate-600 dark:text-slate-300">
                        {item.attemptedAt}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                        {item.accent}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900 dark:text-white">
                        {item.overallScore}/100
                      </span>
                      <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">
                        {item.bandLabel}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modalContent, document.body);
}
