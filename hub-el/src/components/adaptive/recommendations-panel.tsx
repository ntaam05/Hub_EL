"use client";

import { useState } from "react";
import Link from "next/link";
import { BookOpen, Clock, Globe, Lightbulb, Loader2, PlayCircle, RotateCcw, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { getExternalVideosAction, getRecommendationsAction } from "@/actions/adaptive/insights";
import type { RecommendedVideo, TopicRecommendation } from "@/services/adaptive/recommendation.service";
import { formatScore, StatusBadge } from "./mastery-status";
import { card, ErrorBox, SectionTitle, Spinner, useLoader } from "./ui-kit";

const KIND_META: Record<RecommendedVideo["kind"], { label: string; icon: typeof PlayCircle }> = {
  REVIEW_VIDEO: { label: "Xem lại", icon: RotateCcw },
  NEW_VIDEO: { label: "Bài mới", icon: PlayCircle },
  EXTERNAL_VIDEO: { label: "YouTube", icon: Globe },
};

function VideoCard({ video }: { video: RecommendedVideo }) {
  const kind = KIND_META[video.kind];
  const KindIcon = kind.icon;
  const href = video.playlistId
    ? `/playlist/${encodeURIComponent(video.playlistId)}`
    : `/watch/${encodeURIComponent(video.youtubeId)}`;
  return (
    <Link
      href={href}
      className="group flex flex-col gap-3 rounded-2xl border border-[var(--ux-line)] bg-[var(--ux-surface-2)]/60 p-2.5 transition-all sm:flex-row hover:border-[var(--ux-line-2)] hover:bg-[var(--ux-surface-2)]"
    >
      <div
        role="img"
        aria-label={video.title}
        className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl bg-slate-200 bg-cover bg-center dark:bg-slate-800 sm:w-40"
        style={{ backgroundImage: `url("${video.thumbnailUrl.replace(/"/g, "%22")}")` }}
      >
        <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white">
          <KindIcon className="h-3 w-3" aria-hidden /> {kind.label}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 text-sm font-bold text-slate-900 group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-400">{video.title}</div>
        {video.playlistTitle && (
          <div className="mt-1 inline-flex max-w-full items-center gap-1 rounded-md bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
            <BookOpen className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">Khóa học: {video.playlistTitle}</span>
          </div>
        )}
        {video.channelName && <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{video.channelName}</div>}
        <p className="mt-1 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{video.reason}</p>
      </div>
    </Link>
  );
}

function TopicBlock({ topic, exclude }: { topic: TopicRecommendation; exclude: string[] }) {
  const [external, setExternal] = useState<{ status: "idle" | "loading" } | { status: "error"; message: string } | { status: "ready"; items: RecommendedVideo[] }>({ status: "idle" });

  const searchMore = async () => {
    setExternal({ status: "loading" });
    try {
      const res = await getExternalVideosAction(topic.topicId, exclude);
      setExternal(res.success ? { status: "ready", items: res.data } : { status: "error", message: res.error.message });
    } catch {
      setExternal({ status: "error", message: "Không tìm được video trên YouTube lúc này." });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-black text-slate-900 dark:text-white">{topic.name}</h3>
            <StatusBadge status={topic.status} />
            {topic.needsSpacedReview && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                <Clock className="h-3 w-3" aria-hidden /> Ôn lại định kỳ
              </span>
            )}
            <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">{formatScore(topic.masteryScore)}%</span>
          </div>
          {topic.category && <div className="text-xs text-slate-500 dark:text-slate-400">{topic.category}</div>}
          <p className="mt-1 flex items-start gap-1.5 text-sm text-slate-600 dark:text-slate-300">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden /> {topic.reason}
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        {topic.videos.map((v) => (
          <VideoCard key={v.youtubeId} video={v} />
        ))}
        {external.status === "ready" && external.items.map((v) => <VideoCard key={v.youtubeId} video={v} />)}
      </div>
      {topic.videos.length === 0 && external.status !== "ready" && (
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Chưa có video nào trong hệ thống cho chủ đề này.</p>
      )}

      <div className="mt-3">
        {external.status === "idle" && (
          <button type="button" onClick={searchMore} className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-400">
            <Search className="h-4 w-4" aria-hidden /> Tìm thêm video trên YouTube
          </button>
        )}
        {external.status === "loading" && (
          <span className="inline-flex items-center gap-1.5 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Đang tìm trên YouTube...
          </span>
        )}
        {external.status === "error" && (
          <span className="text-sm text-slate-600 dark:text-slate-300">
            {external.message}{" "}
            <button type="button" onClick={searchMore} className="font-semibold text-blue-700 underline dark:text-blue-400">Thử lại</button>
          </span>
        )}
        {external.status === "ready" && external.items.length === 0 && (
          <span className="text-sm text-slate-500 dark:text-slate-400">Không tìm thấy thêm video phù hợp.</span>
        )}
      </div>
    </div>
  );
}

export function RecommendationsPanel({ enabled }: { enabled: boolean }) {
  const loader = useLoader(enabled ? "recommendations" : null, getRecommendationsAction);
  const value = loader.value;
  const shown = value?.status === "ready" ? value.data.flatMap((t) => t.videos.map((v) => v.youtubeId)) : [];

  return (
    <section className={cn(card, "p-6")} aria-labelledby="insights-recs-title">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div id="insights-recs-title">
          <SectionTitle icon={Lightbulb} title="Gợi ý cho bạn" subtitle="Video được chọn theo hướng dẫn ôn tập từ trợ lý học tập." />
        </div>
      </div>
      {loader.loading && <Spinner />}
      {value?.status === "error" && <ErrorBox message={value.message} onRetry={loader.retry} />}
      {value?.status === "ready" && value.data.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">Hiện bạn không có chủ đề nào cần cải thiện. Hãy tiếp tục học chủ đề mới!</p>
      )}
      {value?.status === "ready" && value.data.length > 0 && (
        <div className="space-y-3">
          {value.data.map((t) => (
            <TopicBlock key={t.topicId} topic={t} exclude={shown} />
          ))}
        </div>
      )}
    </section>
  );
}
