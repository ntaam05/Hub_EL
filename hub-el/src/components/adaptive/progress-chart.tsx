"use client";

import { useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Table2, LineChart as LineChartIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDelta, formatScore, StatusBadge } from "./mastery-status";

export interface ProgressPoint {
  attempt: number;
  scoreBefore: number;
  scoreAfter: number;
  delta: number;
  status: string;
  at: string | Date;
}

interface ChartRow {
  label: string;
  score: number;
  delta: number | null;
  status: string | null;
  at: string | Date | null;
}

const THEMES = {
  light: { line: "#2563eb", surface: "#ffffff", grid: "#e2e8f0", axis: "#64748b", reference: "#cbd5e1" },
  dark: { line: "#3b82f6", surface: "#111827", grid: "#1e293b", axis: "#94a3b8", reference: "#334155" },
};

const MASTERED_LINE = 80;
const WEAK_LINE = 60;

function formatDate(value: string | Date | null): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function ChartTooltip({ active, payload }: { active?: boolean; payload?: { payload: ChartRow }[] }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 shadow-lg text-xs text-slate-700 dark:text-slate-200 space-y-1">
      <div className="font-bold text-slate-900 dark:text-white">{row.label}</div>
      <div>
        Điểm thành thạo: <span className="font-bold">{formatScore(row.score)}</span>
        {row.delta !== null && <span className="ml-1 text-slate-500 dark:text-slate-400">({formatDelta(row.delta)})</span>}
      </div>
      {row.status && <StatusBadge status={row.status} />}
      {row.at && <div className="text-slate-500 dark:text-slate-400">{formatDate(row.at)}</div>}
    </div>
  );
}

export function ProgressChart({ history }: { history: ProgressPoint[] }) {
  const { resolvedTheme } = useTheme();
  const colors = resolvedTheme === "dark" ? THEMES.dark : THEMES.light;
  const [view, setView] = useState<"chart" | "table">("chart");

  const rows = useMemo<ChartRow[]>(() => {
    if (history.length === 0) return [];
    return [
      { label: "Ban đầu", score: history[0].scoreBefore, delta: null, status: null, at: null },
      ...history.map((h) => ({ label: `Lần ${h.attempt}`, score: h.scoreAfter, delta: h.delta, status: h.status, at: h.at })),
    ];
  }, [history]);

  if (rows.length === 0) {
    return <p className="text-sm text-slate-500 dark:text-slate-400 py-10 text-center">Chưa có lần học nào cho chủ đề này.</p>;
  }

  const last = rows[rows.length - 1];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Đường ngang: <span className="font-semibold">80</span> là ngưỡng nắm vững, <span className="font-semibold">60</span> là ngưỡng cần cải thiện.
        </p>
        <div className="flex shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 p-0.5">
          {(["chart", "table"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              aria-pressed={view === v}
              className={cn(
                "flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                view === v ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              )}
            >
              {v === "chart" ? <LineChartIcon className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
              {v === "chart" ? "Biểu đồ" : "Bảng"}
            </button>
          ))}
        </div>
      </div>

      {view === "chart" ? (
        <div className="h-64 w-full" role="img" aria-label={`Biểu đồ điểm thành thạo qua ${rows.length - 1} lần học, hiện tại ${formatScore(last.score)}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 16, right: 16, bottom: 4, left: -16 }}>
              <CartesianGrid vertical={false} stroke={colors.grid} strokeWidth={1} />
              <XAxis dataKey="label" tick={{ fill: colors.axis, fontSize: 12 }} tickLine={false} axisLine={{ stroke: colors.grid }} interval="preserveStartEnd" minTickGap={12} />
              <YAxis domain={[0, 100]} ticks={[0, 20, 40, 60, 80, 100]} tick={{ fill: colors.axis, fontSize: 12 }} tickLine={false} axisLine={false} width={44} />
              <ReferenceLine y={MASTERED_LINE} stroke={colors.reference} strokeWidth={1} label={{ value: "Nắm vững (80)", position: "insideBottomRight", fill: colors.axis, fontSize: 11 }} />
              <ReferenceLine y={WEAK_LINE} stroke={colors.reference} strokeWidth={1} label={{ value: "Cần cải thiện (60)", position: "insideTopRight", fill: colors.axis, fontSize: 11 }} />
              <Tooltip content={<ChartTooltip />} cursor={{ stroke: colors.axis, strokeWidth: 1 }} />
              <Line
                type="linear"
                dataKey="score"
                stroke={colors.line}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={{ r: 4, fill: colors.line, stroke: colors.surface, strokeWidth: 2 }}
                activeDot={{ r: 6, fill: colors.line, stroke: colors.surface, strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="max-h-64 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-50 dark:bg-slate-900 text-left text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Lần</th>
                <th className="px-3 py-2 text-right">Điểm</th>
                <th className="px-3 py-2 text-right">Thay đổi</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Thời gian</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-3 py-2 font-semibold">{r.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatScore(r.score)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.delta === null ? "—" : formatDelta(r.delta)}</td>
                  <td className="px-3 py-2">{r.status ? <StatusBadge status={r.status} /> : "—"}</td>
                  <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{formatDate(r.at) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
