"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeft, CheckCircle2, Dumbbell, Loader2, RotateCcw, Send, Target, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { createPracticeAction, submitPracticeAction } from "@/actions/adaptive/insights";
import type { PracticeResult } from "@/services/adaptive/practice.service";
import { formatScore, StatusBadge } from "./mastery-status";
import { card, DeltaText, ErrorBox, Spinner, useLoader } from "./ui-kit";
import "@/app/(main)/dashboard/lucian-dashboard.css";

const METEORS = [
  { top: "8%", left: "24%", len: "145px", dur: "4.8s", del: "0.2s" },
  { top: "22%", left: "66%", len: "175px", dur: "5.5s", del: "1.4s" },
  { top: "45%", left: "44%", len: "155px", dur: "5.1s", del: "0.8s" },
  { top: "68%", left: "80%", len: "135px", dur: "4.6s", del: "2.3s" },
];

const LETTERS = ["A", "B", "C", "D", "E", "F"];
const SIZE = 10;
const FRIENDLY_CODES = new Set(["NO_TOPICS", "NO_QUESTIONS"]);

function ResultView({ result, onAgain }: { result: PracticeResult; onAgain: () => void }) {
  return (
    <div className="space-y-6">
      <div className={cn(card, "p-6 text-center")}>
        <div className="text-sm font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">Kết quả</div>
        <div className="mt-2 text-5xl font-black tabular-nums text-slate-900 dark:text-white">
          {result.correctCount}/{result.totalQuestions}
        </div>
        <div className="mt-1 text-sm text-slate-500 dark:text-slate-400">Đúng {formatScore(result.scorePercent)}% số câu</div>
        {result.alreadySubmitted && <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Bài này đã được nộp trước đó. Đây là kết quả đã lưu.</p>}
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={onAgain} className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700">
            <RotateCcw className="h-4 w-4" aria-hidden /> Luyện tiếp
          </button>
          <Link href="/insights" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-5 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <Target className="h-4 w-4" aria-hidden /> Về trang phân tích
          </Link>
        </div>
      </div>

      {result.changes.length > 0 && (
        <div className={cn(card, "p-6")}>
          <h2 className="mb-3 text-lg font-black text-slate-900 dark:text-white">Mức thành thạo thay đổi</h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {result.changes.map((c) => (
              <li key={c.topicId} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-slate-900 dark:text-white">{c.name}</span>
                  <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    {formatScore(c.scoreBefore)} → {formatScore(c.scoreAfter)} · {c.correct}/{c.answered} câu đúng
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <DeltaText delta={c.scoreAfter - c.scoreBefore} />
                  <StatusBadge status={c.statusAfter} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="space-y-3">
        {result.results.map((r, i) => (
          <div key={r.questionId} className={cn(card, "p-5")}>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>Câu {i + 1}</span>
              {r.topicName && <span className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-800">{r.topicName}</span>}
              <span className={cn("inline-flex items-center gap-1", r.isCorrect ? "text-[#006c10] dark:text-[#53c556]" : "text-[#b42324] dark:text-[#f87171]")}>
                {r.isCorrect ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <XCircle className="h-4 w-4" aria-hidden />}
                {r.isCorrect ? "Đúng" : r.selectedIndex === null ? "Chưa trả lời" : "Sai"}
              </span>
            </div>
            <p className="font-semibold text-slate-900 dark:text-white">{r.questionText}</p>
            <ul className="mt-3 space-y-2">
              {r.options.map((opt, idx) => {
                const isAnswer = idx === r.correctIndex;
                const isChosen = idx === r.selectedIndex;
                return (
                  <li
                    key={idx}
                    className={cn(
                      "flex items-start gap-2 rounded-xl border px-3 py-2 text-sm",
                      isAnswer
                        ? "border-[#0aac23] bg-[#0aac23]/10 text-slate-900 dark:text-white"
                        : isChosen
                          ? "border-[#dc3c3d] bg-[#dc3c3d]/10 text-slate-900 dark:text-white"
                          : "border-slate-200 text-slate-600 dark:border-slate-800 dark:text-slate-300"
                    )}
                  >
                    <span className="font-bold">{LETTERS[idx]}.</span>
                    <span className="flex-1">{opt}</span>
                    {isAnswer && <span className="shrink-0 text-xs font-bold text-[#006c10] dark:text-[#53c556]">Đáp án đúng</span>}
                    {isChosen && !isAnswer && <span className="shrink-0 text-xs font-bold text-[#b42324] dark:text-[#f87171]">Bạn chọn</span>}
                  </li>
                );
              })}
            </ul>
            {r.explanation && (
              <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                <span className="font-bold">Giải thích: </span>
                {r.explanation}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PracticeView({ topicIds }: { topicIds: number[] }) {
  const { status: sessionStatus } = useSession();
  const [round, setRound] = useState(0);
  const [answers, setAnswers] = useState<{ token: string; picked: Record<number, number> }>({ token: "", picked: {} });
  const [submit, setSubmit] = useState<{ token: string; state: "submitting" } | { token: string; state: "error"; message: string } | { token: string; state: "done"; result: PracticeResult } | null>(null);
  const loader = useLoader(sessionStatus === "authenticated" ? `practice-${topicIds.join(",")}-${round}` : null, () =>
    createPracticeAction({ topicIds, size: SIZE })
  );

  const value = loader.value;
  const set = value?.status === "ready" ? value.data : null;
  const token = set?.practiceToken ?? "";
  const picked = answers.token === token ? answers.picked : {};
  const current = submit && submit.token === token ? submit : null;
  const answeredCount = set ? set.questions.filter((q) => picked[q.questionId] !== undefined).length : 0;

  const choose = (questionId: number, index: number) => {
    if (current?.state === "submitting" || current?.state === "done") return;
    setAnswers({ token, picked: { ...picked, [questionId]: index } });
  };

  const onSubmit = async () => {
    if (!set) return;
    if (answeredCount < set.questions.length && !window.confirm(`Bạn mới trả lời ${answeredCount}/${set.questions.length} câu. Vẫn nộp bài?`)) return;
    setSubmit({ token, state: "submitting" });
    try {
      const res = await submitPracticeAction(
        token,
        set.questions.map((q) => ({ questionId: q.questionId, selectedIndex: picked[q.questionId] ?? null }))
      );
      setSubmit(res.success ? { token, state: "done", result: res.data } : { token, state: "error", message: res.error.message });
      if (res.success) window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setSubmit({ token, state: "error", message: "Không nộp được bài. Vui lòng thử lại." });
    }
  };

  const again = () => {
    setSubmit(null);
    setRound((r) => r + 1);
  };

  if (sessionStatus === "unauthenticated") {
    return (
      <div className="p-8 text-center text-slate-600 dark:text-slate-300">
        Vui lòng <Link href="/login" className="font-bold text-blue-600 underline dark:text-blue-400">đăng nhập</Link> để luyện tập.
      </div>
    );
  }

  return (
    <div className="ux dash-bg-gradient relative min-h-screen w-full overflow-x-hidden">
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

      <div className="relative z-10 w-full px-4 sm:px-6 pb-24 md:pb-8 pt-5 space-y-5">
        <div className="dash-hero-card rounded-2xl ux-reveal p-5 sm:p-6" style={{ "--stagger": "0ms" } as React.CSSProperties}>
          <Link href="/insights" className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400">
            <ArrowLeft size={16} /> Phân tích học tập
          </Link>
          <h1 className="flex items-center gap-3 text-2xl font-black uppercase tracking-wider text-slate-900 dark:text-white md:text-3xl">
            <Dumbbell className="text-blue-600 dark:text-blue-400" size={30} aria-hidden /> Luyện điểm yếu
          </h1>
          {set && (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                {set.topics.map((t) => (
                  <span key={t.topicId} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                    {t.name}
                  </span>
                ))}
              </div>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                {set.questions.length} câu: {set.composition.fresh} câu mới, {set.composition.previouslyWrong} câu bạn từng làm sai
                {set.composition.review > 0 ? `, ${set.composition.review} câu ôn lại` : ""}. Không tính EXP, chỉ cập nhật mức thành thạo.
              </p>
            </>
          )}
        </div>

        {loader.loading && (
          <div className={card}>
            <Spinner />
          </div>
        )}
        {value?.status === "error" && (
          <div className={cn(card, "p-6")}>
            <ErrorBox message={value.message} onRetry={loader.retry} />
            {FRIENDLY_CODES.has(value.code) && (
              <div className="text-center">
                <Link href="/quizzes" className="text-sm font-bold text-blue-700 underline dark:text-blue-400">Đi làm quiz video</Link>
              </div>
            )}
          </div>
        )}

        {set && current?.state === "done" && <ResultView result={current.result} onAgain={again} />}

        {set && current?.state !== "done" && (
          <>
            <ol className="space-y-3">
              {set.questions.map((q, i) => (
                <li key={q.questionId} className={cn(card, "p-5")}>
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                    <span>Câu {i + 1}/{set.questions.length}</span>
                    {q.topicName && <span className="rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-800">{q.topicName}</span>}
                  </div>
                  <p id={`q-${q.questionId}`} className="font-semibold text-slate-900 dark:text-white">{q.questionText}</p>
                  <div role="radiogroup" aria-labelledby={`q-${q.questionId}`} className="mt-3 grid gap-2">
                    {q.options.map((opt, idx) => {
                      const selected = picked[q.questionId] === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={current?.state === "submitting"}
                          onClick={() => choose(q.questionId, idx)}
                          className={cn(
                            "flex items-start gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors",
                            selected
                              ? "border-blue-500 bg-blue-50 font-semibold text-slate-900 dark:bg-blue-500/10 dark:text-white"
                              : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800/60"
                          )}
                        >
                          <span className="font-bold">{LETTERS[idx]}.</span>
                          <span className="flex-1">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ol>

            <div className="sticky bottom-20 z-10 md:bottom-4">
              <div className={cn(card, "flex items-center justify-between gap-3 p-4")}>
                <span className="text-sm font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                  Đã trả lời {answeredCount}/{set.questions.length}
                </span>
                {current?.state === "error" && <span className="flex-1 text-right text-sm text-[#b42324] dark:text-[#f87171]">{current.message}</span>}
                <button
                  type="button"
                  onClick={onSubmit}
                  disabled={current?.state === "submitting" || answeredCount === 0}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {current?.state === "submitting" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
                  Nộp bài
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
