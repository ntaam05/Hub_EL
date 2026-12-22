// src/services/store.service.ts
import { prisma } from "@/lib/prisma";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import crypto from "crypto";
import { getMaxEnergy } from "@/lib/leveling";

export const EXCHANGE_RULES: Record<
  string,
  {
    name: string;
    costField: "premiumCoins" | "freeCoins";
    cost: number;
    rewardField: "aiTokens" | "freeCoins";
    reward: number;
    errorMsg: string;
  }
> = {
  GEM_TO_ENERGY: {
    name: "Đổi Ngọc sang Năng lượng AI",
    costField: "premiumCoins",
    cost: 50,
    rewardField: "aiTokens",
    reward: 50,
    errorMsg: "Không đủ Ngọc (Cần 50 Ngọc)",
  },
  GEM_TO_COIN: {
    name: "Đổi Ngọc sang Xu Gacha",
    costField: "premiumCoins",
    cost: 100,
    rewardField: "freeCoins",
    reward: 1000,
    errorMsg: "Không đủ Ngọc (Cần 100 Ngọc)",
  },
  COIN_TO_ENERGY: {
    name: "Đổi Xu sang Năng lượng AI",
    costField: "freeCoins",
    cost: 200,
    rewardField: "aiTokens",
    reward: 10,
    errorMsg: "Không đủ Xu (Cần 200 Xu)",
  },
};

export const VIP_PLANS = [
  {
    id: "VIP_1M",
    name: "Gói 1 Tháng",
    days: 30,
    amount: 49000,
    features: [
      "Năng lượng tối đa +50",
      "Giảm 30% phí tạo AI Quiz",
      "Tốc độ nhận XP & Xu +20%",
      "Bụi sao nhận được +20%",
      "1 Lượt quay Gacha Free/ngày",
      "Khung Chat Vàng & Tag PRO",
    ],
  },
  {
    id: "VIP_6M",
    name: "Gói 6 Tháng",
    days: 180,
    amount: 249000,
    features: [
      "Tiết kiệm 15%",
      "Tất cả đặc quyền VIP",
      "Tặng 2 thẻ đóng băng chuỗi",
    ],
  },
  {
    id: "VIP_12M",
    name: "Gói 1 Năm",
    days: 365,
    amount: 399000,
    features: [
      "Tiết kiệm 32%",
      "Tất cả đặc quyền VIP",
      "Tặng 5 thẻ đóng băng chuỗi",
    ],
  },
];

export const COIN_PACKAGES = [
  { id: "COIN_20K", name: "Túi Ngọc Nhỏ", amount: 20000, coins: 200 },
  { id: "COIN_50K", name: "Túi Ngọc Vừa", amount: 50000, coins: 525 },
  { id: "COIN_100K", name: "Rương Ngọc", amount: 100000, coins: 1100 },
  { id: "COIN_200K", name: "Kho Ngọc", amount: 200000, coins: 2300 },
  { id: "COIN_500K", name: "Đại Kho Ngọc", amount: 500000, coins: 6000 },
];

export const VIP_DAYS_MAP: Record<number, number> = {
  49000: 30,
  249000: 180,
  399000: 365,
};

export const COINS_MAP: Record<number, number> = {
  20000: 200,
  50000: 525,
  100000: 1100,
  200000: 2300,
  500000: 6000,
};

export async function getStoreCatalogService(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        freeCoins: true,
        aiTokens: true,
        premiumCoins: true,
        stardust: true,
        isPro: true,
        premiumExpiresAt: true,
        level: true,
      },
    });

    if (!user) {
      return { success: false, error: "Người dùng không tồn tại." };
    }

    const maxEnergy = getMaxEnergy(user.level, user.isPro);

    return {
      success: true,
      data: {
        balance: {
          freeCoins: user.freeCoins,
          aiTokens: user.aiTokens,
          premiumCoins: user.premiumCoins,
          stardust: user.stardust,
          isPro: user.isPro,
          level: user.level,
          maxEnergy,
          premiumExpiresAt: user.premiumExpiresAt,
        },
        exchangeRules: Object.entries(EXCHANGE_RULES).map(([key, val]) => ({
          type: key,
          name: val.name,
          costField: val.costField,
          cost: val.cost,
          rewardField: val.rewardField,
          reward: val.reward,
        })),
        vipPlans: VIP_PLANS,
        coinPackages: COIN_PACKAGES,
      },
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Lỗi tải kho hàng." };
  }
}

// In-memory idempotency cache for transactions (prevents duplicate charges on network retries)
const idempotencyCache = new Map<string, { timestamp: number; result: any }>();

function cleanupIdempotencyCache() {
  const now = Date.now();
  for (const [key, value] of idempotencyCache.entries()) {
    if (now - value.timestamp > 5 * 60 * 1000) {
      idempotencyCache.delete(key);
    }
  }
}

export async function exchangeResourcesService(
  userId: string,
  type: string,
  idempotencyKey?: string
) {
  try {
    if (!userId) return { success: false, error: "Chưa đăng nhập." };

    cleanupIdempotencyCache();

    // Check idempotency key if provided by client
    if (idempotencyKey) {
      const cacheKey = `${userId}:${idempotencyKey}`;
      const cached = idempotencyCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 60 * 1000) {
        return cached.result;
      }
    }

    const rule = EXCHANGE_RULES[type];
    if (!rule) {
      return { success: false, error: "Loại giao dịch không hợp lệ." };
    }

    const result = await prisma.$transaction(async (tx) => {
      // ATOMIC UPDATE: Check balance and decrement in a single statement with row lock
      const updateResult = await tx.user.updateMany({
        where: {
          id: userId,
          [rule.costField]: { gte: rule.cost },
        },
        data: {
          [rule.costField]: { decrement: rule.cost },
          [rule.rewardField]: { increment: rule.reward },
        },
      });

      if (updateResult.count === 0) {
        return { success: false, error: rule.errorMsg };
      }

      const updatedUser = await tx.user.findUnique({
        where: { id: userId },
        select: {
          freeCoins: true,
          aiTokens: true,
          premiumCoins: true,
        },
      });

      // Strict atomicity: coin transaction log MUST be recorded, or transaction rolls back
      await tx.coinTransaction.create({
        data: {
          userId,
          amount: -rule.cost,
          currencyType: rule.costField === "premiumCoins" ? "PREMIUM" : "FREE",
          reason: `Đổi ${rule.name}`,
        },
      });

      return {
        success: true,
        message: "Giao dịch thành công!",
        data: {
          type,
          costField: rule.costField,
          cost: rule.cost,
          rewardField: rule.rewardField,
          reward: rule.reward,
          updatedBalances: updatedUser,
        },
      };
    });

    if (idempotencyKey && result.success) {
      idempotencyCache.set(`${userId}:${idempotencyKey}`, {
        timestamp: Date.now(),
        result,
      });
    }

    if (result.success && result.data) {
      const label =
        result.data.rewardField === "aiTokens"
          ? `+${result.data.reward} Năng lượng`
          : result.data.rewardField === "freeCoins"
            ? `+${result.data.reward} Xu Gacha`
            : result.data.rewardField === "streakFreezes"
              ? `+${result.data.reward} Băng bảo vệ chuỗi`
              : `+${result.data.reward} vật phẩm`;
      await createNotificationSafely({
        userId,
        category: NOTIFICATION_CATEGORY.STORE,
        type: "STORE_EXCHANGE",
        title: `Đổi vật phẩm thành công (${label})`,
        message: result.message || `Bạn vừa đổi thành công ${label} tại Cửa hàng.`,
        actionUrl: "/store",
        metadata: { rewardField: result.data.rewardField, reward: result.data.reward },
      });
    }

    return result;
  } catch (error: any) {
    return { success: false, error: error.message || "Lỗi hệ thống khi giao dịch." };
  }
}

interface MoMoRuntimeConfig {
  partnerCode: string;
  accessKey: string;
  secretKey: string;
  domain: string;
  createEndpoint: string;
  queryEndpoint: string;
}

const SANDBOX_TEST_KEYS = new Set([
  "MOMO",
  "MOMOIQA420180417",
  "F8BBA842ECF85",
  "SvDmj2cOTYZmQQ3H",
  "K951B6PE1waDMi640xX08PD3vg6EkVlz",
  "PPuDXq1KowPT1ftR8DvlQTHhC03aul17",
]);

function getMoMoConfig():
  | { ok: true; config: MoMoRuntimeConfig }
  | { ok: false; error: string } {
  const isProd = process.env.NODE_ENV === "production";
  const partnerCode = (process.env.MOMO_PARTNER_CODE || "").trim();
  const accessKey = (process.env.MOMO_ACCESS_KEY || "").trim();
  const secretKey = (process.env.MOMO_SECRET_KEY || "").trim();

  const domain = (
    process.env.APP_URL ||
    process.env.NEXTAUTH_URL ||
    (isProd ? "" : "http://localhost:3000")
  )
    .trim()
    .replace(/\/+$/, "");

  const createEndpoint = (
    process.env.MOMO_ENDPOINT ||
    (isProd ? "" : "https://test-payment.momo.vn/v2/gateway/api/create")
  ).trim();

  const queryEndpoint = (
    process.env.MOMO_QUERY_ENDPOINT ||
    (isProd ? "" : "https://test-payment.momo.vn/v2/gateway/api/query")
  ).trim();

  if (
    !partnerCode ||
    !accessKey ||
    !secretKey ||
    !domain ||
    !createEndpoint ||
    !queryEndpoint
  ) {
    return {
      ok: false,
      error: "Cấu hình cổng thanh toán MoMo chưa sẵn sàng.",
    };
  }

  if (isProd) {
    const usesSandboxKey =
      SANDBOX_TEST_KEYS.has(partnerCode) ||
      SANDBOX_TEST_KEYS.has(accessKey) ||
      SANDBOX_TEST_KEYS.has(secretKey);
    const usesLocalDomain =
      domain.includes("localhost") || domain.includes("127.0.0.1");
    const usesSandboxEndpoint =
      createEndpoint.includes("test-payment.momo.vn") ||
      queryEndpoint.includes("test-payment.momo.vn");

    if (usesSandboxKey || usesLocalDomain || usesSandboxEndpoint) {
      return {
        ok: false,
        error: "Không cho phép sử dụng cấu hình MoMo Sandbox trong môi trường Production.",
      };
    }
  }

  return {
    ok: true,
    config: {
      partnerCode,
      accessKey,
      secretKey,
      domain,
      createEndpoint,
      queryEndpoint,
    },
  };
}

function validateRedirectUrl(
  redirectUrl: string | undefined,
  domain: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (!redirectUrl || !redirectUrl.trim()) {
    return { ok: true, value: `${domain}/store?status=success` };
  }

  const trimmed = redirectUrl.trim();
  if (
    trimmed === "hubel://payment-callback" ||
    trimmed.startsWith("hubel://payment-callback?") ||
    trimmed.startsWith("hubel://payment-callback/")
  ) {
    return { ok: true, value: trimmed };
  }

  try {
    const allowedOrigin = new URL(domain).origin;
    const parsed = new URL(trimmed);
    if (parsed.origin === allowedOrigin) {
      return { ok: true, value: parsed.toString() };
    }
  } catch {
    // Fall through to rejection below
  }

  return { ok: false, error: "Đường dẫn chuyển hướng (redirectUrl) không hợp lệ." };
}

function isMoMoPendingCode(resultCode: number): boolean {
  return (
    resultCode === -1 ||
    resultCode === 1000 ||
    resultCode === 7000 ||
    resultCode === 7002 ||
    resultCode === 9000
  );
}

async function fetchUserUpdatedBalances(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      isPro: true,
      premiumExpiresAt: true,
      streakFreezes: true,
      premiumCoins: true,
    },
  });
}

export interface MoMoOrderCheckData {
  orderCode: string;
  status: string;
  amount: number;
  type: string;
  fulfilledNow: boolean;
  coinsAdded?: number;
  updatedBalances?: {
    isPro?: boolean;
    premiumExpiresAt?: Date | null;
    streakFreezes?: number;
    premiumCoins?: number;
  };
}

export type MoMoOrderCheckResult =
  | {
      success: true;
      status?: number;
      fulfilledNow: boolean;
      message: string;
      data: MoMoOrderCheckData;
      error?: undefined;
    }
  | {
      success: false;
      status?: number;
      fulfilledNow: false;
      error: string;
      message?: undefined;
      data?: MoMoOrderCheckData;
    };

async function claimAndFulfillOrder(
  order: {
    id: number;
    orderCode: string;
    userId: string;
    amount: number;
    type: string;
  },
  momoTransId?: string
): Promise<MoMoOrderCheckResult> {
  const numericAmount = Number(order.amount);

  if (order.type === "VIP") {
    if (!VIP_DAYS_MAP[numericAmount]) {
      return {
        success: false,
        status: 400,
        fulfilledNow: false,
        error: "Số tiền gói VIP trên đơn hàng không hợp lệ.",
      };
    }
  } else if (order.type === "COIN") {
    if (!COINS_MAP[numericAmount]) {
      return {
        success: false,
        status: 400,
        fulfilledNow: false,
        error: "Số tiền gói Ngọc trên đơn hàng không hợp lệ.",
      };
    }
  } else {
    return {
      success: false,
      status: 400,
      fulfilledNow: false,
      error: "Loại đơn hàng không được hỗ trợ.",
    };
  }

  const txResult: MoMoOrderCheckResult = await prisma.$transaction(async (tx) => {
    const claim = await tx.order.updateMany({
      where: { id: order.id, status: "PENDING" },
      data: {
        status: "SUCCESS",
        ...(momoTransId ? { momoTransId } : {}),
      },
    });

    if (claim.count === 0) {
      const latestOrder = await tx.order.findUnique({
        where: { id: order.id },
      });

      if (!latestOrder) {
        return {
          success: false,
          status: 404,
          fulfilledNow: false,
          error: "Đơn hàng không tồn tại.",
        };
      }

      if (latestOrder.status === "SUCCESS") {
        const currentBalances = await tx.user.findUnique({
          where: { id: latestOrder.userId },
          select: {
            isPro: true,
            premiumExpiresAt: true,
            streakFreezes: true,
            premiumCoins: true,
          },
        });

        return {
          success: true,
          status: 200,
          fulfilledNow: false,
          message: "Đơn hàng đã được thanh toán thành công trước đó.",
          data: {
            orderCode: latestOrder.orderCode,
            status: "SUCCESS",
            amount: latestOrder.amount,
            type: latestOrder.type,
            fulfilledNow: false,
            updatedBalances: currentBalances ?? {},
          },
        };
      }

      if (latestOrder.status === "FAILED") {
        return {
          success: false,
          status: 400,
          fulfilledNow: false,
          error: "Đơn hàng này đã bị hủy hoặc thất bại.",
          data: {
            orderCode: latestOrder.orderCode,
            status: "FAILED",
            amount: latestOrder.amount,
            type: latestOrder.type,
            fulfilledNow: false,
          },
        };
      }

      return {
        success: true,
        status: 200,
        fulfilledNow: false,
        message: "Đơn hàng đang chờ thanh toán trên MoMo.",
        data: {
          orderCode: latestOrder.orderCode,
          status: "PENDING",
          amount: latestOrder.amount,
          type: latestOrder.type,
          fulfilledNow: false,
        },
      };
    }

    let updatedBalances: Record<string, unknown> = {};
    let coinsAdded: number | undefined;

    if (order.type === "VIP") {
      const user = await tx.user.findUnique({
        where: { id: order.userId },
        select: { premiumExpiresAt: true },
      });

      const daysToAdd = VIP_DAYS_MAP[numericAmount];
      const now = new Date();
      const currentExpire =
        user?.premiumExpiresAt && user.premiumExpiresAt > now
          ? new Date(user.premiumExpiresAt)
          : now;

      const newExpireDate = new Date(
        currentExpire.getTime() + daysToAdd * 24 * 60 * 60 * 1000
      );

      let freezeBonus = 0;
      if (numericAmount === 249000) freezeBonus = 2;
      if (numericAmount === 399000) freezeBonus = 5;

      updatedBalances = await tx.user.update({
        where: { id: order.userId },
        data: {
          isPro: true,
          premiumExpiresAt: newExpireDate,
          ...(freezeBonus > 0 ? { streakFreezes: { increment: freezeBonus } } : {}),
        },
        select: {
          isPro: true,
          premiumExpiresAt: true,
          streakFreezes: true,
          premiumCoins: true,
        },
      });
    } else if (order.type === "COIN") {
      const coinsToGive = COINS_MAP[numericAmount];
      coinsAdded = coinsToGive;

      updatedBalances = await tx.user.update({
        where: { id: order.userId },
        data: { premiumCoins: { increment: coinsToGive } },
        select: {
          isPro: true,
          premiumExpiresAt: true,
          streakFreezes: true,
          premiumCoins: true,
        },
      });

      await tx.coinTransaction.create({
        data: {
          userId: order.userId,
          amount: coinsToGive,
          currencyType: "PREMIUM",
          reason: `Nạp ${numericAmount.toLocaleString("vi-VN")}đ qua MoMo`,
        },
      });
    }

      return {
        success: true as const,
        status: 200,
        fulfilledNow: true,
        message: "Xác thực đơn hàng thành công! Tài khoản đã được nâng cấp.",
        data: {
          orderCode: order.orderCode,
          status: "SUCCESS",
          amount: order.amount,
          type: order.type,
          fulfilledNow: true,
          ...(coinsAdded !== undefined ? { coinsAdded } : {}),
          updatedBalances,
        },
      };
    });

  if (txResult.success && txResult.fulfilledNow && txResult.data) {
    const d = txResult.data;
    const isProOrder = d.type === "VIP" || d.type === "PRO";
    await createNotificationSafely({
      userId: order.userId,
      category: NOTIFICATION_CATEGORY.STORE,
      type: isProOrder ? "STORE_PRO_ACTIVATED" : "STORE_PACKAGE_PURCHASED",
      title: isProOrder ? "Kích hoạt gói PRO thành công!" : "Mua gói xu nạp thành công!",
      message: isProOrder
        ? `Đơn hàng ${d.orderCode} đã được xác nhận. Tài khoản của bạn đã nâng cấp PRO!`
        : `Đơn hàng ${d.orderCode} thành công (+${d.coinsAdded ?? 0} Ngọc).`,
      actionUrl: "/store",
      metadata: { orderCode: d.orderCode, type: d.type, amount: d.amount },
    });
  }
  return txResult;
}

export async function createMoMoPaymentService(
  userId: string,
  data: {
    type: "VIP" | "COIN";
    amount: number;
    name?: string;
    redirectUrl?: string;
  }
) {
  try {
    if (!userId || typeof userId !== "string") {
      return { success: false, error: "Chưa đăng nhập." };
    }

    const { type, amount, redirectUrl } = data;
    const numericAmount = Number(amount);

    if (
      !type ||
      !Number.isFinite(numericAmount) ||
      !Number.isInteger(numericAmount) ||
      numericAmount <= 0
    ) {
      return { success: false, error: "Thông tin gói thanh toán không hợp lệ." };
    }

    let canonicalAmount: number;
    if (type === "VIP") {
      const validPlan = VIP_PLANS.find((p) => p.amount === numericAmount);
      if (!validPlan) {
        return { success: false, error: "Gói VIP không hợp lệ." };
      }
      canonicalAmount = validPlan.amount;
    } else if (type === "COIN") {
      const validPkg = COIN_PACKAGES.find((p) => p.amount === numericAmount);
      if (!validPkg) {
        return { success: false, error: "Gói nạp Ngọc không hợp lệ." };
      }
      canonicalAmount = validPkg.amount;
    } else {
      return { success: false, error: "Loại giao dịch không hỗ trợ." };
    }

    const cfgResult = getMoMoConfig();
    if (!cfgResult.ok) {
      return { success: false, error: cfgResult.error };
    }
    const cfg = cfgResult.config;

    const redirectCheck = validateRedirectUrl(redirectUrl, cfg.domain);
    if (!redirectCheck.ok) {
      return { success: false, error: redirectCheck.error };
    }

    const orderId = `HUBEL_${Date.now()}_${userId.slice(-4)}`;
    const numAmount = String(canonicalAmount);

    await prisma.order.create({
      data: {
        orderCode: orderId,
        userId,
        amount: canonicalAmount,
        type,
        status: "PENDING",
      },
    });

    const momoRedirect = redirectCheck.value;
    const ipnUrl = `${cfg.domain}/api/momo/callback`;
    const requestType = "payWithMethod";
    const extraData = "";
    const orderInfo = "pay with MoMo";

    const rawSignature =
      "accessKey=" +
      cfg.accessKey +
      "&amount=" +
      numAmount +
      "&extraData=" +
      extraData +
      "&ipnUrl=" +
      ipnUrl +
      "&orderId=" +
      orderId +
      "&orderInfo=" +
      orderInfo +
      "&partnerCode=" +
      cfg.partnerCode +
      "&redirectUrl=" +
      momoRedirect +
      "&requestId=" +
      orderId +
      "&requestType=" +
      requestType;

    const signature = crypto
      .createHmac("sha256", cfg.secretKey)
      .update(rawSignature)
      .digest("hex");

    const requestBody = {
      partnerCode: cfg.partnerCode,
      accessKey: cfg.accessKey,
      requestId: orderId,
      amount: numAmount,
      orderId,
      orderInfo,
      redirectUrl: momoRedirect,
      ipnUrl,
      extraData,
      requestType,
      signature,
      lang: "vi",
    };

    const result = await fetch(cfg.createEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
    });

    const momoRes = await result.json();

    if (momoRes.resultCode === 0) {
      return {
        success: true,
        data: {
          orderId,
          payUrl: momoRes.payUrl,
          deeplink: momoRes.deeplink || momoRes.payUrl,
          qrCodeUrl: momoRes.qrCodeUrl,
        },
      };
    }

    return {
      success: false,
      error: momoRes.message || "Không thể tạo liên kết thanh toán MoMo.",
    };
  } catch {
    return {
      success: false,
      error: "Lỗi kết nối cổng thanh toán MoMo.",
    };
  }
}

export async function queryMoMoGatewayStatus(orderCode: string): Promise<{
  resultCode: number;
  message: string;
  transId?: number | string;
}> {
  const cfgResult = getMoMoConfig();
  if (!cfgResult.ok) {
    return {
      resultCode: -1,
      message: cfgResult.error,
    };
  }
  const cfg = cfgResult.config;

  const rawSignature = `accessKey=${cfg.accessKey}&orderId=${orderCode}&partnerCode=${cfg.partnerCode}&requestId=${orderCode}`;
  const signature = crypto
    .createHmac("sha256", cfg.secretKey)
    .update(rawSignature)
    .digest("hex");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(cfg.queryEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        partnerCode: cfg.partnerCode,
        requestId: orderCode,
        orderId: orderCode,
        signature,
        lang: "vi",
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return {
        resultCode: -1,
        message: "Cổng truy vấn MoMo tạm thời không phản hồi.",
      };
    }

    const data = await res.json();
    const parsedCode = Number(data?.resultCode);
    if (Number.isNaN(parsedCode)) {
      return {
        resultCode: -1,
        message: "Phản hồi truy vấn MoMo không hợp lệ.",
      };
    }

    return {
      resultCode: parsedCode,
      message: data.message || "",
      transId: data.transId,
    };
  } catch {
    return {
      resultCode: -1,
      message: "Lỗi kết nối cổng truy vấn MoMo.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkMoMoPaymentStatusService(
  orderId: string,
  userId?: string,
  options?: { testBypassMoMoQuery?: boolean }
): Promise<MoMoOrderCheckResult> {
  try {
    const cleanOrderCode = typeof orderId === "string" ? orderId.trim() : "";
    if (!cleanOrderCode) {
      return {
        success: false,
        fulfilledNow: false,
        error: "Mã đơn hàng không hợp lệ.",
      };
    }

    const order = await prisma.order.findFirst({
      where: {
        orderCode: cleanOrderCode,
        ...(userId ? { userId } : {}),
      },
    });

    if (!order) {
      return {
        success: false,
        fulfilledNow: false,
        error: "Đơn hàng không tồn tại hoặc không thuộc quyền sở hữu.",
      };
    }

    if (order.status === "SUCCESS") {
      const currentBalances = await fetchUserUpdatedBalances(order.userId);
      return {
        success: true,
        fulfilledNow: false,
        message: "Đơn hàng đã được thanh toán thành công trước đó.",
        data: {
          orderCode: order.orderCode,
          status: "SUCCESS",
          amount: order.amount,
          type: order.type,
          fulfilledNow: false,
          updatedBalances: currentBalances ?? {},
        },
      };
    }

    if (order.status === "FAILED") {
      return {
        success: false,
        fulfilledNow: false,
        error: "Đơn hàng này đã bị hủy hoặc thất bại.",
        data: {
          orderCode: order.orderCode,
          status: "FAILED",
          amount: order.amount,
          type: order.type,
          fulfilledNow: false,
        },
      };
    }

    // Kiểm tra đơn hàng hết hạn (24 giờ)
    const orderAgeMs = Date.now() - new Date(order.createdAt).getTime();
    if (orderAgeMs > 24 * 60 * 60 * 1000) {
      const failClaim = await prisma.order.updateMany({
        where: { id: order.id, status: "PENDING" },
        data: { status: "FAILED" },
      });

      if (failClaim.count === 0) {
        const latest = await prisma.order.findUnique({ where: { id: order.id } });
        if (latest?.status === "SUCCESS") {
          const currentBalances = await fetchUserUpdatedBalances(latest.userId);
          return {
            success: true,
            fulfilledNow: false,
            message: "Đơn hàng đã được thanh toán thành công trước đó.",
            data: {
              orderCode: latest.orderCode,
              status: "SUCCESS",
              amount: latest.amount,
              type: latest.type,
              fulfilledNow: false,
              updatedBalances: currentBalances ?? {},
            },
          };
        }
      }

      return {
        success: false,
        fulfilledNow: false,
        error: "Đơn hàng đã hết thời gian hiệu lực (hết hạn 24 giờ).",
        data: {
          orderCode: order.orderCode,
          status: "FAILED",
          amount: order.amount,
          type: order.type,
          fulfilledNow: false,
        },
      };
    }

    // Xác minh trạng thái giao dịch thực tế từ cổng MoMo
    let isPaymentVerified = false;
    let momoTransId: string | undefined;

    if (
      options?.testBypassMoMoQuery &&
      process.env.NODE_ENV !== "production"
    ) {
      isPaymentVerified = true;
    } else {
      const momoStatus = await queryMoMoGatewayStatus(order.orderCode);
      if (momoStatus.resultCode === 0) {
        isPaymentVerified = true;
        momoTransId = momoStatus.transId ? String(momoStatus.transId) : undefined;
      } else if (isMoMoPendingCode(momoStatus.resultCode)) {
        return {
          success: true,
          fulfilledNow: false,
          message: "Đơn hàng đang chờ thanh toán trên MoMo.",
          data: {
            orderCode: order.orderCode,
            status: "PENDING",
            amount: order.amount,
            type: order.type,
            fulfilledNow: false,
          },
        };
      } else {
        const failClaim = await prisma.order.updateMany({
          where: { id: order.id, status: "PENDING" },
          data: { status: "FAILED" },
        });

        if (failClaim.count === 0) {
          const latest = await prisma.order.findUnique({ where: { id: order.id } });
          if (latest?.status === "SUCCESS") {
            const currentBalances = await fetchUserUpdatedBalances(latest.userId);
            return {
              success: true,
              fulfilledNow: false,
              message: "Đơn hàng đã được thanh toán thành công trước đó.",
              data: {
                orderCode: latest.orderCode,
                status: "SUCCESS",
                amount: latest.amount,
                type: latest.type,
                fulfilledNow: false,
                updatedBalances: currentBalances ?? {},
              },
            };
          }
        }

        return {
          success: false,
          fulfilledNow: false,
          error:
            momoStatus.message ||
            "Giao dịch không thành công hoặc đã bị người dùng hủy.",
          data: {
            orderCode: order.orderCode,
            status: "FAILED",
            amount: order.amount,
            type: order.type,
            fulfilledNow: false,
          },
        };
      }
    }

    if (!isPaymentVerified) {
      return {
        success: false,
        fulfilledNow: false,
        error: "Giao dịch chưa được xác nhận bởi cổng thanh toán MoMo.",
      };
    }

    return await claimAndFulfillOrder(order, momoTransId);
  } catch {
    return {
      success: false,
      fulfilledNow: false,
      error: "Lỗi xử lý đối soát trạng thái đơn hàng.",
    };
  }
}

export async function processMoMoIpnCallbackService(body: Record<string, unknown>) {
  try {
    const cfgResult = getMoMoConfig();
    if (!cfgResult.ok) {
      return { success: false, status: 500, error: cfgResult.error };
    }
    const cfg = cfgResult.config;

    const {
      partnerCode,
      orderId,
      requestId,
      amount,
      orderInfo,
      orderType,
      transId,
      resultCode,
      message,
      payType,
      responseTime,
      extraData,
      signature,
    } = body ?? {};

    if (typeof signature !== "string" || !signature.trim() || typeof orderId !== "string" || !orderId.trim()) {
      return { success: false, status: 400, error: "Thiếu dữ liệu xác thực MoMo IPN" };
    }

    const rawSignature = `accessKey=${cfg.accessKey}&amount=${amount}&extraData=${extraData}&message=${message}&orderId=${orderId}&orderInfo=${orderInfo}&orderType=${orderType}&partnerCode=${partnerCode}&payType=${payType}&requestId=${requestId}&responseTime=${responseTime}&resultCode=${resultCode}&transId=${transId}`;
    const checkSignature = crypto
      .createHmac("sha256", cfg.secretKey)
      .update(rawSignature)
      .digest("hex");

    const sigBuf = Buffer.from(signature, "utf8");
    const checkBuf = Buffer.from(checkSignature, "utf8");

    if (
      sigBuf.length !== checkBuf.length ||
      !crypto.timingSafeEqual(sigBuf, checkBuf)
    ) {
      return { success: false, status: 400, error: "Sai chữ ký bảo mật MoMo" };
    }

    const order = await prisma.order.findFirst({
      where: { orderCode: orderId.trim() },
    });
    if (!order) {
      return { success: false, status: 404, error: "Đơn hàng không tồn tại" };
    }

    if (Number(amount) !== Number(order.amount)) {
      return {
        success: false,
        status: 400,
        error: "Số tiền thanh toán IPN không khớp với đơn hàng",
      };
    }

    if (order.status === "SUCCESS") {
      return {
        success: true,
        status: 200,
        fulfilledNow: false,
        message: "Đơn hàng đã được ghi nhận trước đó",
      };
    }

    const parsedCode = Number(resultCode);

    if (parsedCode === 0) {
      const fulfilled = await claimAndFulfillOrder(
        order,
        transId ? String(transId) : undefined
      );
      return {
        success: fulfilled.success,
        status: fulfilled.status ?? (fulfilled.success ? 200 : 400),
        fulfilledNow: fulfilled.fulfilledNow,
        message: fulfilled.message,
        error: fulfilled.error,
        data: fulfilled.data,
      };
    }

    if (isMoMoPendingCode(parsedCode)) {
      return {
        success: true,
        status: 200,
        fulfilledNow: false,
        message: "Đơn hàng đang chờ xử lý trên MoMo",
      };
    }

    // Xác minh lại 1 lần với MoMo Gateway trước khi kết luận FAILED (chống race với polling/IPN chậm)
    const recheck = await queryMoMoGatewayStatus(order.orderCode);
    if (recheck.resultCode === 0) {
      const fulfilled = await claimAndFulfillOrder(
        order,
        recheck.transId ? String(recheck.transId) : undefined
      );
      return {
        success: fulfilled.success,
        status: fulfilled.status ?? (fulfilled.success ? 200 : 400),
        fulfilledNow: fulfilled.fulfilledNow,
        message: fulfilled.message,
        error: fulfilled.error,
        data: fulfilled.data,
      };
    }

    if (isMoMoPendingCode(recheck.resultCode)) {
      return {
        success: true,
        status: 200,
        fulfilledNow: false,
        message: "Chưa xác định kết quả cuối cùng từ MoMo, giữ trạng thái PENDING",
      };
    }

    const failClaim = await prisma.order.updateMany({
      where: { id: order.id, status: "PENDING" },
      data: { status: "FAILED" },
    });

    if (failClaim.count === 0) {
      const latest = await prisma.order.findUnique({ where: { id: order.id } });
      if (latest?.status === "SUCCESS") {
        return {
          success: true,
          status: 200,
          fulfilledNow: false,
          message: "Đơn hàng đã được ghi nhận thành công trước đó",
        };
      }
    }

    return {
      success: true,
      status: 200,
      fulfilledNow: false,
      message: "Đã cập nhật trạng thái thất bại",
    };
  } catch {
    return { success: false, status: 500, error: "Lỗi xử lý IPN" };
  }
}

export async function getUserTransactionsService(userId: string, limit = 20) {
  try {
    const orders = await prisma.order.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        orderCode: true,
        amount: true,
        type: true,
        status: true,
        createdAt: true,
      },
    });

    const coinTransactions = await prisma.coinTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        amount: true,
        currencyType: true,
        reason: true,
        createdAt: true,
      },
    });

    return {
      success: true,
      data: {
        orders,
        coinTransactions,
      },
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi tải lịch sử giao dịch.",
    };
  }
}
