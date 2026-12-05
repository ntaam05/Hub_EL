/**
 * Comprehensive Automated Verification Suite for the 4 BLOCKED Items:
 *  - Phase 1 (ISS-20): Persistent OTP attempts & lockedUntil + concurrency + resend block
 *  - Phase 2 (ISS-15): Persistent Gacha EGG-7 consecutiveDupes + reset + concurrency
 *  - Phase 3 (ISS-07): Pluggable Object Storage + magic bytes + ACL + rollback + delete
 *  - Phase 4 (ISS-06 / ISS-20): Distributed Redis Rate Limiting & Multi-Node JWT Revocation + Fail-Closed
 *
 * SAFETY: Uses strictly in-memory mocked Prisma repositories, InMemoryTestRedisClient,
 * FailingTestRedisClient, UnconfiguredRedisClient, MemoryObjectStorageProvider, and stubbed mail
 * transporter. Makes ZERO database connections and ZERO writes to HubEL_DB.
 */

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { prisma } from "@/lib/prisma";
import { transporter } from "@/lib/mail/mail";
import {
  issueOtpService,
  verifyOtpService,
  OTP_MAX_FAILED_ATTEMPTS,
  OTP_LOCKOUT_MS,
} from "@/services/otp.service";
import { rollGachaService } from "@/services/gacha.service";
import {
  uploadChatImageService,
  authorizeChatAttachmentAccess,
  deleteChatAttachmentService,
  getChatHistoryService,
} from "@/services/chat.service";
import { validateImageDataUrl, isSafeChatImageUrl } from "@/lib/chat-upload";
import {
  MemoryObjectStorageProvider,
  LocalFsStorageProvider,
  S3CompatibleStorageProvider,
  setObjectStorageProviderForTesting,
  validateChatImageBuffer,
  signChatAttachmentPath,
  verifyChatAttachmentSignature,
} from "@/lib/storage";
import {
  InMemoryTestRedisClient,
  FailingTestRedisClient,
  UnconfiguredRedisClient,
  setRedisClientForTesting,
} from "@/lib/redis";
import { checkDistributedRateLimit } from "@/lib/rate-limit";
import {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "@/lib/jwt";
import {
  revokeJwtToken,
  revokeAllUserJwtTokens,
  checkJwtRevocation,
} from "@/lib/jwt-revocation";
import { authenticateActiveApiRequest } from "@/lib/api-auth";

// Stub mailer so no network calls occur
(transporter as unknown as { sendMail: () => Promise<unknown> }).sendMail = async () => ({
  messageId: "mocked-mail-id",
});

// ==========================================
// Helper: In-Memory Mock Prisma Environment
// ==========================================

interface VerificationRow {
  id: number;
  email: string;
  code: string;
  expiresAt: Date;
  attempts: number;
  lockedUntil: Date | null;
  createdAt: Date;
}

interface MockDbState {
  verificationCodes: VerificationRow[];
  nextOtpId: number;
  user: {
    id: string;
    email: string;
    name: string;
    freeCoins: number;
    stardust: number;
    xp: number;
    level: number;
    energy: number;
    aiTokens: number;
    isPro: boolean;
    premiumExpiresAt: Date | null;
    lastFreeGachaDate: Date | null;
    pitySR: number;
    pitySSR: number;
    pityUR: number;
    isActive: boolean;
    role: string;
  };
  usersById: Map<
    string,
    { id: string; name: string; image: string | null; avatar: string | null; isActive: boolean; role: string }
  >;
  userStats: Map<
    string,
    { userId: string; totalGachaPulls: number; totalCoinsSpent: number; consecutiveDupes: number }
  >;
  wikiCards: Array<{
    id: number;
    title: string;
    rarity: string;
    imageUrl: string | null;
    wikiUrl: string | null;
    contentText: string | null;
    totalStars: number;
  }>;
  userInventory: Array<{
    id: number;
    userId: string;
    cardId: number;
    source: string;
    acquiredAt: Date;
    isNew: boolean;
    currentStar: number;
    isCompleted: boolean;
  }>;
  achievements: Array<{ id: number; code: string }>;
  userAchievements: Array<{ id: number; userId: string; achievementId: number }>;
  chatMessages: Array<{
    id: number;
    senderId: string;
    receiverId: string | null;
    groupId: number | null;
    content: string;
    messageType: string;
    fileUrl: string | null;
    isGiftCard: boolean;
    createdAt: Date;
  }>;
  nextChatMsgId: number;
  groupMembers: Set<string>;
  chatGroups: Set<number>;
  blockedPairs: Set<string>;
}

function createMockDbState(): MockDbState {
  const usersById = new Map<
    string,
    { id: string; name: string; image: string | null; avatar: string | null; isActive: boolean; role: string }
  >();
  usersById.set("user-1", {
    id: "user-1",
    name: "Alice",
    image: null,
    avatar: null,
    isActive: true,
    role: "USER",
  });
  usersById.set("user-2", {
    id: "user-2",
    name: "Bob",
    image: null,
    avatar: null,
    isActive: true,
    role: "USER",
  });
  usersById.set("user-3", {
    id: "user-3",
    name: "Eve",
    image: null,
    avatar: null,
    isActive: true,
    role: "USER",
  });

  return {
    verificationCodes: [],
    nextOtpId: 1,
    user: {
      id: "user-1",
      email: "user1@example.com",
      name: "Alice",
      freeCoins: 10000,
      stardust: 0,
      xp: 0,
      level: 1,
      energy: 100,
      aiTokens: 20,
      isPro: false,
      premiumExpiresAt: null,
      lastFreeGachaDate: null,
      pitySR: 0,
      pitySSR: 0,
      pityUR: 0,
      isActive: true,
      role: "USER",
    },
    usersById,
    userStats: new Map(),
    wikiCards: [
      {
        id: 101,
        title: "Algorithm Card",
        rarity: "N",
        imageUrl: null,
        wikiUrl: null,
        contentText: "An algorithm is a finite sequence of rigorous instructions.",
        totalStars: 5,
      },
      {
        id: 102,
        title: "Database Card",
        rarity: "R",
        imageUrl: null,
        wikiUrl: null,
        contentText: "A database is an organized collection of data.",
        totalStars: 5,
      },
    ],
    userInventory: [],
    achievements: [{ id: 77, code: "EGG_7" }],
    userAchievements: [],
    chatMessages: [],
    nextChatMsgId: 1,
    groupMembers: new Set(["10:user-1", "10:user-2"]),
    chatGroups: new Set([10]),
    blockedPairs: new Set(),
  };
}

function installMockPrisma(state: MockDbState, options?: { failOnChatCreate?: boolean }) {
  // Async mutex to emulate SQL Server row-level lock serialization inside transactions
  let txLockChain: Promise<void> = Promise.resolve();
  let simulateConcurrentDebitFailure = false;

  const matchesEmailFilter = (emailVal: string, filter: unknown): boolean => {
    if (typeof filter === "string") return emailVal === filter;
    if (filter && typeof filter === "object" && "in" in filter) {
      const list = (filter as { in: string[] }).in;
      return list.includes(emailVal);
    }
    return false;
  };

  const mockClient: Record<string, unknown> = {
    verificationCode: {
      findFirst: async ({ where, orderBy }: { where: { email: unknown }; orderBy?: { createdAt?: string } }) => {
        let rows = state.verificationCodes.filter((r) =>
          matchesEmailFilter(r.email, where.email)
        );
        if (orderBy?.createdAt === "desc") {
          rows = rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        return rows[0] ? { ...rows[0] } : null;
      },
      create: async ({ data }: { data: Partial<VerificationRow> }) => {
        const row: VerificationRow = {
          id: state.nextOtpId++,
          email: String(data.email),
          code: String(data.code),
          expiresAt: data.expiresAt instanceof Date ? data.expiresAt : new Date(),
          attempts: Number(data.attempts ?? 0),
          lockedUntil: (data.lockedUntil as Date | null) ?? null,
          createdAt: data.createdAt instanceof Date ? data.createdAt : new Date(),
        };
        state.verificationCodes.push(row);
        return { ...row };
      },
      update: async ({ where, data }: { where: { id: number }; data: Partial<VerificationRow> }) => {
        const row = state.verificationCodes.find((r) => r.id === where.id);
        if (!row) throw new Error("NOT_FOUND");
        if (typeof data.attempts === "number") row.attempts = data.attempts;
        if ("lockedUntil" in data) row.lockedUntil = data.lockedUntil ?? null;
        return { ...row };
      },
      delete: async ({ where }: { where: { id: number } }) => {
        const idx = state.verificationCodes.findIndex((r) => r.id === where.id);
        if (idx >= 0) state.verificationCodes.splice(idx, 1);
      },
      deleteMany: async ({
        where,
      }: {
        where: { id?: number; email?: unknown; expiresAt?: { gt?: Date }; OR?: unknown[] };
      }) => {
        const before = state.verificationCodes.length;
        state.verificationCodes = state.verificationCodes.filter((row) => {
          if (where.id !== undefined && row.id !== where.id) return true;
          if (where.email !== undefined && !matchesEmailFilter(row.email, where.email)) return true;
          if (where.expiresAt?.gt && !(row.expiresAt > where.expiresAt.gt)) return true;
          if (where.OR && row.lockedUntil && row.lockedUntil > new Date()) return true;
          return false;
        });
        return { count: before - state.verificationCodes.length };
      },
    },
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id === state.user.id) {
          return { ...state.user };
        }
        if (where.id && state.usersById.has(where.id)) {
          return state.usersById.get(where.id)!;
        }
        return null;
      },
      updateMany: async () => {
        if (simulateConcurrentDebitFailure) {
          return { count: 0 };
        }
        state.user.freeCoins -= 100;
        return { count: 1 };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: {
          pitySR?: number;
          pitySSR?: number;
          pityUR?: number;
          xp?: number;
          level?: number;
          aiTokens?: number;
          freeCoins?: { increment?: number };
          stardust?: { increment: number };
          stats?: {
            upsert: {
              create: { totalGachaPulls: number; totalCoinsSpent: number; consecutiveDupes: number };
              update: {
                totalGachaPulls: { increment: number };
                totalCoinsSpent: { increment: number };
                consecutiveDupes: number;
              };
            };
          };
        };
      }) => {
        if (where.id !== state.user.id) throw new Error("USER_NOT_FOUND");
        if (typeof data.pitySR === "number") state.user.pitySR = data.pitySR;
        if (typeof data.pitySSR === "number") state.user.pitySSR = data.pitySSR;
        if (typeof data.pityUR === "number") state.user.pityUR = data.pityUR;
        if (typeof data.xp === "number") state.user.xp = data.xp;
        if (typeof data.level === "number") state.user.level = data.level;
        if (typeof data.aiTokens === "number") state.user.aiTokens = data.aiTokens;
        if (data.freeCoins?.increment) state.user.freeCoins += data.freeCoins.increment;
        if (data.stardust?.increment) state.user.stardust += data.stardust.increment;
        if (data.stats?.upsert) {
          const existing = state.userStats.get(where.id);
          if (!existing) {
            state.userStats.set(where.id, {
              userId: where.id,
              totalGachaPulls: data.stats.upsert.create.totalGachaPulls,
              totalCoinsSpent: data.stats.upsert.create.totalCoinsSpent,
              consecutiveDupes: data.stats.upsert.create.consecutiveDupes,
            });
          } else {
            existing.totalGachaPulls += data.stats.upsert.update.totalGachaPulls.increment;
            existing.totalCoinsSpent += data.stats.upsert.update.totalCoinsSpent.increment;
            existing.consecutiveDupes = data.stats.upsert.update.consecutiveDupes;
          }
        }
        return { ...state.user };
      },
    },
    userStats: {
      findUnique: async ({ where }: { where: { userId: string } }) => {
        return state.userStats.get(where.userId) ?? null;
      },
    },
    wikiCard: {
      count: async ({ where }: { where?: { rarity?: string } }) => {
        if (!where?.rarity) return state.wikiCards.length;
        return state.wikiCards.filter((c) => c.rarity === where.rarity).length;
      },
      findFirst: async ({ where }: { where?: { rarity?: string } }) => {
        const list = where?.rarity
          ? state.wikiCards.filter((c) => c.rarity === where.rarity)
          : state.wikiCards;
        return list[0] ?? null;
      },
    },
    userInventory: {
      findFirst: async () => null,
      findUnique: async ({
        where,
      }: {
        where: { userId_cardId: { userId: string; cardId: number } };
      }) => {
        return (
          state.userInventory.find(
            (i) => i.userId === where.userId_cardId.userId && i.cardId === where.userId_cardId.cardId
          ) ?? null
        );
      },
      create: async ({ data }: { data: { userId: string; cardId: number; source: string } }) => {
        const row = {
          id: state.userInventory.length + 1,
          userId: data.userId,
          cardId: data.cardId,
          source: data.source,
          acquiredAt: new Date(),
          isNew: true,
          currentStar: 0,
          isCompleted: false,
        };
        state.userInventory.push(row);
        return row;
      },
    },
    achievement: {
      findMany: async ({ where }: { where?: { code?: { in: string[] } } }) => {
        if (where?.code?.in) {
          return state.achievements.filter((a) => where.code!.in.includes(a.code));
        }
        return state.achievements;
      },
    },
    userAchievement: {
      findMany: async ({ where }: { where: { userId: string } }) => {
        return state.userAchievements.filter((ua) => ua.userId === where.userId);
      },
      create: async ({ data }: { data: { userId: string; achievementId: number } }) => {
        const row = {
          id: state.userAchievements.length + 1,
          userId: data.userId,
          achievementId: data.achievementId,
        };
        state.userAchievements.push(row);
        return row;
      },
    },
    friendship: {
      findFirst: async ({ where }: { where: { OR?: Array<{ userId1: string; userId2: string }> } }) => {
        for (const pair of where?.OR ?? []) {
          if (state.blockedPairs.has(`${pair.userId1}:${pair.userId2}`)) {
            return { id: 1 };
          }
        }
        return null;
      },
    },
    chatGroup: {
      findUnique: async ({ where }: { where: { id: number } }) => {
        return state.chatGroups.has(where.id) ? { id: where.id } : null;
      },
    },
    groupMember: {
      findUnique: async ({
        where,
      }: {
        where: { groupId_userId: { groupId: number; userId: string } };
      }) => {
        return state.groupMembers.has(`${where.groupId_userId.groupId}:${where.groupId_userId.userId}`)
          ? { id: 1 }
          : null;
      },
    },
    chatMessage: {
      create: async ({
        data,
      }: {
        data: {
          senderId: string;
          receiverId: string | null;
          groupId: number | null;
          content: string;
          messageType: string;
          fileUrl: string | null;
          isGiftCard: boolean;
        };
      }) => {
        if (options?.failOnChatCreate) {
          throw new Error("SIMULATED_DB_WRITE_FAILURE");
        }
        const msg = {
          id: state.nextChatMsgId++,
          senderId: data.senderId,
          receiverId: data.receiverId,
          groupId: data.groupId,
          content: data.content,
          messageType: data.messageType,
          fileUrl: data.fileUrl,
          isGiftCard: data.isGiftCard,
          createdAt: new Date(),
        };
        state.chatMessages.push(msg);
        return {
          ...msg,
          sender: state.usersById.get(data.senderId) ?? null,
        };
      },
      findFirst: async ({ where }: { where: { OR?: Array<{ fileUrl?: string | { startsWith: string } }> } }) => {
        for (const msg of state.chatMessages) {
          if (!msg.fileUrl) continue;
          for (const cond of where?.OR ?? []) {
            if (typeof cond.fileUrl === "string" && msg.fileUrl === cond.fileUrl) {
              return { ...msg };
            }
            if (
              cond.fileUrl &&
              typeof cond.fileUrl === "object" &&
              "startsWith" in cond.fileUrl &&
              msg.fileUrl.startsWith(cond.fileUrl.startsWith)
            ) {
              return { ...msg };
            }
          }
        }
        return null;
      },
      findMany: async ({
        where,
        orderBy,
      }: {
        where?: {
          groupId?: number;
          OR?: Array<{ senderId: string; receiverId: string }>;
        };
        orderBy?: { id?: "asc" | "desc"; createdAt?: "asc" | "desc" };
      }) => {
        let filtered = state.chatMessages.filter((msg) => {
          if (where?.groupId !== undefined) return msg.groupId === where.groupId;
          if (where?.OR) {
            return where.OR.some(
              (cond) => msg.senderId === cond.senderId && msg.receiverId === cond.receiverId
            );
          }
          return true;
        });
        if (orderBy?.id === "desc") {
          filtered = [...filtered].sort((a, b) => b.id - a.id);
        }
        return filtered.map((msg) => ({
          ...msg,
          sender: state.usersById.get(msg.senderId) ?? null,
        }));
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: number };
        data: { fileUrl?: string | null; content?: string };
      }) => {
        const msg = state.chatMessages.find((m) => m.id === where.id);
        if (!msg) throw new Error("MSG_NOT_FOUND");
        if ("fileUrl" in data) msg.fileUrl = data.fileUrl ?? null;
        if (typeof data.content === "string") msg.content = data.content;
        return { ...msg };
      },
    },
    userTaskProgress: {
      findMany: async () => [],
      upsert: async () => ({}),
    },
    dailyTask: {
      findMany: async () => [],
    },
    dailyStat: {
      upsert: async () => ({}),
    },
    coinTransaction: {
      create: async () => ({}),
    },
  };

  Object.assign(prisma, mockClient);
  (prisma as unknown as { $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T> }).$transaction =
    async (fn) => {
      const prev = txLockChain;
      let release!: () => void;
      txLockChain = new Promise<void>((res) => {
        release = res;
      });
      await prev;
      try {
        return await fn(mockClient);
      } finally {
        release();
      }
    };

  return {
    setConcurrentDebitFailure(val: boolean) {
      simulateConcurrentDebitFailure = val;
    },
  };
}

// Minimal valid 1x1 PNG binary (signature 89 50 4E 47 0D 0A 1A 0A ...)
const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);
const SAMPLE_PNG_DATA_URL = `data:image/png;base64,${SAMPLE_PNG.toString("base64")}`;

async function runSuite1Otp() {
  console.log("=== Suite 1: ISS-20 Persistent OTP Attempts & Lockout ===");
  const state = createMockDbState();
  installMockPrisma(state);

  const loggedMessages: string[] = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...args: unknown[]) => {
    loggedMessages.push(args.map(String).join(" "));
  };
  console.error = (...args: unknown[]) => {
    loggedMessages.push(args.map(String).join(" "));
  };

  let issuedCode = "";
  try {
    const issueRes = await issueOtpService({
      email: "TestUser@example.com",
      purpose: "register",
      subject: "OTP",
      htmlBuilder: (c) => `<p>${c}</p>`,
    });
    assert.equal(issueRes.success, true);
    issuedCode = issueRes.code;
    assert.equal(state.verificationCodes.length, 1);
    assert.equal(state.verificationCodes[0].attempts, 0);
    assert.equal(state.verificationCodes[0].lockedUntil, null);

    // 4 wrong guesses -> attempts = 4, still not locked
    for (let i = 1; i < OTP_MAX_FAILED_ATTEMPTS; i++) {
      const wrong = await verifyOtpService({
        email: "testuser@example.com",
        code: "000000",
        purpose: "register",
        consume: true,
      });
      assert.equal(wrong.success, false);
      assert.equal(wrong.statusCode, 400);
      assert.equal(state.verificationCodes[0].attempts, i);
    }

    // 5th wrong guess -> persists attempts=5 & lockedUntil in DB -> returns 429 OTP_LOCKED
    const lockRes = await verifyOtpService({
      email: "testuser@example.com",
      code: "000000",
      purpose: "register",
      consume: true,
    });
    assert.equal(lockRes.success, false);
    assert.equal(lockRes.code, "OTP_LOCKED");
    assert.equal(lockRes.statusCode, 429);
    assert.equal(state.verificationCodes[0].attempts, 5);
    const persistedLock = (state.verificationCodes[0] as VerificationRow).lockedUntil as unknown;
    assert.ok(persistedLock instanceof Date);
    assert.ok(persistedLock.getTime() > Date.now());

    // Even with the CORRECT OTP code after lockout (simulating server restart - DB only!), still locked
    const postRestartValidCodeAttempt = await verifyOtpService({
      email: "testuser@example.com",
      code: issuedCode,
      purpose: "register",
      consume: true,
    });
    assert.equal(postRestartValidCodeAttempt.success, false);
    assert.equal(postRestartValidCodeAttempt.code, "OTP_LOCKED");

    // Resend attempt during active lockout MUST be rejected (prevents lockout bypass!)
    state.verificationCodes[0].createdAt = new Date(Date.now() - 120_000);
    const resendBlocked = await issueOtpService({
      email: "testuser@example.com",
      purpose: "register",
      subject: "OTP",
      htmlBuilder: (c) => `<p>${c}</p>`,
    });
    assert.equal(resendBlocked.success, false);
    assert.equal(resendBlocked.code, "OTP_LOCKED");
    assert.equal(resendBlocked.statusCode, 429);

    // After lockout TTL expires, resend succeeds and resets attempts & lockedUntil
    state.verificationCodes[0].lockedUntil = new Date(Date.now() - 1000);
    const resendAfterExpiry = await issueOtpService({
      email: "testuser@example.com",
      purpose: "register",
      subject: "OTP",
      htmlBuilder: (c) => `<p>${c}</p>`,
    });
    assert.equal(resendAfterExpiry.success, true);
    assert.equal(state.verificationCodes[0].attempts, 0);
    assert.equal(state.verificationCodes[0].lockedUntil, null);

    // Concurrent wrong guesses (8 parallel) must serialize and lock cleanly after 5th
    const parallelAttempts = await Promise.all(
      Array.from({ length: 8 }, () =>
        verifyOtpService({
          email: "testuser@example.com",
          code: "999999",
          purpose: "register",
          consume: true,
        })
      )
    );
    assert.equal(state.verificationCodes[0].attempts, OTP_MAX_FAILED_ATTEMPTS);
    assert.ok(
      parallelAttempts.filter((r) => !r.success && r.code === "OTP_LOCKED").length >= 4
    );

    // Expired OTP rejection test
    state.verificationCodes[0].lockedUntil = null;
    state.verificationCodes[0].attempts = 0;
    state.verificationCodes[0].expiresAt = new Date(Date.now() - 1000);
    const expiredRes = await verifyOtpService({
      email: "testuser@example.com",
      code: resendAfterExpiry.code,
      purpose: "register",
      consume: true,
    });
    assert.equal(expiredRes.success, false);
    assert.equal(expiredRes.code, "OTP_EXPIRED");

    // Verify valid OTP consume deletes record
    state.verificationCodes[0].expiresAt = new Date(Date.now() + 60_000);
    const validRes = await verifyOtpService({
      email: "testuser@example.com",
      code: resendAfterExpiry.code,
      purpose: "register",
      consume: true,
    });
    assert.equal(validRes.success, true);
    assert.equal(state.verificationCodes.length, 0);
  } finally {
    console.log = origLog;
    console.error = origErr;
  }

  // Ensure OTP secret was never logged
  for (const logLine of loggedMessages) {
    assert.equal(logLine.includes(issuedCode), false, "OTP must never be logged!");
  }
  assert.equal(OTP_LOCKOUT_MS, 15 * 60 * 1000);
  console.log("  -> PASS: OTP attempts/lockout persistence, resend block, concurrency, and no-logging verified.");
}

async function runSuite2Egg7() {
  console.log("=== Suite 2: ISS-15 EGG-7 Persistent consecutiveDupes ===");
  const state = createMockDbState();
  const controls = installMockPrisma(state);

  // Force deterministic Math.random that always rolls rarity N (roll < 100 -> N, skip 0 -> card 101)
  const origRandom = Math.random;
  Math.random = () => 0.99;

  try {
    // Roll 1: New card 101 -> consecutiveDupes = 0 & contentText included
    const r1 = await rollGachaService("user-1", 1);
    assert.equal(r1.success, true);
    assert.equal(
      r1.data?.rolls[0]?.card.contentText,
      "An algorithm is a finite sequence of rigorous instructions."
    );
    assert.equal(state.userStats.get("user-1")?.consecutiveDupes, 0);

    // Roll 2: Duplicate card 101 -> consecutiveDupes = 1
    const r2 = await rollGachaService("user-1", 1);
    assert.equal(r2.success, true);
    assert.equal(state.userStats.get("user-1")?.consecutiveDupes, 1);

    // Simulate restart where UserStats already persisted streak = 9
    state.userStats.get("user-1")!.consecutiveDupes = 9;
    const r3 = await rollGachaService("user-1", 1);
    assert.equal(r3.success, true);
    assert.equal(state.userStats.get("user-1")?.consecutiveDupes, 10);
    assert.equal(state.userAchievements.length, 1);
    assert.equal(state.userAchievements[0].achievementId, 77); // EGG_7 unlocked!

    // Simulate rolling a NEW card (rarity R) -> resets consecutiveDupes to 0
    Math.random = () => 0.4; // roll = 40 -> R (card 102, unowned)
    const r4 = await rollGachaService("user-1", 1);
    assert.equal(r4.success, true);
    assert.equal(state.userStats.get("user-1")?.consecutiveDupes, 0);

    // Concurrent debit guard rejection must not corrupt consecutiveDupes
    state.userStats.get("user-1")!.consecutiveDupes = 4;
    controls.setConcurrentDebitFailure(true);
    const rConcurrent = await rollGachaService("user-1", 1);
    assert.equal(rConcurrent.success, false);
    assert.equal(rConcurrent.code, "CONCURRENT_ROLL");
    assert.equal(state.userStats.get("user-1")?.consecutiveDupes, 4);
  } finally {
    Math.random = origRandom;
    controls.setConcurrentDebitFailure(false);
  }
  console.log("  -> PASS: EGG-7 consecutiveDupes persistence, EGG_7 unlock, reset, and concurrency guard verified.");
}

async function runSuite3ObjectStorage() {
  console.log("=== Suite 3: ISS-07 Pluggable Object Storage for Chat ===");
  const state = createMockDbState();
  installMockPrisma(state);

  const memoryStorage = new MemoryObjectStorageProvider();
  setObjectStorageProviderForTesting(memoryStorage);

  try {
    // 1. Magic byte & mime spoofing rejection
    const svgBuffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const spoofedDataUrl = `data:image/png;base64,${svgBuffer.toString("base64")}`;
    assert.equal(validateImageDataUrl(spoofedDataUrl).ok, false);
    assert.equal(
      validateChatImageBuffer(svgBuffer, {
        declaredMime: "image/png",
        originalFilename: "fake.png",
      }).ok,
      false
    );
    const mimeMismatch = validateChatImageBuffer(SAMPLE_PNG, {
      declaredMime: "image/jpeg", // mismatch with actual PNG magic bytes!
    });
    assert.equal(mimeMismatch.ok, false);
    if (!mimeMismatch.ok) {
      assert.equal(mimeMismatch.code, "MIME_MISMATCH");
    }

    // Oversized > 5MB rejection
    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 10);
    SAMPLE_PNG.copy(bigBuf, 0);
    const tooBig = validateChatImageBuffer(bigBuf);
    assert.equal(tooBig.ok, false);
    assert.equal(tooBig.status, 413);

    // 2. Upload via base64 stores binary in Object Storage & canonical path in DB
    const uploadRes = await uploadChatImageService("user-1", {
      receiverId: "user-2",
      fileUrl: SAMPLE_PNG_DATA_URL,
    });
    assert.equal(uploadRes.success, true);
    assert.equal(memoryStorage.size(), 1);
    assert.equal(state.chatMessages.length, 1);
    const dbMsg = state.chatMessages[0];
    assert.ok(dbMsg.fileUrl?.startsWith("/api/v1/chat/attachments/chat/"));
    assert.equal(dbMsg.fileUrl?.startsWith("data:"), false, "DB must NOT store base64!");
    assert.equal(isSafeChatImageUrl(dbMsg.fileUrl), true);

    // 3. Upload via raw multipart binary Buffer also works
    const uploadBufRes = await uploadChatImageService("user-1", {
      groupId: 10,
      fileBuffer: SAMPLE_PNG,
      declaredMime: "image/png",
      originalFilename: "photo.png",
    });
    assert.equal(uploadBufRes.success, true);
    assert.equal(memoryStorage.size(), 2);

    // 4. ACL enforcement on download
    const storageKey = uploadRes.data.storageKey as string;
    const senderAcl = await authorizeChatAttachmentAccess("user-1", storageKey);
    const receiverAcl = await authorizeChatAttachmentAccess("user-2", storageKey);
    const strangerAcl = await authorizeChatAttachmentAccess("user-3", storageKey);
    assert.equal(senderAcl.success, true);
    assert.equal(receiverAcl.success, true);
    assert.equal(strangerAcl.success, false);
    assert.equal(strangerAcl.statusCode, 403);

    // Group ACL enforcement
    const groupKey = uploadBufRes.data.storageKey as string;
    assert.equal((await authorizeChatAttachmentAccess("user-2", groupKey)).success, true);
    assert.equal((await authorizeChatAttachmentAccess("user-3", groupKey)).statusCode, 403);

    // Path traversal rejection
    const traversalAcl = await authorizeChatAttachmentAccess("user-1", "../../etc/passwd");
    assert.equal(traversalAcl.success, false);
    assert.equal(traversalAcl.statusCode, 400);

    // Signed URL generation & tampering checks
    const historyRes = await getChatHistoryService("user-2", "user-1", false);
    assert.equal(historyRes.success, true);
    const signedUrl = historyRes.data[0].fileUrl as string;
    const parsedUrl = new URL(`http://localhost${signedUrl}`);
    assert.equal(
      verifyChatAttachmentSignature(
        storageKey,
        parsedUrl.searchParams.get("uid")!,
        parsedUrl.searchParams.get("exp")!,
        parsedUrl.searchParams.get("sig")!
      ),
      true
    );
    assert.equal(
      verifyChatAttachmentSignature(
        storageKey,
        "user-3",
        parsedUrl.searchParams.get("exp")!,
        parsedUrl.searchParams.get("sig")!
      ),
      false
    );
    assert.ok(signChatAttachmentPath(storageKey, "user-1").includes("sig="));

    // 5. Delete permissions: non-sender rejected, sender deletes object + DB ref
    const deleteDenied = await deleteChatAttachmentService("user-2", storageKey, false);
    assert.equal(deleteDenied.success, false);
    assert.equal(deleteDenied.statusCode, 403);
    assert.equal(await memoryStorage.exists(storageKey), true);

    const deleteOk = await deleteChatAttachmentService("user-1", storageKey, false);
    assert.equal(deleteOk.success, true);
    assert.equal(await memoryStorage.exists(storageKey), false);
    assert.equal(state.chatMessages[0].fileUrl, null);

    // 6. Rollback removes uploaded object when DB write fails
    installMockPrisma(state, { failOnChatCreate: true });
    const countBefore = memoryStorage.size();
    const rollbackRes = await uploadChatImageService("user-1", {
      receiverId: "user-2",
      fileBuffer: SAMPLE_PNG,
      declaredMime: "image/png",
    });
    assert.equal(rollbackRes.success, false);
    assert.equal(rollbackRes.statusCode, 500);
    assert.equal(memoryStorage.size(), countBefore, "Rollback must delete orphaned object!");

    // 7. Verify LocalFsStorageProvider write/read/delete & S3CompatibleStorageProvider config validation
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "hubel-storage-test-"));
    try {
      const localProvider = new LocalFsStorageProvider(tempDir);
      await localProvider.putObject({
        key: storageKey,
        body: SAMPLE_PNG,
        contentType: "image/png",
      });
      const fetched = await localProvider.getObject(storageKey);
      assert.equal(fetched?.contentLength, SAMPLE_PNG.length);
      assert.equal(await localProvider.deleteObject(storageKey), true);
      assert.equal(await localProvider.exists(storageKey), false);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }

    assert.throws(
      () =>
        new S3CompatibleStorageProvider({
          endpoint: "",
          region: "auto",
          bucket: "",
          accessKeyId: "",
          secretAccessKey: "",
          forcePathStyle: true,
        }),
      /Missing OBJECT_STORAGE/
    );
  } finally {
    setObjectStorageProviderForTesting(null);
  }
  console.log("  -> PASS: Object Storage magic bytes, ACL, delete, rollback, signed URLs, and adapters verified.");
}

async function runSuite4RedisRateLimitAndJwtRevocation() {
  console.log("=== Suite 4: ISS-06 / ISS-20 Redis Rate Limit & Multi-Node JWT Revocation ===");
  const state = createMockDbState();
  installMockPrisma(state);

  const sharedRedis = new InMemoryTestRedisClient();
  setRedisClientForTesting(sharedRedis);

  try {
    // 1. Distributed Rate Limiting shared across two simulated app instances
    for (let i = 0; i < 3; i++) {
      const rA = await checkDistributedRateLimit({
        namespace: "auth:login",
        identifier: "1.2.3.4:user@test.com",
        limit: 5,
        windowMs: 60_000,
      });
      assert.equal(rA.allowed, true);
    }
    for (let i = 0; i < 2; i++) {
      const rB = await checkDistributedRateLimit({
        namespace: "auth:login",
        identifier: "1.2.3.4:user@test.com",
        limit: 5,
        windowMs: 60_000,
      });
      assert.equal(rB.allowed, true);
    }
    // 6th call exceeds shared cap of 5
    const blocked = await checkDistributedRateLimit({
      namespace: "auth:login",
      identifier: "1.2.3.4:user@test.com",
      limit: 5,
      windowMs: 60_000,
    });
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.code, "RATE_LIMIT_EXCEEDED");

    // 2. Multi-Node JWT Revocation (jti stored, never raw JWT)
    const accessToken = signAccessToken({
      id: "user-1",
      email: "user1@example.com",
      role: "USER",
      name: "Alice",
    });
    const refreshToken = signRefreshToken({
      id: "user-1",
      email: "user1@example.com",
      role: "USER",
    });

    const decodedAccess = verifyAccessToken(accessToken);
    const decodedRefresh = verifyRefreshToken(refreshToken);
    assert.ok(decodedAccess.jti && decodedAccess.jti.length > 10);
    assert.ok(decodedRefresh.jti && decodedRefresh.jti.length > 10);

    // Valid before revocation
    const reqBefore = new Request("http://node-b/api/v1/auth/me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const activeBefore = await authenticateActiveApiRequest(reqBefore);
    assert.equal(activeBefore.errorResponse, null);
    assert.equal(activeBefore.userId, "user-1");

    // Instance A logs out / revokes both tokens
    await revokeJwtToken(accessToken, decodedAccess);
    await revokeJwtToken(refreshToken, decodedRefresh);

    // Instance B immediately rejects revoked tokens
    const activeAfter = await authenticateActiveApiRequest(reqBefore);
    assert.equal(activeAfter.userId, null);
    assert.equal(activeAfter.errorResponse?.status, 401);
    const activeAfterJson = await activeAfter.errorResponse!.json();
    assert.equal(activeAfterJson.error.code, "TOKEN_REVOKED");

    const refreshRevCheck = await checkJwtRevocation(refreshToken, decodedRefresh);
    assert.equal(refreshRevCheck.revoked, true);
    assert.equal(refreshRevCheck.code, "TOKEN_REVOKED");

    // Assert NO raw JWT token is stored in Redis keys or values
    for (const [key, val] of sharedRedis.entries()) {
      assert.equal(key.includes(accessToken), false);
      assert.equal(val.includes(accessToken), false);
      assert.equal(key.includes(refreshToken), false);
      assert.equal(val.includes(refreshToken), false);
    }

    // 3. Global user revocation (password reset/change) invalidates older tokens across nodes
    const oldToken = signAccessToken({
      id: "user-1",
      email: "user1@example.com",
      role: "USER",
    });
    const decodedOld = verifyAccessToken(oldToken);
    await revokeAllUserJwtTokens("user-1");
    const oldCheck = await checkJwtRevocation(oldToken, decodedOld);
    assert.equal(oldCheck.revoked, true);
    assert.equal(oldCheck.code, "SESSION_REVOKED");

    // Wait >1s so next JWT `iat` (second resolution) is strictly after `revokedAtMs`
    await new Promise((r) => setTimeout(r, 1100));
    const newToken = signAccessToken({
      id: "user-1",
      email: "user1@example.com",
      role: "USER",
    });
    const decodedNew = verifyAccessToken(newToken);
    const newCheck = await checkJwtRevocation(newToken, decodedNew);
    assert.equal(newCheck.revoked, false);

    // 4. Fail-closed verification when Redis fails OR is unconfigured
    const prevAllow = process.env.ALLOW_INSECURE_LOCAL_NO_REDIS;
    delete process.env.ALLOW_INSECURE_LOCAL_NO_REDIS;
    try {
      setRedisClientForTesting(new FailingTestRedisClient());
      const failRateLimit = await checkDistributedRateLimit({
        namespace: "auth:login",
        identifier: "1.2.3.4",
        limit: 5,
        windowMs: 60_000,
      });
      assert.equal(failRateLimit.allowed, false);
      assert.equal(failRateLimit.statusCode, 503);
      assert.equal(failRateLimit.code, "RATE_LIMIT_UNAVAILABLE");

      const failAuth = await authenticateActiveApiRequest(
        new Request("http://node-b/api/v1/auth/me", {
          headers: { Authorization: `Bearer ${newToken}` },
        })
      );
      assert.equal(failAuth.userId, null);
      assert.equal(failAuth.errorResponse?.status, 503);
      const failAuthJson = await failAuth.errorResponse!.json();
      assert.equal(failAuthJson.error.code, "AUTH_SERVICE_UNAVAILABLE");

      setRedisClientForTesting(new UnconfiguredRedisClient());
      const unconfiguredRateLimit = await checkDistributedRateLimit({
        namespace: "auth:login",
        identifier: "1.2.3.4",
        limit: 5,
        windowMs: 60_000,
      });
      assert.equal(unconfiguredRateLimit.allowed, false);
      assert.equal(unconfiguredRateLimit.statusCode, 503);
    } finally {
      if (prevAllow !== undefined) process.env.ALLOW_INSECURE_LOCAL_NO_REDIS = prevAllow;
    }
  } finally {
    setRedisClientForTesting(null);
  }
  console.log("  -> PASS: Redis rate limiting, multi-node JWT revocation, hash-only storage, and fail-closed verified.");
}

async function main() {
  await runSuite1Otp();
  await runSuite2Egg7();
  await runSuite3ObjectStorage();
  await runSuite4RedisRateLimitAndJwtRevocation();
  console.log("\nALL 4 BLOCKED-ITEMS VERIFICATION SUITES PASSED!");
}

main().catch((err) => {
  console.error("TEST SUITE FAILED:", err);
  process.exit(1);
});
