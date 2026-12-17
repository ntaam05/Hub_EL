import { CheckCircle2, CircleDashed, AlertTriangle, TrendingUp, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type MasteryStatusKey = "NEW" | "WEAK" | "LEARNING" | "MASTERED";

export interface StatusMeta {
  label: string;
  hint: string;
  color: string;
  icon: LucideIcon;
}

export const STATUS_META: Record<MasteryStatusKey, StatusMeta> = {
  MASTERED: { label: "Nắm vững", hint: "Điểm từ 80 trở lên, ổn định qua nhiều lần học", color: "#0aac23", icon: CheckCircle2 },
  LEARNING: { label: "Đang học", hint: "Đang tiến bộ, chưa đủ để coi là nắm vững", color: "#fbb315", icon: TrendingUp },
  WEAK: { label: "Cần cải thiện", hint: "Điểm dưới 60 hoặc sai liên tiếp nhiều câu", color: "#dc3c3d", icon: AlertTriangle },
  NEW: { label: "Chưa đủ dữ liệu", hint: "Cần làm thêm câu hỏi để đánh giá", color: "#94a3b8", icon: CircleDashed },
};

export const STATUS_ORDER: MasteryStatusKey[] = ["MASTERED", "LEARNING", "WEAK", "NEW"];

export function statusMeta(status: string): StatusMeta {
  return Object.prototype.hasOwnProperty.call(STATUS_META, status) ? STATUS_META[status as MasteryStatusKey] : STATUS_META.NEW;
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const meta = statusMeta(status);
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap",
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: meta.color }} aria-hidden />
      {meta.label}
    </span>
  );
}

export function MasteryBar({ score, status, className }: { score: number; status: string; className?: string }) {
  const value = Math.max(0, Math.min(100, score));
  const meta = statusMeta(status);
  return (
    <div
      className={cn("relative h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden", className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      aria-label={`Mức thành thạo ${Math.round(value)} trên 100, ${meta.label}`}
    >
      <div className="h-full rounded-full transition-all duration-700" style={{ width: `${value}%`, backgroundColor: meta.color }} />
    </div>
  );
}

export function formatScore(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function formatDelta(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded).toFixed(1)}`;
}
