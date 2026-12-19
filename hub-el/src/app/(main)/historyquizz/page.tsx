"use client";

import React, { useState, useEffect } from "react";
import { ArrowLeft, Loader2, CheckCircle, XCircle, RotateCcw, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { recordReviewQuizLearningAction } from "@/actions/adaptive/insights";
import "../dashboard/lucian-dashboard.css";

const METEORS = [
  { top: "8%", left: "24%", len: "145px", dur: "4.8s", del: "0.2s" },
  { top: "22%", left: "66%", len: "175px", dur: "5.5s", del: "1.4s" },
  { top: "45%", left: "44%", len: "155px", dur: "5.1s", del: "0.8s" },
  { top: "68%", left: "80%", len: "135px", dur: "4.6s", del: "2.3s" },
];

const OPTION_LETTERS = ["A", "B", "C", "D"] as const;

function getOptionText(q: any, opt: (typeof OPTION_LETTERS)[number]): string {
  const idx = OPTION_LETTERS.indexOf(opt);
  return String(q[`option${opt}`] || q.options?.[idx] || "").trim();
}

function getCorrectLetter(q: any): string {
  const raw = String(q.correctAnswer || "").trim();
  if ((OPTION_LETTERS as readonly string[]).includes(raw.toUpperCase())) {
    return raw.toUpperCase();
  }
  for (const opt of OPTION_LETTERS) {
    if (getOptionText(q, opt) === raw) return opt;
  }
  return "A";
}

export default function HistoryQuizzRoomPage() {
  const router = useRouter();
  const { data: session } = useSession();

  const [video, setVideo] = useState<any>(null);
  const [quizzes, setQuizzes] = useState<any[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncedAdaptive, setSyncedAdaptive] = useState(false);

  useEffect(() => {
    const savedState = sessionStorage.getItem("routeState");
    if (savedState) {
      try {
        const parsed = JSON.parse(savedState);
        if (parsed.isReviewMode && parsed.pastQuizData) {
          setVideo(parsed.video);

          let pastQs = parsed.pastQuizData;
          if (typeof pastQs === "string") pastQs = JSON.parse(pastQs);
          if (typeof pastQs === "string") pastQs = JSON.parse(pastQs);

          if (!Array.isArray(pastQs) && pastQs.questions) {
            pastQs = pastQs.questions;
          }

          setQuizzes(pastQs || []);
        } else {
          router.push("/quizzes");
        }
      } catch (e) {
        console.error("Lỗi đọc dữ liệu ôn tập:", e);
        router.push("/quizzes");
      }
    } else {
      router.push("/quizzes");
    }
  }, [router]);

  const handleSubmitQuiz = async () => {
    if (!session?.user?.id) return alert("Vui lòng đăng nhập!");
    if (submitting) return;
    setSubmitting(true);
    setHasSubmitted(true);

    // Đánh giá lại kết quả vào hệ thống Adaptive Learning
    const youtubeVideoId = String(video?.videoId || video?.youtubeUrl || "").trim();
    if (youtubeVideoId && quizzes.length > 0) {
      try {
        const formattedQuestions = quizzes.map((q: any, idx: number) => ({
          id: `rev-${idx + 1}`,
          questionText: String(q.questionText || q.question || "").trim(),
          optionA: getOptionText(q, "A"),
          optionB: getOptionText(q, "B"),
          optionC: getOptionText(q, "C"),
          optionD: getOptionText(q, "D"),
          correctAnswer: getCorrectLetter(q),
          explanation: q.explanation ? String(q.explanation) : undefined,
        }));

        const verifiedAnswers = quizzes
          .map((q: any, idx: number) => {
            const selected = userAnswers[idx];
            if (!selected) return null;
            const correct = getCorrectLetter(q);
            return {
              questionId: `rev-${idx + 1}`,
              selectedOption: selected,
              isCorrect: selected === correct,
            };
          })
          .filter((x): x is NonNullable<typeof x> => x !== null);

        if (verifiedAnswers.length > 0) {
          const res = await recordReviewQuizLearningAction({
            youtubeVideoId,
            questions: formattedQuestions,
            verifiedAnswers,
          });
          if (res.success && res.data.recorded > 0) {
            setSyncedAdaptive(true);
          }
        }
      } catch (err) {
        console.warn("Không thể đồng bộ kết quả ôn tập sang Adaptive Learning:", err);
      }
    }
    setSubmitting(false);
  };

  const handleRetryAgain = () => {
    setUserAnswers({});
    setHasSubmitted(false);
    setSyncedAdaptive(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!video) {
    return (
      <div className="ux dash-bg-gradient relative min-h-screen w-full flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-[var(--ux-accent)]" />
      </div>
    );
  }

  const correctCount = quizzes.reduce((acc, q, idx) => {
    const selected = userAnswers[idx];
    if (!selected) return acc;
    return acc + (selected === getCorrectLetter(q) ? 1 : 0);
  }, 0);
  const scorePercent = quizzes.length > 0 ? Math.round((correctCount / quizzes.length) * 100) : 0;

  return (
    <div className="ux dash-bg-gradient relative min-h-screen w-full overflow-x-hidden">
      {/* Hiệu ứng sao băng đồng bộ toàn hệ thống */}
      <div className="dash-meteors" aria-hidden="true">
        {METEORS.map((m, idx) => (
          <span
            key={idx}
            className="dash-meteor"
            style={
              {
                "--my": m.top,
                "--mx": m.left,
                "--mlen": m.len,
                "--mdur": m.dur,
                "--mdel": m.del,
              } as React.CSSProperties
            }
          />
        ))}
      </div>

      <div className="relative z-10 w-full px-4 sm:px-6 pb-28 md:pb-14 pt-5 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 text-sm text-[var(--ux-ink-2)] hover:text-[var(--ux-accent)] font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" /> Trở về Góc luyện tập
          </button>
          <button
            type="button"
            onClick={() => router.push("/insights")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ux-line)] bg-[var(--ux-surface-2)] px-3.5 py-2 text-xs font-semibold text-[var(--ux-ink)] hover:border-[var(--ux-accent)] transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--ux-accent)]" /> Xem Phân tích học tập
          </button>
        </div>

        {/* HERO VIDEO ÔN TẬP */}
        <section
          className="dash-hero-card ux-reveal rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row gap-5 items-center"
          style={{ "--stagger": "0ms" } as React.CSSProperties}
        >
          <div className="w-full lg:w-[360px] aspect-video rounded-xl overflow-hidden bg-black shrink-0 border border-[var(--ux-line)] shadow-md">
            <iframe
              className="w-full h-full"
              src={`https://www.youtube.com/embed/${video.videoId || video.youtubeUrl}?controls=1`}
              allowFullScreen
            />
          </div>
          <div className="w-full space-y-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-[var(--ux-accent-soft)] text-[var(--ux-accent)] rounded-full text-xs font-bold uppercase tracking-wider">
              <RotateCcw className="w-3.5 h-3.5" /> Chế độ ôn tập & cải thiện
            </div>
            <h1
              className="text-xl sm:text-2xl font-bold text-[var(--ux-ink)] leading-snug"
              dangerouslySetInnerHTML={{ __html: video.title || "Bài ôn tập" }}
            />
            <p className="text-sm text-[var(--ux-ink-2)]">
              Làm lại bài kiểm tra này để củng cố kiến thức. Kết quả mới sẽ tự động cập nhật lại mức thành thạo (%) trong trang Phân tích học tập.
            </p>
          </div>
        </section>

        {/* KẾT QUẢ SAU KHI NỘP */}
        {hasSubmitted && (
          <section className="dash-card ux-reveal rounded-2xl p-5 border !border-[var(--ux-accent)]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--ux-accent)]">
                Kết quả làm lại
              </p>
              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-black text-[var(--ux-ink)] tabular-nums">
                  {scorePercent}%
                </span>
                <span className="text-sm text-[var(--ux-ink-2)]">
                  Đúng {correctCount}/{quizzes.length} câu
                </span>
              </div>
              {syncedAdaptive && (
                <p className="text-xs font-semibold text-emerald-500">
                  ✓ Đã đánh giá lại và cập nhật kết quả mới vào Phân tích học tập.
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleRetryAgain}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--ux-line)] bg-[var(--ux-surface-2)] px-4 py-2.5 text-sm font-bold text-[var(--ux-ink)] hover:border-[var(--ux-accent)] transition-colors"
              >
                <RotateCcw className="w-4 h-4" /> Làm lại lần nữa
              </button>
              <button
                type="button"
                onClick={() => router.push("/insights")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--ux-accent)] px-4 py-2.5 text-sm font-bold text-white hover:opacity-90 transition-opacity"
              >
                <Sparkles className="w-4 h-4" /> Xem đánh giá mới
              </button>
            </div>
          </section>
        )}

        {/* DANH SÁCH CÂU HỎI */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-[var(--ux-line)] pb-3">
            <h2 className="text-lg font-bold text-[var(--ux-ink)]">
              Danh sách câu hỏi ({quizzes.length} câu)
            </h2>
            <span className="text-xs font-semibold text-[var(--ux-ink-3)] tabular-nums">
              Đã chọn {Object.keys(userAnswers).length}/{quizzes.length}
            </span>
          </div>

          {quizzes.length === 0 ? (
            <div className="dash-card rounded-2xl p-10 text-center text-sm text-[var(--ux-ink-2)]">
              Đang tải câu hỏi hoặc bài tập này không có dữ liệu...
            </div>
          ) : (
            <div className="space-y-4">
              {quizzes.map((q: any, index: number) => {
                const correctLetter = getCorrectLetter(q);
                const isUserCorrect = userAnswers[index] === correctLetter;

                return (
                  <div
                    key={index}
                    className="dash-card ux-item-reveal p-5 sm:p-6 rounded-2xl transition-all"
                    style={{ "--stagger": `${Math.min(index, 8) * 45}ms` } as React.CSSProperties}
                  >
                    <p className="font-bold text-base sm:text-lg mb-4 text-[var(--ux-ink)] leading-relaxed">
                      <span className="text-[var(--ux-accent)] mr-2">Câu {index + 1}:</span>
                      {q.questionText || q.question}
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                      {OPTION_LETTERS.map((opt) => {
                        const optionText = getOptionText(q, opt);
                        if (!optionText) return null;

                        const isSelected = userAnswers[index] === opt;
                        const isCorrectOpt = correctLetter === opt;

                        let btnStyle =
                          "bg-[var(--ux-surface-2)] border-[var(--ux-line)] hover:border-[var(--ux-accent)]/60 text-[var(--ux-ink)]";

                        if (hasSubmitted) {
                          if (isCorrectOpt) {
                            btnStyle =
                              "bg-emerald-500/10 border-emerald-500 text-emerald-700 dark:text-emerald-300 font-bold";
                          } else if (isSelected && !isCorrectOpt) {
                            btnStyle =
                              "bg-rose-500/10 border-rose-500 text-rose-700 dark:text-rose-300 font-bold";
                          } else {
                            btnStyle =
                              "opacity-50 bg-[var(--ux-surface-2)] border-[var(--ux-line)] text-[var(--ux-ink-3)]";
                          }
                        } else if (isSelected) {
                          btnStyle =
                            "bg-[var(--ux-accent-soft)] border-[var(--ux-accent)] text-[var(--ux-accent)] font-bold";
                        }

                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => !hasSubmitted && setUserAnswers({ ...userAnswers, [index]: opt })}
                            disabled={hasSubmitted}
                            className={`p-3.5 rounded-xl border text-left flex justify-between items-center gap-2 transition-all ${btnStyle}`}
                          >
                            <span className="leading-relaxed">
                              <span className="font-black mr-2 opacity-70">{opt}.</span>
                              {optionText}
                            </span>
                            {hasSubmitted && isCorrectOpt && <CheckCircle className="w-5 h-5 shrink-0" />}
                            {hasSubmitted && isSelected && !isCorrectOpt && <XCircle className="w-5 h-5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>

                    {hasSubmitted && (
                      <div
                        className={`mt-4 p-4 rounded-xl text-sm border ${
                          isUserCorrect
                            ? "bg-emerald-500/10 border-emerald-500/30"
                            : "bg-rose-500/10 border-rose-500/30"
                        }`}
                      >
                        <p
                          className={`font-bold mb-1 flex items-center gap-1.5 ${
                            isUserCorrect
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {isUserCorrect ? (
                            <>
                              <CheckCircle className="w-4 h-4" /> CHÍNH XÁC
                            </>
                          ) : (
                            <>
                              <XCircle className="w-4 h-4" /> CHƯA CHÍNH XÁC
                            </>
                          )}
                        </p>
                        {q.explanation && (
                          <p className="text-[var(--ux-ink-2)] leading-relaxed">
                            <span className="font-semibold">Giải thích:</span> {q.explanation}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!hasSubmitted && quizzes.length > 0 && (
            <div className="pt-4 flex justify-end">
              <button
                type="button"
                onClick={handleSubmitQuiz}
                disabled={Object.keys(userAnswers).length === 0 || submitting}
                className={`w-full sm:w-auto px-8 py-3.5 rounded-xl font-bold text-white shadow-lg transition-all active:scale-95 text-base flex items-center justify-center gap-2 ${
                  Object.keys(userAnswers).length === 0 || submitting
                    ? "bg-slate-400 dark:bg-slate-700 cursor-not-allowed opacity-60"
                    : "bg-[var(--ux-accent)] hover:opacity-90"
                }`}
              >
                {submitting ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                {submitting ? "Đang chấm & đánh giá lại..." : "Nộp bài ôn tập"}
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
