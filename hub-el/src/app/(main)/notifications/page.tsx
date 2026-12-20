"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Trash2,
} from "lucide-react";
import {
  formatRelativeTime,
  getNotificationCategoryMeta,
  type WebNotificationItem,
} from "@/components/layout/NotificationBell";
import "../dashboard/lucian-dashboard.css";

const METEORS = [
  { top: "8%", left: "22%", len: "145px", dur: "4.8s", del: "0.2s" },
  { top: "24%", left: "68%", len: "170px", dur: "5.4s", del: "1.3s" },
  { top: "48%", left: "40%", len: "150px", dur: "5.0s", del: "0.9s" },
  { top: "70%", left: "82%", len: "135px", dur: "4.5s", del: "2.1s" },
];

const TABS = [
  { key: "ALL", label: "Tất cả" },
  { key: "REWARD", label: "Phần thưởng" },
  { key: "LEARNING", label: "Học tập" },
  { key: "STORE", label: "Cửa hàng & Wiki" },
  { key: "SOCIAL", label: "Xã hội" },
  { key: "SYSTEM", label: "Hệ thống" },
] as const;

export default function NotificationsPage() {
  const router = useRouter();
  const { status: sessionStatus } = useSession();
  const [category, setCategory] = useState<string>("ALL");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<WebNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const loadData = useCallback(async () => {
    if (sessionStatus !== "authenticated") return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });
      if (category !== "ALL") params.set("category", category);
      if (unreadOnly) params.set("unreadOnly", "true");

      const res = await fetch(`/api/v1/notifications?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json.data) {
        setItems(json.data.items || []);
        setUnreadCount(Number(json.data.unreadCount || 0));
        setTotalPages(Number(json.data.pagination?.totalPages || 1));
      }
    } finally {
      setLoading(false);
    }
  }, [sessionStatus, category, unreadOnly, page]);

  useEffect(() => {
    if (sessionStatus === "authenticated") {
      loadData();
    } else if (sessionStatus === "unauthenticated") {
      setLoading(false);
    }
  }, [sessionStatus, loadData]);

  if (sessionStatus === "unauthenticated") {
    return (
      <div className="ux dash-bg-gradient relative min-h-screen w-full flex items-center justify-center p-6">
        <div className="dash-card rounded-2xl p-8 text-center max-w-md space-y-3">
          <Bell className="w-10 h-10 mx-auto text-[var(--ux-accent)]" />
          <h1 className="text-lg font-bold text-[var(--ux-ink)]">Trung tâm thông báo</h1>
          <p className="text-sm text-[var(--ux-ink-2)]">
            Vui lòng{" "}
            <Link href="/login" className="font-bold text-[var(--ux-accent)] underline">
              đăng nhập
            </Link>{" "}
            để xem thông báo của bạn.
          </p>
        </div>
      </div>
    );
  }

  const handleOpenItem = async (item: WebNotificationItem) => {
    if (!item.isRead) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      fetch(`/api/v1/notifications/${item.id}/read`, { method: "PATCH" }).catch(
        () => undefined
      );
    }
    if (item.actionUrl) {
      router.push(item.actionUrl);
    }
  };

  const handleMarkAllRead = async () => {
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    await fetch("/api/v1/notifications/read-all", { method: "PATCH" }).catch(
      () => undefined
    );
  };

  const handleDelete = async (e: React.MouseEvent, id: number, wasUnread: boolean) => {
    e.stopPropagation();
    setItems((prev) => prev.filter((n) => n.id !== id));
    if (wasUnread) setUnreadCount((c) => Math.max(0, c - 1));
    await fetch(`/api/v1/notifications/${id}`, { method: "DELETE" }).catch(
      () => undefined
    );
  };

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

      <div className="relative z-10 w-full px-4 sm:px-6 pb-24 md:pb-10 pt-5 space-y-5">
        {/* Hero Header */}
        <section
          className="dash-hero-card ux-reveal rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4"
          style={{ "--stagger": "0ms" } as React.CSSProperties}
        >
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[var(--ux-accent-soft)] text-[var(--ux-accent)] flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-[var(--ux-ink)] tracking-[-0.02em]">
                Trung tâm thông báo
              </h1>
              <p className="text-xs sm:text-sm text-[var(--ux-ink-2)] mt-1">
                Theo dõi xu thưởng, kết quả báo cáo, gói đã mua, thẻ Wiki hiếm và tiến độ học tập
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setUnreadOnly((v) => !v);
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                unreadOnly
                  ? "bg-[var(--ux-accent)] text-white border-[var(--ux-accent)]"
                  : "bg-[var(--ux-surface-2)] text-[var(--ux-ink-2)] border-[var(--ux-line)] hover:text-[var(--ux-ink)]"
              }`}
            >
              Chưa đọc ({unreadCount})
            </button>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
              >
                <CheckCheck className="w-4 h-4" /> Đánh dấu tất cả đã đọc
              </button>
            )}
          </div>
        </section>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {TABS.map((t) => {
            const active = category === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setCategory(t.key);
                  setPage(1);
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                  active
                    ? "bg-[var(--ux-accent)] text-white border-[var(--ux-accent)]"
                    : "bg-[var(--ux-surface-2)] text-[var(--ux-ink-2)] border-[var(--ux-line)] hover:text-[var(--ux-ink)]"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Notifications List */}
        <section className="dash-card rounded-2xl overflow-hidden">
          {loading ? (
            <div className="py-16 flex justify-center">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--ux-accent)]" />
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-2">
              <Bell className="w-10 h-10 mx-auto text-[var(--ux-ink-3)] opacity-50" />
              <p className="text-sm font-bold text-[var(--ux-ink)]">
                Không có thông báo nào
              </p>
              <p className="text-xs text-[var(--ux-ink-2)]">
                Các thông báo mới về xu thưởng, báo cáo, quiz, cửa hàng và thẻ Wiki hiếm sẽ xuất hiện tại đây.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--ux-line)]">
              {items.map((item) => {
                const meta = getNotificationCategoryMeta(item.category);
                const Icon = meta.icon;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenItem(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleOpenItem(item);
                      }
                    }}
                    className={`group flex items-start gap-3.5 px-5 py-4 text-left transition-colors cursor-pointer hover:bg-[var(--ux-surface-2)]/70 ${
                      !item.isRead ? "bg-[var(--ux-accent-soft)]/35" : ""
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-xl ${meta.bg} ${meta.text} flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--ux-ink)]">
                          {item.title}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${meta.bg} ${meta.text}`}>
                          {meta.label}
                        </span>
                        {!item.isRead && (
                          <span className="w-2 h-2 rounded-full bg-[var(--ux-accent)]" />
                        )}
                      </div>
                      <p className="text-xs sm:text-sm text-[var(--ux-ink-2)] mt-1 leading-relaxed">
                        {item.message}
                      </p>
                      <span className="block text-[11px] text-[var(--ux-ink-3)] mt-1.5">
                        {formatRelativeTime(item.createdAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDelete(e, item.id, !item.isRead)}
                      aria-label="Xóa thông báo"
                      className="p-2 rounded-lg text-[var(--ux-ink-3)] hover:text-rose-500 hover:bg-rose-500/10 transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 py-4 border-t border-[var(--ux-line)] text-xs font-semibold text-[var(--ux-ink-2)]">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="p-1.5 rounded-lg border border-[var(--ux-line)] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="tabular-nums">
                Trang {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="p-1.5 rounded-lg border border-[var(--ux-line)] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
