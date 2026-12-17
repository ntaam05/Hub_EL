"use client";

import { CheckCircle2, ListChecks, Sparkles, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { getAiInsightAction } from "@/actions/adaptive/insights";
import { card, ErrorBox, SectionTitle, Spinner, useLoader } from "./ui-kit";

const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });

export function AiInsightPanel({ enabled }: { enabled: boolean }) {
  const loader = useLoader(enabled ? "ai-insight" : null, getAiInsightAction);
  const value = loader.value;
  const data = value?.status === "ready" ? value.data : null;

  if (data?.status === "INSUFFICIENT_DATA") return null;

  return (
    <section className={cn(card, "p-6")} aria-labelledby="insights-ai-title">
      <div id="insights-ai-title">
        <SectionTitle
          icon={Sparkles}
          title="Nhận xét của trợ lý học tập"
          subtitle={data?.status === "READY" && data.source === "RULES" ? "Nhận xét tự động từ dữ liệu của bạn." : "AI tổng hợp từ mức thành thạo theo chủ đề của bạn."}
        />
      </div>
      {loader.loading && <Spinner />}
      {value?.status === "error" && <ErrorBox message={value.message} onRetry={loader.retry} />}
      {data?.status === "READY" && (
        <div className="space-y-4">
          <p className="text-slate-700 dark:text-slate-200">{data.insight.summary}</p>
          <div className="grid gap-4 md:grid-cols-3">
            {data.insight.strengths.length > 0 && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                  <CheckCircle2 className="h-4 w-4 text-[#0aac23]" aria-hidden /> Điểm mạnh
                </h3>
                <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
                  {data.insight.strengths.map((s) => <li key={s}>{s}</li>)}
                </ul>
              </div>
            )}
            {data.insight.focus.length > 0 && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                  <Target className="h-4 w-4 text-[#dc3c3d]" aria-hidden /> Cần tập trung
                </h3>
                <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
                  {data.insight.focus.map((f) => (
                    <li key={f.topic}>
                      <span className="font-bold text-slate-900 dark:text-white">{f.topic}: </span>
                      {f.advice}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {data.insight.nextSteps.length > 0 && (
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                  <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden /> Bước tiếp theo
                </h3>
                <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-300">
                  {data.insight.nextSteps.map((s) => <li key={s}>{s}</li>)}
                </ol>
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Cập nhật lúc {timeFormat.format(new Date(data.generatedAt))}
            {data.stale ? ". Kết quả học mới nhất sẽ được tổng hợp trong ít phút nữa." : "."}
          </p>
        </div>
      )}
    </section>
  );
}
