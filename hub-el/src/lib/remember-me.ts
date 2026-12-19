const REMEMBER_ME_KEY = "hubel_remember_me";
const REMEMBERED_EMAIL_KEY = "hubel_remembered_email";
const ACTIVE_TAB_SESSION_KEY = "hubel_active_session";

export function isRememberMeEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(REMEMBER_ME_KEY) === "true";
  } catch {
    return false;
  }
}

export function getRememberedEmail(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || "";
  } catch {
    return "";
  }
}

export function hasActiveTabSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(ACTIVE_TAB_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function markActiveTabSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, "1");
  } catch {
    // Ignore storage errors in private mode
  }
}

export function clearActiveTabSession(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(ACTIVE_TAB_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function saveRememberMePreference(rememberMe: boolean, email?: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REMEMBER_ME_KEY, rememberMe ? "true" : "false");
    window.sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, "1");
    if (rememberMe && email && email.trim()) {
      window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
    } else if (!rememberMe) {
      window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function shouldAutoRestoreSession(): boolean {
  return isRememberMeEnabled() || hasActiveTabSession();
}
