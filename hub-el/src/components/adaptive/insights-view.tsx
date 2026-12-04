"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  ArrowLeft, ArrowDownRight, ArrowUpRight, BrainCircuit, ChevronLeft, ChevronRight,
  History, Loader2, Minus, RefreshCw, Sparkles, Target,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getInsightsOverviewAction,
  getInsightsTopicsAction,
  getTopicHistoryAction,
  type InsightsOverview,
  type InsightsResult,
} from "@/actions/adaptive/insights";
import { MasteryBar, STATUS_META, STATUS_ORDER, StatusBadge, formatDelta, formatScore, type MasteryStatusKey } from "./mastery-status";
import { ProgressChart } from "./progress-chart";

type TopicItem = InsightsOverview["weakest"][number];
type Loaded<T> = { status: "error"; message: string } | { status: "ready"; data: T };

const LOAD_ERROR = "Không tải được dữ liệu phân tích. Vui lòng thử lại.";

function useLoader<T>(key: string | null, load: () => Promise<InsightsResult<T>>, onData?: (data: T) => void) {
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{ key: string; value: Loaded<T> } | null>(null);
  const loadRef = useRef(load);
  const onDataRef = useRef(onData);
  const fullKey = key === null ? null : `${key}#${nonce}`;

  useEffect(() => {
    loadRef.current = load;
    onDataRef.current = onData;
  });

  useEffect(() => {
    if (fullKey === null) return;
    let alive = true;
    loadRef
      .current()
      .then((res) => {
        if (!alive) return;
        if (res.success) {
          setResult({ key: fullKey, value: { status: "ready", data: res.data } });
          onDataRef.current?.(res.data);
        } else {
          setResult({ key: fullKey, value: { status: "error", message: res.error.message } });
        }
      })
      .catch(() => {
        if (alive) setResult({ key: fullKey, value: { status: "error", message: LOAD_ERROR } });
      });
    return () => {
      alive = false;
    };
  }, [fullKey]);

  const value = fullKey !== null && result?.key === fullKey ? result.value : null;
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { value, loading: fullKey !== null && value === null, retry };
}

const PAGE_SIZE = 10;
const SORT_OPTIONS = [
  { value: "recent", label: "Học gần nhất" },
  { value: "score_asc", label: "Điểm thấp → cao" },
  { value: "score_desc", label: "Điểm cao → thấp" },
] as const;

const card = "bg-white dark:bg-[#111827] rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm";

function SectionTitle({ icon: Icon, title, subtitle }: { icon: typeof Target; title: string; subtitle?: string }) {
  return (
    <div className="mb-4">
      <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-white">
        <Icon className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden /> {title}
      </h2>
      {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
    </div>
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
        <RefreshCw className="h-4 w-4" /> Thử lại
      </button>
    </div>
  );
}

function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <Loader2 className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" aria-label="Đang tải" />
    </div>
  );
}

function DeltaText({ delta }: { delta: number }) {
  const rounded = Math.round(delta * 10) / 10;
  const Icon = rounded > 0 ? ArrowUpRight : rounded < 0 ? ArrowDownRight : Minus;
  const tone = rounded > 0 ? "text-[#006c10] dark:text-[#53c556]" : rounded < 0 ? "text-[#b42324] dark:text-[#f87171]" : "text-slate-500";
  return (
    <span className={cn("inline-flex items-center gap-0.5 font-bold tabular-nums", tone)}>
      <Icon className="h-4 w-4" aria-hidden />
      {formatDelta(rounded)}
      <span className="sr-only">{rounded > 0 ? " điểm, tăng" : rounded < 0 ? " điểm, giảm" : " điểm, không đổi"}</span>
    </span>
  );
}

function TopicRow({ topic, selected, onSelect }: { topic: TopicItem; selected: boolean; onSelect: (id: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(topic.topicId)}
      aria-pressed={selected}
      className={cn(
        "w-full text-left rounded-2xl border p-3 transition-colors",
        selected
          ? "border-blue-300 bg-blue-50/60 dark:border-blue-500/40 dark:bg-blue-500/10"
          : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-bold text-slate-900 dark:text-white">{topic.name}</div>
          {topic.category && <div className="truncate text-xs text-slate-500 dark:text-slate-400">{topic.category}</div>}
        </div>
        <div className="shrink-0 text-right">
          <div className="text-lg font-black tabular-nums text-slate-900 dark:text-white">{formatScore(topic.masteryScore)}</div>
        </div>
      </div>
      <MasteryBar score={topic.masteryScore} status={topic.status} className="mt-2" />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <StatusBadge status={topic.status} />
        <span>
          Đúng {topic.correctCount}/{topic.attemptsCount} câu ({formatScore(topic.correctRate)}%)
        </span>
      </div>
    </button>
  );
}

function EmptyState() {
  return (
    <div className={cn(card, "flex flex-col items-center gap-4 p-10 text-center")}>
      <div className="rounded-full bg-blue-50 dark:bg-blue-500/10 p-4">
        <Sparkles className="h-8 w-8 text-blue-600 dark:text-blue-400" aria-hidden />
      </div>
      <h2 className="text-xl font-black text-slate-900 dark:text-white">Chưa có dữ liệu phân tích</h2>
      <p className="max-w-md text-sm text-slate-500 dark:text-slate-400">
        Hãy xem video và làm vài bài quiz. Hệ thống sẽ tự nhận biết chủ đề bạn đã nắm vững và chủ đề cần cải thiện.
      </p>
      <Link href="/quizzes" className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700">
        <Target className="h-4 w-4" /> Bắt đầu luyện tập
      </Link>
    </div>
  );
}

export function InsightsView() {
  const router = useRouter();
  const { status: sessionStatus } = useSession();
  const [selectedTopicId, setSelectedTopicId] = useState<number | null>(null);
  const [filterStatus, setFilterStatus] = useState<MasteryStatusKey | null>(null);
  const [sort, setSort] = useState<(typeof SORT_OPTIONS)[number]["value"]>("recent");
  const [page, setPage] = useState(1);
  const authed = sessionStatus === "authenticated";

  const overviewLoader = useLoader(authed ? "overview" : null, getInsightsOverviewAction, (d) => {
    const first = d.weakest[0] ?? d.strongest[0] ?? null;
    setSelectedTopicId((prev) => prev ?? first?.topicId ?? d.lastSession?.changes[0]?.topicId ?? null);
  });
  const topicsLoader = useLoader(
    authed ? `${filterStatus ?? "all"}|${sort}|${page}` : null,
    () => getInsightsTopicsAction({ status: filterStatus, sort, page, limit: PAGE_SIZE }),
    (d) => {
      if (d.items.length > 0) setSelectedTopicId((prev) => prev ?? d.items[0].topicId);
    }
  );
  const historyLoader = useLoader(authed && selectedTopicId !== null ? `topic-${selectedTopicId}` : null, () =>
    getTopicHistoryAction(selectedTopicId as number)
  );
  const overview = overviewLoader.value;
  const topics = topicsLoader.value;
  const history = historyLoader.value;

  const selectTopic = useCallback((id: number) => {
    setSelectedTopicId(id);
    document.getElementById("insights-progress")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const data = overview?.status === "ready" ? overview.data : null;
  const tiles = useMemo(
    () =>
      data
        ? [
            { label: "Chủ đề đã học", value: String(data.totals.topics) },
            { label: "Câu đã trả lời", value: String(data.totals.attempts) },
            { label: "Tỉ lệ đúng", value: `${formatScore(data.totals.correctRate)}%` },
            { label: "Thành thạo trung bình", value: formatScore(data.totals.averageMastery) },
          ]
        : [],
    [data]
  );

  if (sessionStatus === "unauthenticated") {
    return (
      <div className="p-8 text-center text-slate-600 dark:text-slate-300">
        Vui lòng <Link href="/login" className="font-bold text-blue-600 dark:text-blue-400 underline">đăng nhập</Link> để xem phân tích học tập.
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-64px)] bg-slate-50 dark:bg-[#050810] p-4 pb-24 md:p-6 lg:p-8">
      <div className="mx-auto w-full max-w-7xl space-y-6">
        <div className={cn(card, "relative overflow-hidden p-6 lg:p-8")}>
          <div className="pointer-events-none absolute right-0 top-0 h-64 w-64 rounded-full bg-blue-500/10 blur-[80px]" />
          <button type="button" onClick={() => router.back()} className="mb-4 flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400">
            <ArrowLeft size={16} /> Quay lại
          </button>
          <h1 className="flex items-center gap-3 text-3xl font-black uppercase tracking-wider text-slate-900 dark:text-white md:text-4xl">
            <BrainCircuit className="text-blue-600 dark:text-blue-400" size={36} aria-hidden /> Phân tích học tập
          </h1>
          <p className="mt-2 text-sm font-medium text-slate-500 dark:text-slate-400 md:text-base">
            Theo dõi mức độ thành thạo từng chủ đề kiến thức, dựa trên kết quả các bài quiz bạn đã làm.
          </p>
          {data && data.totals.topics > 0 && (
            <dl className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {tiles.map((t) => (
                <div key={t.label} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700/50 dark:bg-black/30">
                  <dt className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">{t.label}</dt>
                  <dd className="mt-1 text-2xl font-black tabular-nums text-slate-900 dark:text-white">{t.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {overview?.status === "error" && (
          <div className={card}>
            <ErrorBox message={overview.message} onRetry={overviewLoader.retry} />
          </div>
        )}
        {(overviewLoader.loading || sessionStatus === "loading") && (
          <div className={card}>
            <Spinner />
          </div>
        )}

        {data && data.totals.topics === 0 && <EmptyState />}

        {data && data.totals.topics > 0 && (
          <>
            <section aria-label="Số chủ đề theo trạng thái" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {STATUS_ORDER.map((key) => {
                const meta = STATUS_META[key];
                const Icon = meta.icon;
                const active = filterStatus === key;
                return (
                  <button
                    key={key}
                    type="button"
                    title={meta.hint}
                    aria-pressed={active}
                    onClick={() => {
                      setFilterStatus(active ? null : key);
                      setPage(1);
                      document.getElementById("insights-all-topics")?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    className={cn(card, "flex items-center gap-3 p-4 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60", active && "ring-2 ring-blue-500")}
                  >
                    <span className="rounded-2xl p-2.5" style={{ backgroundColor: `${meta.color}1f` }}>
                      <Icon className="h-6 w-6" style={{ color: meta.color }} aria-hidden />
                    </span>
                    <span>
                      <span className="block text-2xl font-black tabular-nums text-slate-900 dark:text-white">{data.statusCounts[key] ?? 0}</span>
                      <span className="block text-xs font-bold text-slate-500 dark:text-slate-400">{meta.label}</span>
                    </span>
                  </button>
                );
              })}
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className={cn(card, "p-6")}>
                <SectionTitle icon={Target} title="Cần cải thiện" subtitle="Các chủ đề điểm thấp nhất. Bấm vào để xem tiến bộ." />
                {data.weakest.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có chủ đề nào cần cải thiện. Tiếp tục phát huy!</p>
                ) : (
                  <div className="space-y-2">
                    {data.weakest.map((t) => (
                      <TopicRow key={t.topicId} topic={t} selected={t.topicId === selectedTopicId} onSelect={selectTopic} />
                    ))}
                  </div>
                )}
              </section>
              <section className={cn(card, "p-6")}>
                <SectionTitle icon={Sparkles} title="Điểm mạnh" subtitle="Các chủ đề bạn đang làm tốt nhất." />
                {data.strongest.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có chủ đề nào đạt mức Đang học hoặc Nắm vững.</p>
                ) : (
                  <div className="space-y-2">
                    {data.strongest.map((t) => (
                      <TopicRow key={t.topicId} topic={t} selected={t.topicId === selectedTopicId} onSelect={selectTopic} />
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="grid gap-6 lg:grid-cols-5">
              <section className={cn(card, "p-6 lg:col-span-2")}>
                <SectionTitle icon={History} title="Sau lần học gần nhất" subtitle={data.lastSession ? new Date(data.lastSession.at).toLocaleString("vi-VN") : undefined} />
                {!data.lastSession || data.lastSession.changes.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Chưa có lần học nào.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.lastSession.changes.map((c) => (
                      <li key={c.topicId}>
                        <button type="button" onClick={() => selectTopic(c.topicId)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:opacity-80">
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-slate-900 dark:text-white">{c.name}</span>
                            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              {formatScore(c.scoreBefore)} → {formatScore(c.scoreAfter)}
                            </span>
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-1">
                            <DeltaText delta={c.delta} />
                            <StatusBadge status={c.status} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section id="insights-progress" className={cn(card, "scroll-mt-4 p-6 lg:col-span-3")}>
                <SectionTitle
                  icon={BrainCircuit}
                  title={history?.status === "ready" ? `Tiến bộ: ${history.data.topic.name}` : "Tiến bộ theo chủ đề"}
                  subtitle="Điểm thành thạo (0–100) sau mỗi lần học."
                />
                {historyLoader.loading && <Spinner />}
                {history?.status === "error" && <ErrorBox message={history.message} onRetry={historyLoader.retry} />}
                {selectedTopicId === null && <p className="text-sm text-slate-500 dark:text-slate-400">Chọn một chủ đề để xem tiến bộ.</p>}
                {history?.status === "ready" && <ProgressChart history={history.data.history} />}
              </section>
            </div>

            <section id="insights-all-topics" className={cn(card, "scroll-mt-4 p-6")}>
              <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                <SectionTitle icon={Target} title="Tất cả chủ đề" subtitle={filterStatus ? `Đang lọc: ${STATUS_META[filterStatus].label}` : undefined} />
                <div className="flex flex-wrap items-center gap-2">
                  {filterStatus && (
                    <button type="button" onClick={() => { setFilterStatus(null); setPage(1); }} className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
                      Bỏ lọc
                    </button>
                  )}
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Sắp xếp
                    <select
                      value={sort}
                      onChange={(e) => { setSort(e.target.value as typeof sort); setPage(1); }}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {SORT_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {!topics ? (
                <Spinner />
              ) : topics.status === "error" ? (
                <ErrorBox message={topics.message} onRetry={topicsLoader.retry} />
              ) : topics.data.items.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">Không có chủ đề nào ở trạng thái này.</p>
              ) : (
                <>
                  <div className="grid gap-2 md:grid-cols-2">
                    {topics.data.items.map((t) => (
                      <TopicRow key={t.topicId} topic={t} selected={t.topicId === selectedTopicId} onSelect={selectTopic} />
                    ))}
                  </div>
                  {topics.data.pagination.totalPages > 1 && (
                    <div className="mt-4 flex items-center justify-center gap-3 text-sm text-slate-600 dark:text-slate-300">
                      <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Trang trước" className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700">
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <span className="tabular-nums">Trang {topics.data.pagination.page} / {topics.data.pagination.totalPages}</span>
                      <button type="button" disabled={page >= topics.data.pagination.totalPages} onClick={() => setPage((p) => p + 1)} aria-label="Trang sau" className="rounded-lg border border-slate-200 p-1.5 disabled:opacity-40 dark:border-slate-700">
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
