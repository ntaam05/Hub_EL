"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import { CheckCircle2, Lock, Sparkles, X } from "lucide-react";
import {
  getRememberedEmail,
  isRememberMeEnabled,
  saveRememberMePreference,
} from "@/lib/remember-me";
import {
  sendRegisterOtpAction,
  verifyOtpAndRegisterAction,
  updateUserInterestsAction,
} from "@/actions/auth/register";
import { getInterestTagsAction } from "@/actions/admin/interests";
import VerificationCodeInput from "@/app/forgot-password/VerificationCodeInput";
import "@/app/(auth)/login/lucian-login.css";
import "@/app/forgot-password/lucian-reset.css";

export type AuthModalMode = "login" | "register";
type SocialProvider = "google" | "github";

const COOL_SECONDS = 60;

export interface AuthModalProps {
  isOpen: boolean;
  mode: AuthModalMode;
  notice: string | null;
  redirectTo: string | null;
  routeState: string | null;
  onClose: () => void;
  onSwitchMode: (mode: AuthModalMode) => void;
}

export function AuthModal({
  isOpen,
  mode,
  notice,
  redirectTo,
  routeState,
  onClose,
  onSwitchMode,
}: AuthModalProps) {
  const router = useRouter();
  const { update: updateSession } = useSession();
  const uid = useId();
  const passwordInputRef = useRef<HTMLInputElement>(null);

  // Login states
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loginSubmitState, setLoginSubmitState] = useState<"idle" | "busy" | "ok">("idle");
  const [socialLoading, setSocialLoading] = useState<SocialProvider | null>(null);
  const [loginError, setLoginError] = useState("");
  const [loginSuccessBanner, setLoginSuccessBanner] = useState<string | null>(null);
  const [emailBad, setEmailBad] = useState(false);
  const [pwBad, setPwBad] = useState(false);
  const [shaking, setShaking] = useState(false);

  // Register states
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirm, setShowRegConfirm] = useState(false);
  const [interestTags, setInterestTags] = useState<string[]>([]);
  const [interestTagsLoaded, setInterestTagsLoaded] = useState(false);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [interestsToken, setInterestsToken] = useState("");
  const [regErrors, setRegErrors] = useState({
    name: "",
    email: "",
    password: "",
    confirm: "",
  });
  const [regLoading, setRegLoading] = useState(false);
  const [step1Btn, setStep1Btn] = useState<"idle" | "busy" | "ok">("idle");
  const [step3Btn, setStep3Btn] = useState<"idle" | "busy" | "ok">("idle");
  const [regMessage, setRegMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [countdown, setCountdown] = useState(0);

  const isLoginBusy = loginSubmitState !== "idle" || socialLoading !== null;
  const isRegBusy = regLoading || step1Btn !== "idle" || step3Btn !== "idle";
  const isBusy = mode === "login" ? isLoginBusy : isRegBusy;

  // Initialize remembered email when opening login modal
  useEffect(() => {
    if (!isOpen) return;
    const remembered = isRememberMeEnabled();
    const savedEmail = getRememberedEmail();
    if (remembered) {
      setRememberMe(true);
      if (savedEmail) {
        setLoginEmail((prev) => prev || savedEmail);
      }
    } else {
      setRememberMe(false);
    }
  }, [isOpen]);

  // Reset transient states when modal closes
  useEffect(() => {
    if (!isOpen) {
      setLoginPassword("");
      setShowLoginPassword(false);
      setLoginSubmitState("idle");
      setSocialLoading(null);
      setLoginError("");
      setLoginSuccessBanner(null);
      setEmailBad(false);
      setPwBad(false);
      setShaking(false);

      setStep(1);
      setRegPassword("");
      setRegConfirmPassword("");
      setShowRegPassword(false);
      setShowRegConfirm(false);
      setRegErrors({ name: "", email: "", password: "", confirm: "" });
      setRegLoading(false);
      setStep1Btn("idle");
      setStep3Btn("idle");
      setRegMessage(null);
      setCountdown(0);
    }
  }, [isOpen]);

  // Reset errors when switching modes
  useEffect(() => {
    if (!isOpen) return;
    setShaking(false);
    if (mode === "login") {
      setLoginError("");
      setEmailBad(false);
      setPwBad(false);
      setLoginSubmitState("idle");
      setSocialLoading(null);
    } else {
      setLoginSuccessBanner(null);
      setRegErrors({ name: "", email: "", password: "", confirm: "" });
      setRegMessage(null);
      setStep1Btn("idle");
      setStep3Btn("idle");
      setRegLoading(false);
    }
  }, [mode, isOpen]);

  // Lazily fetch interest tags when register mode opens
  useEffect(() => {
    if (!isOpen || mode !== "register" || interestTagsLoaded) return;
    let active = true;
    getInterestTagsAction()
      .then((res) => {
        if (!active) return;
        if (res.success && res.data) {
          setInterestTags(res.data.map((t: { name: string }) => t.name));
          setInterestTagsLoaded(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, mode, interestTagsLoaded]);

  // OTP resend countdown
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(
      () => setCountdown((prev) => (prev > 0 ? prev - 1 : 0)),
      1000
    );
    return () => clearInterval(timer);
  }, [countdown]);

  // Body scroll lock & Escape handler while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  const triggerShake = () => {
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  const handleCapsLock = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  // --- LOGIN HANDLERS ---
  const handleCredentialsLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginSubmitState !== "idle" || socialLoading) return;

    const trimmedEmail = loginEmail.trim();
    if (!trimmedEmail) {
      setEmailBad(true);
      setPwBad(false);
      setLoginError("Vui lòng nhập email của bạn.");
      triggerShake();
      return;
    }

    if (!loginPassword) {
      setEmailBad(false);
      setPwBad(true);
      setLoginError("Vui lòng nhập mật khẩu.");
      triggerShake();
      passwordInputRef.current?.focus();
      return;
    }

    setLoginSubmitState("busy");
    setLoginError("");
    setLoginSuccessBanner(null);
    setEmailBad(false);
    setPwBad(false);

    saveRememberMePreference(rememberMe, trimmedEmail);

    try {
      const res = await signIn("credentials", {
        email: trimmedEmail,
        password: loginPassword,
        redirect: false,
      });

      if (res?.error) {
        setLoginSubmitState("idle");
        setPwBad(true);
        if (res.error === "CredentialsSignin" || res.error === "Configuration") {
          setLoginError("Email hoặc mật khẩu không chính xác!");
        } else {
          setLoginError("Tài khoản của bạn đã bị khóa hoặc có lỗi khác: " + res.error);
        }
        triggerShake();
        passwordInputRef.current?.select();
      } else {
        setLoginSubmitState("ok");
        try {
          await updateSession();
        } catch {
          // ignore transient session sync error; router.refresh will sync
        }

        const reducedMotion =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.setTimeout(
          () => {
            if (routeState && typeof window !== "undefined") {
              try {
                sessionStorage.setItem("routeState", routeState);
              } catch {
                // ignore storage errors
              }
            }
            const currentFullPath =
              typeof window !== "undefined"
                ? `${window.location.pathname}${window.location.search}`
                : "";
            onClose();
            if (redirectTo && redirectTo !== currentFullPath) {
              router.push(redirectTo);
            }
            router.refresh();
          },
          reducedMotion ? 150 : 450
        );
      }
    } catch {
      setLoginSubmitState("idle");
      setPwBad(true);
      setLoginError("Lỗi hệ thống, vui lòng thử lại!");
      triggerShake();
    }
  };

  const handleSocialSignIn = async (provider: SocialProvider) => {
    if (loginSubmitState !== "idle" || socialLoading) return;
    setLoginError("");
    setLoginSuccessBanner(null);
    setEmailBad(false);
    setPwBad(false);
    setSocialLoading(provider);
    saveRememberMePreference(rememberMe);
    try {
      const fallbackUrl =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/dashboard";
      await signIn(provider, { callbackUrl: redirectTo || fallbackUrl });
    } catch {
      setSocialLoading(null);
      setLoginError("Không thể kết nối tới nhà cung cấp đăng nhập, vui lòng thử lại.");
      triggerShake();
    }
  };

  // --- REGISTER HANDLERS ---
  const validateRegisterForm = () => {
    let isValid = true;
    const newErrors = { name: "", email: "", password: "", confirm: "" };

    if (regName.trim().length < 2) {
      newErrors.name = "Họ tên phải có ít nhất 2 ký tự!";
      isValid = false;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(regEmail.trim())) {
      newErrors.email = "Định dạng email không hợp lệ!";
      isValid = false;
    }
    if (regPassword.length < 6) {
      newErrors.password = "Mật khẩu phải từ 6 ký tự trở lên!";
      isValid = false;
    }
    if (regPassword !== regConfirmPassword) {
      newErrors.confirm = "Mật khẩu nhập lại không khớp!";
      isValid = false;
    }

    setRegErrors(newErrors);
    return isValid;
  };

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (step === 1 && !validateRegisterForm()) {
      triggerShake();
      return;
    }
    if (regLoading) return;

    setRegLoading(true);
    if (step === 1) setStep1Btn("busy");
    setRegMessage(null);

    try {
      const res = await sendRegisterOtpAction(regEmail.trim());
      if (res.success) {
        if (step === 1) {
          setStep1Btn("ok");
          const reducedMotion =
            typeof window !== "undefined" &&
            window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.setTimeout(
            () => {
              setStep1Btn("idle");
              setRegMessage({
                type: "success",
                text: "Mã xác thực đã được gửi đến email của bạn!",
              });
              setStep(2);
              setCountdown(COOL_SECONDS);
            },
            reducedMotion ? 150 : 500
          );
        } else {
          setRegMessage({
            type: "success",
            text: "Mã xác thực mới đã được gửi đến email của bạn!",
          });
          setCountdown(COOL_SECONDS);
        }
      } else {
        setStep1Btn("idle");
        setRegMessage({ type: "error", text: res.error || "Lỗi gửi mã" });
        triggerShake();
      }
    } catch {
      setStep1Btn("idle");
      setRegMessage({
        type: "error",
        text: "Có lỗi hệ thống xảy ra, vui lòng thử lại!",
      });
      triggerShake();
    } finally {
      setRegLoading(false);
    }
  };

  const handleVerifyOtpCode = async (enteredCode: string): Promise<boolean> => {
    setRegLoading(true);
    setRegMessage(null);

    try {
      const res = await verifyOtpAndRegisterAction({
        email: regEmail.trim(),
        code: enteredCode,
        name: regName.trim(),
        password: regPassword,
      });

      if (res.success) {
        if ("interestsToken" in res && typeof res.interestsToken === "string") {
          setInterestsToken(res.interestsToken);
        }
        const reducedMotion =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.setTimeout(
          () => {
            setRegMessage({
              type: "success",
              text: "Tài khoản tạo thành công! Hãy chọn sở thích của bạn.",
            });
            setStep(3);
          },
          reducedMotion ? 200 : 850
        );
        return true;
      }

      setRegMessage({
        type: "error",
        text: res.error || "Mã OTP sai hoặc lỗi hệ thống!",
      });
      triggerShake();
      return false;
    } catch {
      setRegMessage({
        type: "error",
        text: "Có lỗi hệ thống xảy ra!",
      });
      triggerShake();
      return false;
    } finally {
      setRegLoading(false);
    }
  };

  const finishRegistrationToLogin = () => {
    const registeredEmail = regEmail.trim();
    if (registeredEmail) {
      setLoginEmail(registeredEmail);
    }
    setLoginPassword("");
    setLoginSuccessBanner("Tạo tài khoản thành công! Vui lòng đăng nhập để bắt đầu.");
    setStep(1);
    setRegMessage(null);
    setSelectedInterests([]);
    setInterestsToken("");
    setStep3Btn("idle");
    setRegLoading(false);
    onSwitchMode("login");
  };

  const handleSaveInterests = async () => {
    if (regLoading) return;
    setRegLoading(true);
    setStep3Btn("busy");
    setRegMessage(null);

    try {
      const res = await updateUserInterestsAction(
        regEmail.trim(),
        selectedInterests,
        interestsToken
      );
      if (res.success) {
        setStep3Btn("ok");
        setRegMessage({
          type: "success",
          text: "Thiết lập thành công! Đang chuyển sang đăng nhập...",
        });
        window.setTimeout(() => {
          finishRegistrationToLogin();
        }, 900);
      } else {
        setStep3Btn("idle");
        setRegMessage({
          type: "error",
          text: "Có lỗi khi lưu sở thích, vui lòng thử lại!",
        });
        setRegLoading(false);
      }
    } catch {
      setStep3Btn("idle");
      setRegMessage({
        type: "error",
        text: "Có lỗi khi lưu sở thích, vui lòng thử lại!",
      });
      setRegLoading(false);
    }
  };

  const toggleInterest = (tag: string) => {
    setSelectedInterests((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const ringOffset =
    countdown > 0 ? (62.8 * (1 - countdown / COOL_SECONDS)).toFixed(1) : "0";

  const emailId = `${uid}-email`;
  const passwordId = `${uid}-pw`;
  const errorId = `${uid}-err`;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 sm:p-6 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={mode === "login" ? "Đăng nhập" : "Đăng ký tài khoản"}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full relative my-auto animate-in zoom-in-95 duration-200 ${
          mode === "register" && step === 3 ? "max-w-2xl" : "max-w-md"
        }`}
      >
        <div className="auth-modal-glow-wrapper relative overflow-hidden isolate rounded-[2rem] p-[1.5px] shadow-2xl">
          <div
            className={`relative z-10 max-h-[90vh] overflow-y-auto overflow-x-hidden auth-modal-scrollbar ux u062 u405-dark bg-[#161b22] rounded-[calc(2rem-1.5px)] p-6 sm:p-8${
              shaking ? " shake" : ""
            }`}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget) setShaking(false);
            }}
          >
            {/* Close button */}
            <button
              type="button"
              onClick={() => {
                if (!isBusy) onClose();
              }}
              disabled={isBusy}
              aria-label="Đóng hộp thoại"
              className="absolute top-4 right-4 z-10 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Heading */}
            <div className="mb-6 text-center px-6">
              <h2 className="text-2xl font-black text-white mb-1.5">
                {mode === "login"
                  ? "Đăng nhập"
                  : step === 3
                    ? "Sở thích của bạn"
                    : "Tạo tài khoản"}
              </h2>
              <p className="text-sm text-slate-400 font-medium">
                {mode === "login"
                  ? "Chào mừng bạn quay trở lại Hub-EL"
                  : step === 3
                    ? "Chọn các chủ đề để AI đề xuất bài học phù hợp nhất."
                    : "Gia nhập nền tảng học tập thông minh ngay hôm nay."}
              </p>
            </div>

            {/* Contextual login notice banner */}
            {notice && !loginSuccessBanner && (mode === "login" || step === 1) && (
              <div className="mb-5 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs sm:text-sm font-medium">
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-blue-400" />
                <span className="leading-relaxed">{notice}</span>
              </div>
            )}

            {/* Post-registration success banner inside login view */}
            {mode === "login" && loginSuccessBanner && (
              <div className="mb-5 p-3.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 bg-green-500/10 border border-green-500/20 text-green-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{loginSuccessBanner}</span>
              </div>
            )}

            {/* ============================ */}
            {/* LOGIN VIEW                   */}
            {/* ============================ */}
            {mode === "login" && (
              <>
                <form onSubmit={handleCredentialsLogin} noValidate>
                  {/* Email */}
                  <div className={`u062-f${emailBad ? " bad" : ""}`}>
                    <label htmlFor={emailId}>Email</label>
                    <div className="u062-box">
                      <input
                        id={emailId}
                        type="email"
                        value={loginEmail}
                        onChange={(e) => {
                          setLoginEmail(e.target.value);
                          if (emailBad) setEmailBad(false);
                          if (loginError) setLoginError("");
                        }}
                        placeholder="Email"
                        autoComplete="username"
                        disabled={isLoginBusy}
                        aria-invalid={emailBad || undefined}
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div className={`u062-f u062-pw${pwBad ? " bad" : ""}`}>
                    <label htmlFor={passwordId}>Mật khẩu</label>
                    <span
                      className={`u062-caps${capsLockOn ? " on" : ""}`}
                      aria-live="polite"
                    >
                      Caps Lock đang bật
                    </span>
                    <div className="u062-box">
                      <input
                        ref={passwordInputRef}
                        id={passwordId}
                        type={showLoginPassword ? "text" : "password"}
                        value={loginPassword}
                        onChange={(e) => {
                          setLoginPassword(e.target.value);
                          if (pwBad) setPwBad(false);
                          if (loginError) setLoginError("");
                        }}
                        onKeyUp={handleCapsLock}
                        onKeyDown={handleCapsLock}
                        placeholder="Mật khẩu"
                        autoComplete="current-password"
                        disabled={isLoginBusy}
                        aria-describedby={loginError ? errorId : undefined}
                        aria-invalid={pwBad || undefined}
                      />
                      <button
                        type="button"
                        className="u062-eye"
                        aria-pressed={showLoginPassword}
                        aria-label={showLoginPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                        onClick={() => setShowLoginPassword((prev) => !prev)}
                        disabled={isLoginBusy}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <g className="u062-lid">
                            <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                            <circle cx="12" cy="12" r="3" />
                          </g>
                          <path className="u062-slash" d="M4 4l16 16" />
                        </svg>
                      </button>
                    </div>
                    <div className="u062-err">
                      <span id={errorId} role="alert">
                        {loginError}
                      </span>
                    </div>
                  </div>

                  {/* Remember Me & Forgot password */}
                  <div className="u062-row">
                    <label className="flex items-center gap-2 cursor-pointer group">
                      <div className="relative flex items-center justify-center w-4 h-4">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          disabled={isLoginBusy}
                          className="peer appearance-none w-4 h-4 border border-slate-600 rounded bg-[#0d1117] checked:bg-blue-600 checked:border-blue-600 transition-all cursor-pointer"
                        />
                        <svg
                          className="absolute w-3 h-3 text-white opacity-0 peer-checked:opacity-100 pointer-events-none transition-opacity"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </div>
                      <span className="text-sm font-medium text-slate-400 group-hover:text-slate-300 transition-colors select-none">
                        Ghi nhớ tôi
                      </span>
                    </label>

                    <Link
                      href="/forgot-password"
                      onClick={onClose}
                      className="text-sm font-bold text-blue-400 hover:text-blue-300 transition-colors"
                    >
                      Quên mật khẩu?
                    </Link>
                  </div>

                  {/* Submit button */}
                  <div className="u062-go-wrap">
                    <button
                      type="submit"
                      disabled={isLoginBusy}
                      className={`u062-go${
                        loginSubmitState === "busy"
                          ? " busy"
                          : loginSubmitState === "ok"
                            ? " ok"
                            : ""
                      }`}
                      aria-label={
                        loginSubmitState === "busy"
                          ? "Đang kiểm tra"
                          : loginSubmitState === "ok"
                            ? "Đăng nhập thành công"
                            : undefined
                      }
                    >
                      <span>ĐĂNG NHẬP</span>
                      <i aria-hidden="true" />
                      <svg viewBox="0 0 26 26" aria-hidden="true">
                        <path d="M6 13.5l4.5 4.5L20 8.5" />
                      </svg>
                    </button>
                  </div>
                </form>

                {/* Social sign-in */}
                <div className="u066-or">HOẶC TIẾP TỤC VỚI</div>

                <div className="u066-list">
                  <div
                    className={`u066-it${
                      socialLoading && socialLoading !== "google" ? " gone" : ""
                    }`}
                    style={{ "--i": 0 } as React.CSSProperties}
                  >
                    <div>
                      <button
                        type="button"
                        disabled={isLoginBusy}
                        tabIndex={socialLoading && socialLoading !== "google" ? -1 : 0}
                        aria-busy={socialLoading === "google" || undefined}
                        onClick={() => handleSocialSignIn("google")}
                        className={`u066-b${socialLoading === "google" ? " busy" : ""}`}
                        style={
                          {
                            "--bg": "#0d1117",
                            "--fg": "#e2e8f0",
                            "--bd": "inset 0 0 0 1px rgb(51 65 85)",
                          } as React.CSSProperties
                        }
                      >
                        <span className="u066-ic" aria-hidden="true">
                          <svg viewBox="0 0 24 24">
                            <path
                              d="M21.6 12.2c0-.7-.1-1.3-.2-1.9H12v3.7h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"
                              fill="#4285F4"
                            />
                            <path
                              d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"
                              fill="#34A853"
                            />
                            <path
                              d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1A10 10 0 0 0 2 12c0 1.6.4 3.1 1.1 4.6z"
                              fill="#FBBC05"
                            />
                            <path
                              d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z"
                              fill="#EA4335"
                            />
                          </svg>
                        </span>
                        <span className="u066-tx">Tiếp tục với Google</span>
                        <span className="u066-st" aria-hidden="true">
                          <i />
                        </span>
                      </button>
                    </div>
                  </div>

                  <div
                    className={`u066-it${
                      socialLoading && socialLoading !== "github" ? " gone" : ""
                    }`}
                    style={{ "--i": 1 } as React.CSSProperties}
                  >
                    <div>
                      <button
                        type="button"
                        disabled={isLoginBusy}
                        tabIndex={socialLoading && socialLoading !== "github" ? -1 : 0}
                        aria-busy={socialLoading === "github" || undefined}
                        onClick={() => handleSocialSignIn("github")}
                        className={`u066-b${socialLoading === "github" ? " busy" : ""}`}
                        style={
                          {
                            "--bg": "#0d1117",
                            "--fg": "#e2e8f0",
                            "--bd": "inset 0 0 0 1px rgb(51 65 85)",
                          } as React.CSSProperties
                        }
                      >
                        <span className="u066-ic" aria-hidden="true">
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <path
                              fillRule="evenodd"
                              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </span>
                        <span className="u066-tx">Tiếp tục với GitHub</span>
                        <span className="u066-st" aria-hidden="true">
                          <i />
                        </span>
                      </button>
                    </div>
                  </div>
                </div>

                {socialLoading && (
                  <p className="u066-msg" aria-live="polite">
                    Đang chuyển hướng đến {socialLoading === "google" ? "Google" : "GitHub"}…
                  </p>
                )}

                <p className="mt-6 text-center text-slate-400 text-sm font-medium">
                  Chưa có tài khoản?{" "}
                  <button
                    type="button"
                    onClick={() => onSwitchMode("register")}
                    className="text-blue-400 hover:text-blue-300 font-bold underline underline-offset-4 cursor-pointer"
                  >
                    Đăng ký ngay
                  </button>
                </p>
              </>
            )}

            {/* ============================ */}
            {/* REGISTER VIEW                */}
            {/* ============================ */}
            {mode === "register" && (
              <>
                {regMessage && (
                  <div
                    className={`mb-5 p-3.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 ${
                      regMessage.type === "success"
                        ? "bg-green-500/10 border border-green-500/20 text-green-400"
                        : "bg-red-500/10 border border-red-500/20 text-red-400"
                    }`}
                  >
                    {regMessage.type === "success" && (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                    <span>{regMessage.text}</span>
                  </div>
                )}

                {/* STEP 1: INFO */}
                {step === 1 && (
                  <form
                    onSubmit={handleSendOtp}
                    noValidate
                    className="animate-in fade-in slide-in-from-bottom-4 duration-300"
                  >
                    <div className={`u062-f${regErrors.name ? " bad" : ""}`}>
                      <label htmlFor={`${uid}-name`}>Họ và tên</label>
                      <div className="u062-box">
                        <input
                          id={`${uid}-name`}
                          type="text"
                          value={regName}
                          onChange={(e) => {
                            setRegName(e.target.value);
                            if (regErrors.name) setRegErrors({ ...regErrors, name: "" });
                          }}
                          placeholder="Nhập họ tên của bạn..."
                          disabled={regLoading}
                          aria-invalid={Boolean(regErrors.name) || undefined}
                        />
                      </div>
                      <div className="u062-err">
                        <span role="alert">{regErrors.name}</span>
                      </div>
                    </div>

                    <div className={`u062-f${regErrors.email ? " bad" : ""}`}>
                      <label htmlFor={`${uid}-reg-email`}>Email</label>
                      <div className="u062-box">
                        <input
                          id={`${uid}-reg-email`}
                          type="email"
                          value={regEmail}
                          onChange={(e) => {
                            setRegEmail(e.target.value);
                            if (regErrors.email) setRegErrors({ ...regErrors, email: "" });
                          }}
                          placeholder="abc@gmail.com"
                          autoComplete="email"
                          disabled={regLoading}
                          aria-invalid={Boolean(regErrors.email) || undefined}
                        />
                      </div>
                      <div className="u062-err">
                        <span role="alert">{regErrors.email}</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className={`u062-f u062-pw${regErrors.password ? " bad" : ""}`}>
                        <label htmlFor={`${uid}-reg-pw`}>Mật khẩu</label>
                        <span
                          className={`u062-caps${capsLockOn ? " on" : ""}`}
                          aria-live="polite"
                        >
                          Caps Lock
                        </span>
                        <div className="u062-box">
                          <input
                            id={`${uid}-reg-pw`}
                            type={showRegPassword ? "text" : "password"}
                            value={regPassword}
                            onChange={(e) => {
                              setRegPassword(e.target.value);
                              if (regErrors.password)
                                setRegErrors({ ...regErrors, password: "" });
                            }}
                            onKeyUp={handleCapsLock}
                            onKeyDown={handleCapsLock}
                            placeholder="••••••••"
                            autoComplete="new-password"
                            disabled={regLoading}
                            aria-invalid={Boolean(regErrors.password) || undefined}
                          />
                          <button
                            type="button"
                            className="u062-eye"
                            aria-pressed={showRegPassword}
                            aria-label={showRegPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                            onClick={() => setShowRegPassword((prev) => !prev)}
                            disabled={regLoading}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <g className="u062-lid">
                                <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                                <circle cx="12" cy="12" r="3" />
                              </g>
                              <path className="u062-slash" d="M4 4l16 16" />
                            </svg>
                          </button>
                        </div>
                        <div className="u062-err">
                          <span role="alert">{regErrors.password}</span>
                        </div>
                      </div>

                      <div className={`u062-f u062-pw${regErrors.confirm ? " bad" : ""}`}>
                        <label htmlFor={`${uid}-reg-confirm`}>Nhập lại</label>
                        <div className="u062-box">
                          <input
                            id={`${uid}-reg-confirm`}
                            type={showRegConfirm ? "text" : "password"}
                            value={regConfirmPassword}
                            onChange={(e) => {
                              setRegConfirmPassword(e.target.value);
                              if (regErrors.confirm)
                                setRegErrors({ ...regErrors, confirm: "" });
                            }}
                            onKeyUp={handleCapsLock}
                            onKeyDown={handleCapsLock}
                            placeholder="••••••••"
                            autoComplete="new-password"
                            disabled={regLoading}
                            aria-invalid={Boolean(regErrors.confirm) || undefined}
                          />
                          <button
                            type="button"
                            className="u062-eye"
                            aria-pressed={showRegConfirm}
                            aria-label={showRegConfirm ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                            onClick={() => setShowRegConfirm((prev) => !prev)}
                            disabled={regLoading}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <g className="u062-lid">
                                <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
                                <circle cx="12" cy="12" r="3" />
                              </g>
                              <path className="u062-slash" d="M4 4l16 16" />
                            </svg>
                          </button>
                        </div>
                        <div className="u062-err">
                          <span role="alert">{regErrors.confirm}</span>
                        </div>
                      </div>
                    </div>

                    <div className="u062-go-wrap mt-4">
                      <button
                        type="submit"
                        disabled={regLoading || step1Btn !== "idle"}
                        className={`u062-go${
                          step1Btn === "busy"
                            ? " busy"
                            : step1Btn === "ok"
                              ? " ok"
                              : ""
                        }`}
                      >
                        <span>NHẬN MÃ XÁC THỰC</span>
                        <i aria-hidden="true" />
                        <svg viewBox="0 0 26 26" aria-hidden="true">
                          <path d="M6 13.5l4.5 4.5L20 8.5" />
                        </svg>
                      </button>
                    </div>
                  </form>
                )}

                {/* STEP 2: OTP */}
                {step === 2 && (
                  <div className="u405 is-sent space-y-6 animate-in slide-in-from-right duration-300">
                    <div className="u405-env-wrap">
                      <svg
                        className="u405-env"
                        viewBox="0 0 72 60"
                        aria-hidden="true"
                      >
                        <rect
                          className="bk"
                          x="6"
                          y="16"
                          width="60"
                          height="40"
                          rx="6"
                        />
                        <g className="letter">
                          <rect
                            className="lt"
                            x="14"
                            y="6"
                            width="44"
                            height="34"
                            rx="4"
                          />
                          <path
                            className="ln"
                            d="M21 15h22M21 21h30M21 27h18"
                          />
                        </g>
                        <path
                          className="fr"
                          d="M6 22v28a6 6 0 0 0 6 6h48a6 6 0 0 0 6-6V22L38.6 40.6a4.5 4.5 0 0 1-5.2 0z"
                        />
                        <path
                          className="fl"
                          d="M8 17.5c-1.2-.9-.6-1.5.9-1.5h54.2c1.5 0 2.1.6.9 1.5L38.4 37a4 4 0 0 1-4.8 0z"
                        />
                      </svg>

                      <span className="u405-to mt-2">
                        <span className="font-medium text-blue-400">{regEmail}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setStep(1);
                            setRegMessage(null);
                          }}
                          className="u405-chg"
                        >
                          Đổi email
                        </button>
                      </span>
                    </div>

                    <VerificationCodeInput
                      onVerify={handleVerifyOtpCode}
                      disabled={regLoading}
                    />

                    <div className="flex justify-center">
                      <button
                        type="button"
                        disabled={countdown > 0 || regLoading}
                        onClick={() => handleSendOtp()}
                        className={`u405-re ${countdown <= 0 ? "is-ready" : ""}`}
                      >
                        <span className="u405-ring" aria-hidden="true">
                          <svg viewBox="0 0 26 26">
                            <circle className="tr" cx="13" cy="13" r="10" />
                            <circle
                              className="pr"
                              cx="13"
                              cy="13"
                              r="10"
                              style={{ strokeDashoffset: ringOffset }}
                            />
                          </svg>
                          <em>{countdown > 0 ? countdown : ""}</em>
                          <i />
                        </span>
                        <span>
                          {countdown > 0
                            ? `Gửi lại sau ${countdown}s`
                            : "Gửi lại mã xác thực"}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 3: INTERESTS */}
                {step === 3 && (
                  <div className="animate-in slide-in-from-bottom-6 fade-in duration-300">
                    <div className="flex flex-wrap gap-2.5 justify-center max-h-[340px] overflow-y-auto pr-2 auth-modal-scrollbar">
                      {interestTags.map((tag) => {
                        const isSelected = selectedInterests.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleInterest(tag)}
                            className={`px-4 py-2 rounded-full border text-sm font-bold transition-all duration-300 active:scale-95 ${
                              isSelected
                                ? "scale-[1.03] bg-blue-500/20 border-blue-500 text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.3)]"
                                : "bg-[#0d1117] border-slate-700 text-slate-400 hover:bg-slate-800 hover:border-slate-500 hover:text-white"
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                      {interestTags.length === 0 && (
                        <p className="text-slate-500 italic text-sm">
                          Đang tải danh sách sở thích...
                        </p>
                      )}
                    </div>

                    <div className="mt-8 flex flex-col-reverse sm:flex-row gap-3 pt-5 border-t border-slate-700">
                      <button
                        type="button"
                        onClick={finishRegistrationToLogin}
                        disabled={regLoading}
                        className="flex-1 py-3 bg-[#0d1117] hover:bg-slate-800 border border-slate-700 text-slate-300 rounded-2xl font-bold transition-all active:scale-95 cursor-pointer"
                      >
                        Bỏ qua
                      </button>
                      <div className="flex-1 u062-go-wrap">
                        <button
                          type="button"
                          onClick={handleSaveInterests}
                          disabled={regLoading || selectedInterests.length === 0}
                          className={`u062-go disabled:opacity-50${
                            step3Btn === "busy"
                              ? " busy"
                              : step3Btn === "ok"
                                ? " ok"
                                : ""
                          }`}
                        >
                          <span className="inline-flex items-center justify-center gap-2">
                            <Sparkles className="w-4 h-4" />
                            Bắt đầu ({selectedInterests.length})
                          </span>
                          <i aria-hidden="true" />
                          <svg viewBox="0 0 26 26" aria-hidden="true">
                            <path d="M6 13.5l4.5 4.5L20 8.5" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {step === 1 && (
                  <div className="mt-6 text-center text-slate-400 text-sm font-medium">
                    Đã có tài khoản?{" "}
                    <button
                      type="button"
                      onClick={() => onSwitchMode("login")}
                      className="text-blue-400 hover:text-blue-300 font-bold underline underline-offset-4 cursor-pointer"
                    >
                      Đăng nhập
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <style jsx global>{`
        .auth-modal-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .auth-modal-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .auth-modal-scrollbar::-webkit-scrollbar-thumb {
          background: #334155;
          border-radius: 10px;
        }
        .auth-modal-scrollbar::-webkit-scrollbar-thumb:hover {
          background: #475569;
        }
        .auth-modal-glow-wrapper::before {
          content: "";
          position: absolute;
          top: 50%;
          left: 50%;
          width: max(220%, 900px);
          aspect-ratio: 1 / 1;
          background: conic-gradient(
            from 0deg,
            transparent 0%,
            transparent 40%,
            #3b82f6 50%,
            #a855f7 60%,
            transparent 100%
          );
          transform: translate(-50%, -50%) rotate(0deg);
          animation: auth-modal-spin-glow 4s linear infinite;
          pointer-events: none;
          will-change: transform;
        }
        @keyframes auth-modal-spin-glow {
          0% {
            transform: translate(-50%, -50%) rotate(0deg);
          }
          100% {
            transform: translate(-50%, -50%) rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}
