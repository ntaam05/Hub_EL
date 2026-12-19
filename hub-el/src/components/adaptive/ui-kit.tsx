"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Loader2, Minus, RefreshCw, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InsightsResult } from "@/actions/adaptive/insights";
import { formatDelta } from "./mastery-status";

export type Loaded<T> = { status: "error"; message: string; code: string } | { status: "ready"; data: T };

const LOAD_ERROR = "Không tải được dữ liệu phân tích. Vui lòng thử lại.";

export function useLoader<T>(key: string | null, load: () => Promise<InsightsResult<T>>, onData?: (data: T) => void) {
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
          setResult({ key: fullKey, value: { status: "error", message: res.error.message, code: res.error.code } });
        }
      })
      .catch(() => {
        if (alive) setResult({ key: fullKey, value: { status: "error", message: LOAD_ERROR, code: "NETWORK_ERROR" } });
      });
    return () => {
      alive = false;
    };
  }, [fullKey]);

  const isStale = fullKey !== null && result?.key !== fullKey;
  const value = fullKey !== null ? result?.value ?? null : null;
  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return { value, loading: fullKey !== null && value === null, refreshing: isStale && value !== null, retry };
}

export const card = "dash-card rounded-2xl";

export function SectionTitle({ icon: Icon, title, subtitle }: { icon: LucideIcon; title: string; subtitle?: string }) {
  return (
    <div className="mb-4">
      <h2 className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-white">
        <Icon className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden /> {title}
      </h2>
      {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
        <RefreshCw className="h-4 w-4" /> Thử lại
      </button>
    </div>
  );
}

export function Spinner() {
  return (
    <div className="flex justify-center py-12">
      <Loader2 className="h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" aria-label="Đang tải" />
    </div>
  );
}

export function DeltaText({ delta }: { delta: number }) {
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
