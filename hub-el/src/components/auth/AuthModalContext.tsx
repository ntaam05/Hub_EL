"use client";

import React, {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Lock, X } from "lucide-react";
import { AuthModal, type AuthModalMode } from "./AuthModal";

export interface OpenAuthModalOptions {
  mode?: AuthModalMode;
  notice?: string;
  redirectTo?: string;
  routeState?: string;
  showToast?: boolean;
}

interface AuthModalContextValue {
  openAuthModal: (options?: OpenAuthModalOptions) => void;
  closeAuthModal: () => void;
  requireAuth: (options?: Omit<OpenAuthModalOptions, "mode">) => boolean;
}

const AuthModalContext = createContext<AuthModalContextValue | null>(null);

export function useAuthModal(): AuthModalContextValue {
  const ctx = useContext(AuthModalContext);
  if (!ctx) {
    throw new Error("useAuthModal must be used within an AuthModalProvider");
  }
  return ctx;
}

function AuthQuerySync({
  status,
  pathname,
  onOpenFromQuery,
}: {
  status: "loading" | "authenticated" | "unauthenticated";
  pathname: string;
  onOpenFromQuery: (options: OpenAuthModalOptions) => void;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    if (status !== "unauthenticated") return;
    const authParam = searchParams.get("auth");
    const errorParam = searchParams.get("error");

    if (authParam === "login" || authParam === "register") {
      onOpenFromQuery({
        mode: authParam,
        showToast: false,
      });
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("auth");
      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    } else if (errorParam === "banned") {
      onOpenFromQuery({
        mode: "login",
        notice: "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
        showToast: true,
      });
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete("error");
      const qs = nextParams.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    }
  }, [status, searchParams, pathname, router, onOpenFromQuery]);

  return null;
}

export function AuthModalProvider({ children }: { children: React.ReactNode }) {
  const { data: session, status } = useSession();
  const pathname = usePathname();

  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<AuthModalMode>("login");
  const [notice, setNotice] = useState<string | null>(null);
  const [redirectTo, setRedirectTo] = useState<string | null>(null);
  const [routeState, setRouteState] = useState<string | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openAuthModal = useCallback(
    (options?: OpenAuthModalOptions) => {
      setMode(options?.mode ?? "login");
      setNotice(options?.notice ?? null);
      setRedirectTo(options?.redirectTo ?? null);
      setRouteState(options?.routeState ?? null);
      setIsOpen(true);

      if (options?.notice && options?.showToast !== false) {
        showToast(options.notice);
      }
    },
    [showToast]
  );

  const closeAuthModal = useCallback(() => {
    setIsOpen(false);
    setNotice(null);
    setRedirectTo(null);
    setRouteState(null);
  }, []);

  const requireAuth = useCallback(
    (options?: Omit<OpenAuthModalOptions, "mode">) => {
      if (session?.user?.id) return true;
      openAuthModal({
        mode: "login",
        notice: options?.notice ?? "Vui lòng đăng nhập để sử dụng tính năng này.",
        redirectTo: options?.redirectTo,
        routeState: options?.routeState,
        showToast: true,
      });
      return false;
    },
    [session?.user?.id, openAuthModal]
  );

  // Close modal automatically if session becomes authenticated elsewhere
  useEffect(() => {
    if (status === "authenticated" && isOpen) {
      // Allow AuthModal's success animation/redirect to finish naturally; do not force-interrupt
    }
  }, [status, isOpen]);

  return (
    <AuthModalContext.Provider value={{ openAuthModal, closeAuthModal, requireAuth }}>
      {children}

      <Suspense fallback={null}>
        <AuthQuerySync
          status={status}
          pathname={pathname}
          onOpenFromQuery={openAuthModal}
        />
      </Suspense>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-5 left-1/2 -translate-x-1/2 z-[250] flex items-center gap-3 px-4 py-3 rounded-xl shadow-xl border border-blue-500/30 bg-white dark:bg-[#171B24] text-slate-800 dark:text-slate-100 max-w-[92%] md:max-w-md w-full animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="w-7 h-7 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <p className="text-[13px] font-medium leading-snug flex-1 min-w-0">
            {toastMessage}
          </p>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            aria-label="Đóng thông báo"
            className="p-1 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg transition-colors text-slate-400 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <AuthModal
        isOpen={isOpen}
        mode={mode}
        notice={notice}
        redirectTo={redirectTo}
        routeState={routeState}
        onClose={closeAuthModal}
        onSwitchMode={setMode}
      />
    </AuthModalContext.Provider>
  );
}
