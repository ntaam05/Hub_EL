import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  buildRedisKey,
  getRedisClient,
  isInsecureLocalNoRedisBypassEnabled,
} from "@/lib/redis";

export interface RateLimitPolicy {
  namespace: string;
  limit: number;
  windowMs: number;
  message: string;
  allowLocalDevMemoryFallback?: boolean;
}

export const RATE_LIMIT_POLICIES = {
  AUTH_LOGIN: {
    namespace: "auth:login",
    limit: 10,
    windowMs: 15 * 60 * 1000,
    message: "Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau ít phút.",
  },
  AUTH_REGISTER: {
    namespace: "auth:register",
    limit: 5,
    windowMs: 15 * 60 * 1000,
    message: "Quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau ít phút.",
  },
  OTP_ISSUE: {
    namespace: "auth:otp:issue",
    limit: 5,
    windowMs: 15 * 60 * 1000,
    message: "Quá nhiều yêu cầu gửi mã OTP. Vui lòng thử lại sau ít phút.",
  },
  OTP_VERIFY: {
    namespace: "auth:otp:verify",
    limit: 10,
    windowMs: 15 * 60 * 1000,
    message: "Quá nhiều lần kiểm tra mã OTP. Vui lòng thử lại sau ít phút.",
  },
  PASSWORD_RESET: {
    namespace: "auth:password:reset",
    limit: 5,
    windowMs: 15 * 60 * 1000,
    message: "Quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau ít phút.",
  },
  AUTH_REFRESH: {
    namespace: "auth:refresh",
    limit: 30,
    windowMs: 5 * 60 * 1000,
    message: "Quá nhiều yêu cầu làm mới phiên. Vui lòng thử lại sau.",
  },
  CHAT_UPLOAD: {
    namespace: "chat:upload",
    limit: 20,
    windowMs: 5 * 60 * 1000,
    message: "Bạn gửi ảnh quá nhanh. Vui lòng chờ ít phút rồi thử lại.",
  },
  PRONUNCIATION_ASSESS: {
    namespace: "vocabulary:pronunciation:assess",
    limit: 20,
    windowMs: 5 * 60 * 1000,
    message: "Bạn gửi yêu cầu chấm phát âm quá nhanh. Vui lòng chờ ít phút rồi thử lại.",
    allowLocalDevMemoryFallback: true,
  },
  PRONUNCIATION_REFERENCE: {
    namespace: "vocabulary:pronunciation:reference",
    limit: 60,
    windowMs: 5 * 60 * 1000,
    message: "Bạn yêu cầu nghe phát âm mẫu quá nhanh. Vui lòng thử lại sau.",
    allowLocalDevMemoryFallback: true,
  },
} as const satisfies Record<string, RateLimitPolicy>;

export type RateLimitPolicyKey = keyof typeof RATE_LIMIT_POLICIES;

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  statusCode: 200 | 429 | 503;
  code?: "RATE_LIMIT_EXCEEDED" | "RATE_LIMIT_UNAVAILABLE";
  message?: string;
}

function hashIdentifier(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
}

export function getClientIpFromRequest(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

const LOCAL_DEV_RATE_LIMIT_MAX_ENTRIES = 5000;

interface LocalDevRateLimitEntry {
  count: number;
  expiresAt: number;
}

const globalForRateLimit = globalThis as unknown as {
  __hubelLocalDevRateLimitStore?: Map<string, LocalDevRateLimitEntry>;
  __hubelLocalDevRateLimitWarnedNamespaces?: Set<string>;
};

function getLocalDevRateLimitStore(): Map<string, LocalDevRateLimitEntry> {
  if (!globalForRateLimit.__hubelLocalDevRateLimitStore) {
    globalForRateLimit.__hubelLocalDevRateLimitStore = new Map();
  }
  return globalForRateLimit.__hubelLocalDevRateLimitStore;
}

function getLocalDevWarnedNamespaces(): Set<string> {
  if (!globalForRateLimit.__hubelLocalDevRateLimitWarnedNamespaces) {
    globalForRateLimit.__hubelLocalDevRateLimitWarnedNamespaces = new Set();
  }
  return globalForRateLimit.__hubelLocalDevRateLimitWarnedNamespaces;
}

export function clearLocalDevRateLimitStoreForTesting(): void {
  globalForRateLimit.__hubelLocalDevRateLimitStore?.clear();
  globalForRateLimit.__hubelLocalDevRateLimitWarnedNamespaces?.clear();
}

function pruneLocalDevRateLimitStore(
  store: Map<string, LocalDevRateLimitEntry>,
  now: number
): void {
  for (const [entryKey, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(entryKey);
    }
  }
  while (store.size > LOCAL_DEV_RATE_LIMIT_MAX_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }
}

function checkLocalDevMemoryRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  limitMessage?: string
): RateLimitCheckResult {
  const now = Date.now();
  const safeWindowMs = Math.max(1000, windowMs);
  const store = getLocalDevRateLimitStore();
  pruneLocalDevRateLimitStore(store, now);

  const existing = store.get(key);
  let count: number;
  let expiresAt: number;

  if (!existing || existing.expiresAt <= now) {
    count = 1;
    expiresAt = now + safeWindowMs;
    store.set(key, { count, expiresAt });
  } else {
    count = existing.count + 1;
    expiresAt = existing.expiresAt;
    store.set(key, { count, expiresAt });
  }

  const retryAfterSeconds = Math.max(1, Math.ceil((expiresAt - now) / 1000));
  if (count > limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      statusCode: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message:
        limitMessage ||
        "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
    };
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - count),
    retryAfterSeconds,
    statusCode: 200,
  };
}

export async function checkDistributedRateLimit(options: {
  namespace: string;
  identifier: string;
  limit: number;
  windowMs: number;
  limitMessage?: string;
  allowLocalDevMemoryFallback?: boolean;
}): Promise<RateLimitCheckResult> {
  const redis = getRedisClient();
  const key = buildRedisKey("rl", options.namespace, hashIdentifier(options.identifier));

  const canUseLocalDevFallback =
    process.env.NODE_ENV !== "production" &&
    options.allowLocalDevMemoryFallback === true &&
    !redis.isConfigured &&
    redis.mode === "unconfigured";

  if (canUseLocalDevFallback) {
    const warned = getLocalDevWarnedNamespaces();
    if (!warned.has(options.namespace)) {
      warned.add(options.namespace);
      console.warn(
        `[RateLimit] Redis chưa được cấu hình ở môi trường local dev; kích hoạt in-process rate limit (${options.limit} req/${Math.round(options.windowMs / 1000)}s) cho namespace=${options.namespace}.`
      );
    }
    return checkLocalDevMemoryRateLimit(
      key,
      options.limit,
      options.windowMs,
      options.limitMessage
    );
  }

  try {
    const { count, ttlMs } = await redis.incrWithWindow(key, options.windowMs);
    const retryAfterSeconds = Math.max(1, Math.ceil(ttlMs / 1000));

    if (count > options.limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        statusCode: 429,
        code: "RATE_LIMIT_EXCEEDED",
        message:
          options.limitMessage ||
          "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, options.limit - count),
      retryAfterSeconds,
      statusCode: 200,
    };
  } catch (err: unknown) {
    if (isInsecureLocalNoRedisBypassEnabled()) {
      console.warn(
        `[RateLimit] ALLOW_INSECURE_LOCAL_NO_REDIS=true (non-prod bypass) namespace=${options.namespace}:`,
        err instanceof Error ? err.message : String(err)
      );
      return {
        allowed: true,
        remaining: options.limit,
        retryAfterSeconds: 0,
        statusCode: 200,
      };
    }

    console.error(
      `[RateLimit] Fail-closed HTTP 503 namespace=${options.namespace} redisMode=${redis.mode}:`,
      err instanceof Error ? err.message : String(err)
    );

    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 30,
      statusCode: 503,
      code: "RATE_LIMIT_UNAVAILABLE",
      message: "Dịch vụ kiểm soát truy cập tạm thời không khả dụng. Vui lòng thử lại sau.",
    };
  }
}

export async function enforceApiRateLimit(
  req: Request,
  policyKey: RateLimitPolicyKey,
  extraIdentifier?: string
): Promise<NextResponse | null> {
  const policy = RATE_LIMIT_POLICIES[policyKey];
  const ip = getClientIpFromRequest(req);
  const normalizedExtra = extraIdentifier?.trim().toLowerCase() || "";
  const identifier = normalizedExtra ? `${ip}:${normalizedExtra}` : ip;

  const result = await checkDistributedRateLimit({
    namespace: policy.namespace,
    identifier,
    limit: policy.limit,
    windowMs: policy.windowMs,
    limitMessage: policy.message,
    allowLocalDevMemoryFallback:
      "allowLocalDevMemoryFallback" in policy
        ? Boolean(policy.allowLocalDevMemoryFallback)
        : false,
  });

  if (result.allowed) {
    return null;
  }

  return NextResponse.json(
    {
      success: false,
      error: {
        code: result.code || "RATE_LIMIT_EXCEEDED",
        message: result.message || policy.message,
        retryAfterSeconds: result.retryAfterSeconds,
      },
    },
    {
      status: result.statusCode,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
      },
    }
  );
}
