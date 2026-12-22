"use client";

import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useSession, signOut } from "next-auth/react";
import { 
  Home, BrainCircuit, Users, Award, Trophy, Menu, 
  LogOut, Settings, BarChart2, BookMarked,
  Book, Target, Library, ShieldCheck
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeTogglePill } from "./theme-toggle"; 
import { StatsModal } from "../modals/stats-modal";
import { useRouter } from "next/navigation"
import { getFreshUserStatsAction } from '@/actions/user/learning';
import {
  USER_SYNC_EVENTS,
  applyUserProfileUpdate,
  applyUserStatsUpdate,
  type UserStatsUpdateDetail,
} from '@/lib/user-sync-events';
// 🚨 IMPORT NÚT GÓP Ý VÀO ĐÂY
import { FeedbackButton } from "@/components/layout/FeedbackButton";
import { ADAPTIVE_NAV_ITEM, useAdaptiveEnabled } from "@/components/adaptive/adaptive-nav";
import { useAuthModal } from "@/components/auth/AuthModalContext";

const mainMenuItems = [
  { icon: Home, label: "Bảng điều khiển", href: "/dashboard" },
  { icon: Book, label: "Khóa học của tôi", href: "/courses" },    
  { icon: Target, label: "Góc luyện tập", href: "/quizzes" },    
  { icon: Users, label: "Trò chuyện", href: "/social" },
  { icon: Award, label: "Thành tựu", href: "/achievements" },
  { icon: Trophy, label: "Bảng xếp hạng", href: "/leaderboard" },
];

export function Sidebar() {
  const { data: session } = useSession();
  const router = useRouter();
  const { openAuthModal } = useAuthModal();
  const adaptiveEnabled = useAdaptiveEnabled();
  const [cachedUser, setCachedUser] = useState<any>(session?.user || null);
  const sessionUserRef = useRef(session?.user);
  sessionUserRef.current = session?.user;

  useEffect(() => {
    let active = true;
    if (session?.user?.id) {
      setCachedUser((prev: any) => prev || sessionUserRef.current || null);
      
      getFreshUserStatsAction().then((freshData) => {
        if (!active || !freshData) return;
        const currentSessionUser = sessionUserRef.current;
        setCachedUser((prev: any) => ({
          ...prev,
          ...currentSessionUser,
          ...freshData,
          name: freshData.name || currentSessionUser?.name || prev?.name,
          image: freshData.image || currentSessionUser?.image || prev?.image || null,
        }));
      }).catch(() => {});
    } else if (session === null) {
      setCachedUser(null);
    }
    return () => {
      active = false;
    };
  }, [session?.user?.id, session]);

  useEffect(() => {
    const handleStatsUpdate = (e: Event) => {
      const detail = (e as CustomEvent<UserStatsUpdateDetail>).detail;
      setCachedUser((prev: any) => applyUserStatsUpdate(prev || sessionUserRef.current || {}, detail));
    };

    const handleProfileUpdate = (e: Event) => {
      const detail = (e as CustomEvent<Record<string, unknown>>).detail;
      setCachedUser((prev: any) => applyUserProfileUpdate(prev || sessionUserRef.current || {}, detail));
    };

    window.addEventListener(USER_SYNC_EVENTS.STATS, handleStatsUpdate);
    window.addEventListener(USER_SYNC_EVENTS.PROFILE, handleProfileUpdate);
    return () => {
      window.removeEventListener(USER_SYNC_EVENTS.STATS, handleStatsUpdate);
      window.removeEventListener(USER_SYNC_EVENTS.PROFILE, handleProfileUpdate);
    };
  }, []);
    const user = cachedUser || session?.user;

  const { displayLevel, displayXp, reqXp, xpPercentage } = useMemo(() => {
    let lvl = user?.level || 1;
    let xp = user?.xp || 0;
    
    let required = Math.floor(500 + Math.pow(lvl, 2) * 20);

    if (user) {
      while (xp >= required) {
        xp -= required;
        lvl += 1;
        required = Math.floor(500 + Math.pow(lvl, 2) * 20); 
      }
    }

    const percentage = user ? Math.min(100, Math.max(0, (xp / required) * 100)) : 0;
    
    return { displayLevel: lvl, displayXp: xp, reqXp: required, xpPercentage: percentage };
  }, [user?.level, user?.xp]);

  const pathname = usePathname();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const handleClickOutside = useCallback((event: MouseEvent) => {
    if (menuRef.current && !menuRef.current.contains(event.target as Node)) setShowUserMenu(false);
  }, []);

  useEffect(() => {
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [handleClickOutside]);

  const isWikiSectionActive = pathname.startsWith('/wiki-manager') || pathname.startsWith('/gacha') || pathname.startsWith('/vocabulary');

  const navItems = useMemo(
    () => (adaptiveEnabled ? [...mainMenuItems, ADAPTIVE_NAV_ITEM] : mainMenuItems),
    [adaptiveEnabled]
  );

  const activeHref = useMemo(() => {
    const matchedMain = navItems.find(
      (item) => pathname === item.href || pathname.startsWith(item.href + "/")
    );
    if (matchedMain) return matchedMain.href;
    if (pathname.startsWith("/wiki-manager")) return "/wiki-manager";
    if (pathname.startsWith("/gacha")) return "/gacha";
    if (pathname.startsWith("/vocabulary")) return "/vocabulary";
    return null;
  }, [navItems, pathname]);

  const navRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [pillStyle, setPillStyle] = useState<{
    top: number;
    height: number;
    visible: boolean;
    ready: boolean;
  }>({ top: 0, height: 44, visible: false, ready: false });

  const updatePillPosition = useCallback(() => {
    const nav = navRef.current;
    const el = activeHref ? itemRefs.current[activeHref] : null;
    if (!nav || !el) {
      setPillStyle((prev) => ({ ...prev, visible: false }));
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const top = elRect.top - navRect.top + nav.scrollTop;
    const height = elRect.height;

    setPillStyle((prev) => ({
      top,
      height,
      visible: true,
      ready: prev.ready,
    }));
  }, [activeHref]);

  useLayoutEffect(() => {
    updatePillPosition();
    const raf = requestAnimationFrame(() => {
      updatePillPosition();
      setPillStyle((prev) => (prev.ready ? prev : { ...prev, ready: true }));
    });
    const t = setTimeout(updatePillPosition, 120);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [updatePillPosition, isCollapsed, isWikiSectionActive, adaptiveEnabled]);

  useEffect(() => {
    window.addEventListener("resize", updatePillPosition);
    return () => window.removeEventListener("resize", updatePillPosition);
  }, [updatePillPosition]);

  return (
    <>
      <aside className={cn(
        "border-r flex-col hidden md:flex transition-all duration-300 shrink-0 relative z-40 bg-white dark:bg-[#0f172a] border-slate-200/80 dark:border-slate-800 shadow-[2px_0_10px_rgba(0,0,0,0.02)]",
        isCollapsed ? "w-20" : "w-64"
      )}>
        
        <div className={cn(
          "h-16 flex items-center border-b border-slate-200/80 dark:border-slate-800",
          isCollapsed ? "justify-center px-4" : "justify-between px-6"
        )}>
          <button 
            onClick={() => setIsCollapsed(!isCollapsed)} 
            className="transition-all duration-200 active:scale-95 p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800" 
          >
            <Menu className="w-6 h-6" />
          </button>
          {!isCollapsed && <ThemeTogglePill />}
        </div>
        
        <nav ref={navRef} className="flex-1 px-4 py-4 space-y-2 overflow-y-auto scrollbar-hide relative">
          {navItems.map(({ icon: Icon, label, href }) => {
            const isActive = activeHref === href;
            return (
              <Link
                key={href}
                href={href}
                ref={(el) => {
                  itemRefs.current[href] = el;
                }}
                title={isCollapsed ? label : ""}
                className={cn(
                  "group relative z-10 w-full flex items-center gap-3 py-3 rounded-xl transition-all duration-200 font-semibold active:scale-[0.98]",
                  isCollapsed ? "justify-center px-0" : "px-3",
                  isActive
                    ? "text-blue-700 dark:text-blue-400"
                    : "text-slate-600 dark:text-slate-400 hover:bg-blue-50/75 hover:text-blue-700 dark:hover:bg-slate-800/75 dark:hover:text-slate-200",
                  !isCollapsed && !isActive && "hover:translate-x-0.5"
                )}
              >
                <Icon
                  className={cn(
                    "w-5 h-5 shrink-0 transition-transform duration-200",
                    isActive ? "scale-110" : "group-hover:scale-105"
                  )}
                />
                {!isCollapsed && <span className="whitespace-nowrap">{label}</span>}
              </Link>
            )
          })}

          <div className="h-px bg-slate-200 dark:bg-slate-700/80 my-4 mx-2" />

          <div className="space-y-1 relative">
            <Link
              href="/wiki-manager"
              ref={(el) => {
                itemRefs.current["/wiki-manager"] = el;
              }}
              title={isCollapsed ? "Ngoại ngữ với Wiki" : ""}
              className={cn(
                "group relative z-10 w-full flex items-center gap-3 py-3 rounded-xl transition-all duration-200 font-semibold active:scale-[0.98]",
                isCollapsed ? "justify-center px-0" : "px-3",
                activeHref === "/wiki-manager"
                  ? "text-blue-700 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400 hover:bg-blue-50/75 hover:text-blue-700 dark:hover:bg-slate-800/75 dark:hover:text-slate-200",
                !isCollapsed && activeHref !== "/wiki-manager" && "hover:translate-x-0.5"
              )}
            >
              <BookMarked
                className={cn(
                  "w-5 h-5 shrink-0 transition-transform duration-200",
                  activeHref === "/wiki-manager" ? "scale-110" : "group-hover:scale-105"
                )}
              />
              {!isCollapsed && <span className="whitespace-nowrap">Ngoại ngữ với Wiki</span>}
            </Link>

            {isWikiSectionActive && (
              <div className="space-y-1 animate-in fade-in slide-in-from-top-2 duration-300">
                <Link
                  href="/gacha"
                  ref={(el) => {
                    itemRefs.current["/gacha"] = el;
                  }}
                  title={isCollapsed ? "Thẻ Wiki" : ""}
                  className={cn(
                    "group relative z-10 w-full flex items-center transition-all duration-200 font-semibold rounded-xl active:scale-[0.98]",
                    isCollapsed ? "justify-center px-0 py-3 gap-0 mt-2" : "pl-11 pr-3 py-2.5 gap-3 text-sm mt-1",
                    activeHref === "/gacha"
                      ? "text-blue-700 dark:text-blue-400"
                      : "text-slate-500 dark:text-slate-400 hover:bg-blue-50/75 hover:text-blue-700 dark:hover:bg-slate-800/75 dark:hover:text-slate-200",
                    !isCollapsed && activeHref !== "/gacha" && "hover:translate-x-0.5"
                  )}
                >
                  <BrainCircuit
                    className={cn(
                      "shrink-0 transition-transform duration-200",
                      isCollapsed ? "w-5 h-5" : "w-4 h-4",
                      activeHref === "/gacha" ? "scale-110" : "group-hover:scale-105"
                    )}
                  />
                  {!isCollapsed && <span className="whitespace-nowrap">Thẻ Wiki</span>}
                </Link>

                <Link
                  href="/vocabulary"
                  ref={(el) => {
                    itemRefs.current["/vocabulary"] = el;
                  }}
                  title={isCollapsed ? "Từ Vựng" : ""}
                  className={cn(
                    "group relative z-10 w-full flex items-center transition-all duration-200 font-semibold rounded-xl active:scale-[0.98]",
                    isCollapsed ? "justify-center px-0 py-3 gap-0 mt-2" : "pl-11 pr-3 py-2.5 gap-3 text-sm mt-1",
                    activeHref === "/vocabulary"
                      ? "text-blue-700 dark:text-blue-400"
                      : "text-slate-500 dark:text-slate-400 hover:bg-blue-50/75 hover:text-blue-700 dark:hover:bg-slate-800/75 dark:hover:text-slate-200",
                    !isCollapsed && activeHref !== "/vocabulary" && "hover:translate-x-0.5"
                  )}
                >
                  <Library
                    className={cn(
                      "shrink-0 transition-transform duration-200",
                      isCollapsed ? "w-5 h-5" : "w-4 h-4",
                      activeHref === "/vocabulary" ? "scale-110" : "group-hover:scale-105"
                    )}
                  />
                  {!isCollapsed && <span className="whitespace-nowrap">Từ Vựng</span>}
                </Link>
              </div>
            )}
          </div>

          {/* Sliding Active Pill Indicator */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-0 left-4 right-4 !mt-0 rounded-xl bg-blue-600/10 dark:bg-blue-500/15 border border-blue-500/20 dark:border-blue-400/20 shadow-[0_4px_16px_-6px_rgba(37,99,235,0.28)] z-0",
              pillStyle.ready
                ? "transition-[transform,height,opacity] duration-350 ease-[cubic-bezier(0.34,1.28,0.64,1)]"
                : ""
            )}
            style={{
              transform: `translate3d(0, ${pillStyle.top}px, 0)`,
              height: `${pillStyle.height}px`,
              opacity: pillStyle.visible ? 1 : 0,
            }}
          >
            <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3.5px] h-5 rounded-r-full bg-blue-600 dark:bg-blue-400 shadow-[0_0_10px_rgba(59,130,246,0.6)]" />
          </div>
        </nav>

        {/* 🚨 ĐẨY NÚT GÓP Ý LÊN TRÊN ĐƯỜNG KẺ GẠCH NGANG */}
        <div className="px-3 pb-1">
          <FeedbackButton isCollapsed={isCollapsed} />
        </div>

        <div className="relative p-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-transparent" ref={menuRef}>

          {showUserMenu && session && (
            <div className={cn(
              "absolute bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 rounded-2xl shadow-xl overflow-hidden animate-in fade-in z-50",
              isCollapsed ? "left-full ml-2 bottom-0 w-56 slide-in-from-left-2" 
              : "bottom-full mb-2 left-3 w-[calc(100%-1.5rem)] slide-in-from-bottom-2"
            )}>
              <div className="p-4 border-b border-slate-100 dark:border-slate-700">
                <div className="flex items-center justify-between gap-1">
                  <p className="font-bold truncate text-slate-900 dark:text-white">{user?.name}</p>
                  {user?.isPro && <span className="bg-yellow-400 text-yellow-950 text-[9px] font-black px-1.5 py-0.5 rounded uppercase shrink-0 shadow-sm">Pro</span>}
                </div>
                <div className="flex justify-between text-xs text-slate-500 mt-1 mb-1 font-medium">
                  <span>Cấp {displayLevel}</span>
                  <span>{displayXp}/{reqXp} XP</span>
                </div>
                <div className="w-full h-1.5 rounded-full mt-1 overflow-hidden bg-slate-200 dark:bg-slate-900">
                  <div className="bg-gradient-to-r from-blue-500 to-purple-500 h-1.5 rounded-full" style={{width: `${xpPercentage}%`}}></div>
                </div>
              </div>

              <div className="p-2 space-y-1">
                <button onClick={() => { setShowStatsModal(true); setShowUserMenu(false); }} className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold rounded-xl transition-colors text-slate-700 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-slate-700 dark:hover:text-white"><BarChart2 className="w-4 h-4" /> Thống kê học tập</button>
                <button onClick={() => { setShowUserMenu(false); router.push(`/profile/${user?.id}`); }} className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold rounded-xl transition-colors text-slate-700 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-700 dark:hover:bg-slate-700 dark:hover:text-white">
                  <Settings className="w-4 h-4" /> Quản lý tài khoản
                </button>
                
                {(user as any)?.role === "admin" && (
                  <button onClick={() => { setShowUserMenu(false); router.push(`/admin`); }} className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold rounded-xl transition-colors text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10">
                    <ShieldCheck className="w-4 h-4" /> Quản trị viên
                  </button>
                )}

                <div className="h-px my-1 mx-2 bg-slate-200/80 dark:bg-slate-700"></div>
                <button onClick={() => signOut({ callbackUrl: '/' })} className="w-full flex items-center gap-3 px-3 py-2.5 text-sm font-semibold text-red-600 dark:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors"><LogOut className="w-4 h-4" /> Đăng xuất</button>
              </div>
            </div>
          )}

          <button
            onClick={() =>
              session
                ? setShowUserMenu(!showUserMenu)
                : openAuthModal({ mode: "login" })
            }
            className={cn(
              "w-full flex p-2 rounded-xl transition-colors hover:bg-white hover:shadow-sm dark:hover:bg-slate-800 cursor-pointer border border-transparent hover:border-slate-200 dark:hover:border-transparent",
              isCollapsed ? "flex-col items-center gap-2" : "items-center gap-3"
            )}
          >
            <div className="flex flex-col items-center justify-center gap-1.5 shrink-0">
              <div className={cn(
                "w-10 h-10 rounded-full flex items-center justify-center font-bold shrink-0 overflow-hidden",
                user?.isPro 
                  ? "bg-gradient-to-tr from-yellow-400 to-yellow-500 text-yellow-950 shadow-[0_0_10px_rgba(234,179,8,0.3)]" 
                  : "bg-gradient-to-tr from-blue-500 to-purple-500 text-white shadow-sm"
              )}>
                {user?.image ? (
                  <Image
                    src={user.image}
                    alt="Avatar"
                    width={40}
                    height={40}
                    unoptimized={typeof user.image === "string" && user.image.startsWith("data:")}
                    className="object-cover w-full h-full"
                  />
                ) : (
                  user?.name?.charAt(0) || "U"
                )}
              </div>
              {isCollapsed && (
                <div className="w-8 h-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden shadow-inner">
                  <div className="bg-gradient-to-r from-blue-500 to-purple-500 h-full rounded-full" style={{width: `${xpPercentage}%`}}></div>
                </div>
              )}
            </div>
            
            {!isCollapsed && session && (
              <div className="flex-1 text-left overflow-hidden">
                <div className="flex items-center justify-between gap-1">
                  <p className="font-bold text-sm truncate text-slate-800 dark:text-slate-200">{user?.name}</p>
                  {user?.isPro && <span className="bg-yellow-400 text-yellow-950 text-[9px] font-black px-1.5 py-0.5 rounded uppercase shrink-0 shadow-sm">Pro</span>}
                </div>
                <div className="mt-1">
                  <div className="flex justify-between text-[10px] text-slate-500 mb-0.5 font-semibold">
                    <span>Lv. {displayLevel}</span>
                    <span>{displayXp}/{reqXp} XP</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 shadow-inner">
                    <div className="bg-gradient-to-r from-blue-500 to-purple-500 h-full rounded-full" style={{width: `${xpPercentage}%`}}></div>
                  </div>
                </div>
              </div>
            )}

            {!isCollapsed && !session && (
              <div className="flex-1 text-left overflow-hidden">
                <p className="font-bold text-sm truncate text-slate-800 dark:text-slate-200">Đăng nhập</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">Chế độ khách · Nhấn để vào</p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {showStatsModal && <StatsModal onClose={() => setShowStatsModal(false)} />}
    </>
  );
}