"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { io as socketIoClient } from "socket.io-client";
import {
  Bell,
  CheckCheck,
  Coins,
  GraduationCap,
  ShoppingBag,
  Users,
  ShieldAlert,
  Loader2,
  Trash2,
} from "lucide-react";

export interface WebNotificationItem {
  id: number;
  category: "REWARD" | "LEARNING" | "STORE" | "SOCIAL" | "SYSTEM";
  type: string;
  title: string;
  message: string;
  actionUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export function getNotificationCategoryMeta(category: string) {
  switch (category) {
    case "REWARD":
      return {
        label: "Phần thưởng",
        icon: Coins,
        bg: "bg-amber-500/15",
        text: "text-amber-500",
      };
    case "LEARNING":
      return {
        label: "Học tập",
        icon: GraduationCap,
        bg: "bg-blue-500/15",
        text: "text-blue-500",
      };
    case "STORE":
      return {
        label: "Cửa hàng",
        icon: ShoppingBag,
        bg: "bg-emerald-500/15",
        text: "text-emerald-500",
      };
    case "SOCIAL":
      return {
        label: "Xã hội",
        icon: Users,
        bg: "bg-purple-500/15",
        text: "text-purple-500",
      };
    default:
      return {
        label: "Hệ thống",
        icon: ShieldAlert,
        bg: "bg-slate-500/15",
        text: "text-slate-500 dark:text-slate-300",
      };
  }
}

export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60_000) return "Vừa xong";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ngày trước`;
  return new Date(iso).toLocaleDateString("vi-VN");
}

export function NotificationBell() {
  const router = useRouter();
  const { data: session } = useSession();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<WebNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = useCallback(async (silent = true) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/v1/notifications?limit=12", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json.data) {
        setItems(json.data.items || []);
        setUnreadCount(Number(json.data.unreadCount || 0));
      }
    } catch {
      // Ignore transient network errors
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications(true);
    const interval = setInterval(() => fetchNotifications(true), 45_000);
    const onFocus = () => fetchNotifications(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [fetchNotifications]);

  // Lắng nghe thông báo realtime qua Socket.IO
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;
    const socket = socketIoClient({
      path: "/socket.io",
      transports: ["websocket", "polling"],
    });
    socket.on("connect", () => {
      socket.emit("join_room", userId);
    });
    socket.on("notification:new", (incoming: WebNotificationItem) => {
      if (!incoming || typeof incoming.id !== "number") return;
      setItems((prev) => {
        if (prev.some((n) => n.id === incoming.id)) return prev;
        return [incoming, ...prev].slice(0, 12);
      });
      setUnreadCount((c) => c + 1);
    });
    return () => {
      socket.disconnect();
    };
  }, [session?.user?.id]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      fetchNotifications(items.length > 0);
    }
  };

  const handleMarkRead = async (item: WebNotificationItem) => {
    if (!item.isRead) {
      setItems((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      fetch(`/api/v1/notifications/${item.id}/read`, { method: "PATCH" }).catch(
        () => undefined
      );
    }
    setOpen(false);
    if (item.actionUrl) {
      router.push(item.actionUrl);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return;
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    try {
      await fetch("/api/v1/notifications/read-all", { method: "PATCH" });
    } catch {
      fetchNotifications(true);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: number, wasUnread: boolean) => {
    e.stopPropagation();
    setItems((prev) => prev.filter((n) => n.id !== id));
    if (wasUnread) setUnreadCount((c) => Math.max(0, c - 1));
    fetch(`/api/v1/notifications/${id}`, { method: "DELETE" }).catch(() => undefined);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Thông báo"
        className="relative flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-black flex items-center justify-center shadow-sm">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-3 w-[340px] sm:w-[390px] max-w-[92vw] rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0f172a] shadow-2xl overflow-hidden z-50 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                Thông báo
              </h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-500 text-[11px] font-bold">
                  {unreadCount} mới
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Đọc tất cả
              </button>
            )}
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {loading ? (
              <div className="py-10 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-blue-500" />
              </div>
            ) : items.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
                Chưa có thông báo nào. Khi bạn nhận xu, hoàn thành quiz, mua gói hay roll ra thẻ hiếm, thông báo sẽ hiện tại đây!
              </div>
            ) : (
              items.map((item) => {
                const meta = getNotificationCategoryMeta(item.category);
                const Icon = meta.icon;
                return (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleMarkRead(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleMarkRead(item);
                      }
                    }}
                    className={`group flex items-start gap-3 px-4 py-3 text-left transition-colors cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                      !item.isRead ? "bg-blue-50/50 dark:bg-blue-500/5" : ""
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl ${meta.bg} ${meta.text} flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                          {item.title}
                        </p>
                        {!item.isRead && (
                          <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1" />
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2 leading-relaxed">
                        {item.message}
                      </p>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="text-[10.5px] text-slate-400">
                          {formatRelativeTime(item.createdAt)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, item.id, !item.isRead)}
                          aria-label="Xóa thông báo"
                          className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-500 transition-all"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5 text-center">
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
            >
              Xem tất cả thông báo
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
