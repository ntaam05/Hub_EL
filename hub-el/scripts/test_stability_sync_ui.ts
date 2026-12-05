/**
 * Verification Suite for Hub-EL Stability, Realtime State Sync, Color Consistency & Layout Contract.
 * SAFETY: Strictly in-memory mocked Prisma & simulated browser EventTarget. ZERO DB writes.
 */

import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/prisma";
import { applyExpAndRewardsInTx, applyFixedRewardsInTx } from "@/lib/leveling";
import { rollGachaService } from "@/services/gacha.service";
import {
  USER_SYNC_EVENTS,
  applyUserProfileUpdate,
  applyUserStatsUpdate,
  dispatchAuthoritativeUserSync,
  type UserStatsUpdateDetail,
} from "@/lib/user-sync-events";
import {
  CARD_RARITY_TOKENS,
  CARD_STATUS_TOKENS,
  RARITY_ORDER,
  getCardRarityToken,
} from "@/lib/card-theme";

function installFakeWindow() {
  const target = new EventTarget();
  class FakeCustomEvent<T = unknown> extends Event {
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      super(type);
      this.detail = init?.detail as T;
    }
  }
  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevCustomEvent = g.CustomEvent;
  g.window = target;
  g.CustomEvent = FakeCustomEvent;
  return () => {
    if (prevWindow === undefined) delete g.window;
    else g.window = prevWindow;
    if (prevCustomEvent === undefined) delete g.CustomEvent;
    else g.CustomEvent = prevCustomEvent;
  };
}

function installMockPrisma() {
  const state = {
    user: {
      id: "sync-user-1",
      xp: 480,
      level: 1,
      freeCoins: 1000,
      premiumCoins: 0,
      aiTokens: 20,
      stardust: 50,
      pitySR: 0,
      pitySSR: 0,
      pityUR: 0,
      isPro: false,
      premiumExpiresAt: null as Date | null,
      gracePeriodEndsAt: null as Date | null,
      lastFreeGachaDate: null as Date | null,
      currentStreak: 3,
      highestStreak: 3,
      streakFreezes: 0,
      lastStudyDate: new Date(),
      lastDailyCoinGrant: new Date(),
    },
    userStats: {
      userId: "sync-user-1",
      totalGachaPulls: 0,
      totalCoinsSpent: 0,
      consecutiveDupes: 0,
    },
    cards: [
      {
        id: 18,
        title: "Kotagala",
        rarity: "R",
        imageUrl: "https://example.com/kotagala.jpg",
        wikiUrl: "https://en.wikipedia.org/?curid=30509719",
        contentText: "Kotagala is a small town in Sri Lanka.",
        chunkData: null as string | null,
        totalStars: 2,
      },
    ],
    inventory: [] as Array<{
      id: number;
      userId: string;
      cardId: number;
      acquiredAt: Date;
      source: string;
      isNew: boolean;
      currentStar: number;
      isCompleted: boolean;
    }>,
    coinTransactions: [] as Array<{ amount: number; reason: string }>,
    dailyStats: [] as Array<{ xpGained: number }>,
  };

  const mockClient: Record<string, unknown> = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === state.user.id ? { ...state.user } : null,
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; freeCoins?: { gte?: number } };
        data?: { freeCoins?: { decrement?: number } };
      }) => {
        if (where.id !== state.user.id) return { count: 0 };
        if (
          where.freeCoins?.gte !== undefined &&
          state.user.freeCoins < where.freeCoins.gte
        ) {
          return { count: 0 };
        }
        if (data?.freeCoins?.decrement) {
          state.user.freeCoins -= data.freeCoins.decrement;
        }
        return { count: 1 };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        if (where.id !== state.user.id) throw new Error("USER_NOT_FOUND");
        if (typeof data.xp === "number") state.user.xp = data.xp;
        if (typeof data.level === "number") state.user.level = data.level;
        if (typeof data.aiTokens === "number") state.user.aiTokens = data.aiTokens;
        else if (
          data.aiTokens &&
          typeof data.aiTokens === "object" &&
          "increment" in data.aiTokens
        ) {
          state.user.aiTokens += Number((data.aiTokens as { increment: number }).increment);
        }
        if (
          data.freeCoins &&
          typeof data.freeCoins === "object" &&
          "increment" in data.freeCoins
        ) {
          state.user.freeCoins += Number((data.freeCoins as { increment: number }).increment);
        }
        if (
          data.stardust &&
          typeof data.stardust === "object" &&
          "increment" in data.stardust
        ) {
          state.user.stardust += Number((data.stardust as { increment: number }).increment);
        }
        if (typeof data.pitySR === "number") state.user.pitySR = data.pitySR;
        if (typeof data.pitySSR === "number") state.user.pitySSR = data.pitySSR;
        if (typeof data.pityUR === "number") state.user.pityUR = data.pityUR;
        if (
          data.stats &&
          typeof data.stats === "object" &&
          "upsert" in data.stats
        ) {
          const upsert = (data.stats as {
            upsert: {
              update: {
                totalGachaPulls: { increment: number };
                totalCoinsSpent: { increment: number };
                consecutiveDupes: number;
              };
            };
          }).upsert;
          state.userStats.totalGachaPulls += upsert.update.totalGachaPulls.increment;
          state.userStats.totalCoinsSpent += upsert.update.totalCoinsSpent.increment;
          state.userStats.consecutiveDupes = upsert.update.consecutiveDupes;
        }
        return { ...state.user };
      },
    },
    userStats: {
      findUnique: async () => ({ ...state.userStats }),
    },
    wikiCard: {
      count: async ({ where }: { where?: { rarity?: string } }) =>
        where?.rarity
          ? state.cards.filter((c) => c.rarity === where.rarity).length
          : state.cards.length,
      findFirst: async ({ where }: { where?: { rarity?: string } }) => {
        const list = where?.rarity
          ? state.cards.filter((c) => c.rarity === where.rarity)
          : state.cards;
        return list[0] ?? null;
      },
    },
    userInventory: {
      findFirst: async () => null,
      findUnique: async ({
        where,
      }: {
        where: { userId_cardId: { userId: string; cardId: number } };
      }) =>
        state.inventory.find(
          (i) => i.userId === where.userId_cardId.userId && i.cardId === where.userId_cardId.cardId
        ) ?? null,
      create: async ({ data }: { data: { userId: string; cardId: number; source: string } }) => {
        const row = {
          id: state.inventory.length + 1,
          userId: data.userId,
          cardId: data.cardId,
          acquiredAt: new Date(),
          source: data.source,
          isNew: true,
          currentStar: 0,
          isCompleted: false,
        };
        state.inventory.push(row);
        return row;
      },
    },
    achievement: { findMany: async () => [] },
    userAchievement: { findMany: async () => [] },
    userTaskProgress: { findMany: async () => [], upsert: async () => ({}) },
    dailyTask: { findMany: async () => [] },
    dailyStat: {
      upsert: async ({ create }: { create: { xpGained: number } }) => {
        state.dailyStats.push({ xpGained: create.xpGained });
        return {};
      },
    },
    coinTransaction: {
      create: async ({ data }: { data: { amount: number; reason: string } }) => {
        state.coinTransactions.push({ amount: data.amount, reason: data.reason });
        return {};
      },
    },
  };

  Object.assign(prisma, mockClient);
  (prisma as unknown as { $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T> }).$transaction =
    async (fn) => fn(mockClient);

  return { state, mockClient };
}

async function runSuiteD1RealtimeSync() {
  console.log("=== Suite D1: Realtime State Sync ===");
  const restoreWindow = installFakeWindow();
  const { state, mockClient } = installMockPrisma();
  const origRandom = Math.random;

  try {
    let headerUser = { ...state.user };
    let sidebarUser = { ...state.user };
    let statsModalData = {
      user: { ...state.user },
      inventoryCount: 0,
      lastAwakenedStar: 0,
    };
    let inventoryRefreshes = 0;
    let statsDispatchCount = 0;
    let profileDispatchCount = 0;

    const onStats = (e: Event) => {
      statsDispatchCount++;
      const detail = (e as CustomEvent<UserStatsUpdateDetail>).detail;
      headerUser = applyUserStatsUpdate(headerUser, detail);
      sidebarUser = applyUserStatsUpdate(sidebarUser, detail);
      statsModalData = {
        ...statsModalData,
        user: applyUserStatsUpdate(statsModalData.user, detail),
      };
    };
    const onProfile = (e: Event) => {
      profileDispatchCount++;
      const detail = (e as CustomEvent<Record<string, unknown>>).detail;
      headerUser = applyUserProfileUpdate(headerUser, detail);
      sidebarUser = applyUserProfileUpdate(sidebarUser, detail);
      statsModalData = {
        ...statsModalData,
        user: applyUserProfileUpdate(statsModalData.user, detail),
      };
    };
    const onInventory = (e: Event) => {
      inventoryRefreshes++;
      const detail = (e as CustomEvent<{ awakenedStars?: number }>).detail;
      statsModalData.inventoryCount = state.inventory.length;
      if (typeof detail?.awakenedStars === "number") {
        statsModalData.lastAwakenedStar = detail.awakenedStars;
      }
    };

    window.addEventListener(USER_SYNC_EVENTS.STATS, onStats);
    window.addEventListener(USER_SYNC_EVENTS.PROFILE, onProfile);
    window.addEventListener(USER_SYNC_EVENTS.INVENTORY, onInventory);

    // 1. Quay Gacha thành công -> Header, Sidebar, StatsModal đổi ngay, không double deduction
    Math.random = () => 0.35; // Rarity R -> Kotagala
    const roll1 = await rollGachaService(state.user.id, 1);
    assert.equal(roll1.success, true);
    assert.equal(roll1.data?.summary.remainingCoins, 900);
    dispatchAuthoritativeUserSync({
      profile: {
        freeCoins: roll1.data!.summary.remainingCoins,
        stardust: roll1.data!.summary.totalStardust,
        pitySR: roll1.data!.summary.pitySR,
        pitySSR: roll1.data!.summary.pitySSR,
        pityUR: roll1.data!.summary.pityUR,
      },
      refreshInventory: true,
      inventoryDetail: { source: "gacha", cardIds: [18] },
    });

    assert.equal(headerUser.freeCoins, 900);
    assert.equal(sidebarUser.freeCoins, 900);
    assert.equal(statsModalData.user.freeCoins, 900);
    assert.equal(statsModalData.user.stardust, 50);
    assert.equal(statsModalData.inventoryCount, 1);
    assert.equal(profileDispatchCount, 1);
    assert.equal(statsDispatchCount, 0, "Authoritative profile sync must not double-dispatch stats delta");
    assert.equal(inventoryRefreshes, 1);

    // 2. Quay trùng -> stardust tăng & inventory giữ đồng bộ
    const roll2 = await rollGachaService(state.user.id, 1);
    assert.equal(roll2.success, true);
    assert.equal(roll2.data?.rolls[0]?.isNew, false);
    assert.equal(roll2.data?.summary.remainingCoins, 800);
    assert.equal(roll2.data?.summary.totalStardust, 55);
    dispatchAuthoritativeUserSync({
      profile: {
        freeCoins: roll2.data!.summary.remainingCoins,
        stardust: roll2.data!.summary.totalStardust,
        pitySR: roll2.data!.summary.pitySR,
        pitySSR: roll2.data!.summary.pitySSR,
        pityUR: roll2.data!.summary.pityUR,
      },
      refreshInventory: true,
      inventoryDetail: { source: "gacha", cardIds: [18] },
    });
    assert.equal(headerUser.freeCoins, 800);
    assert.equal(statsModalData.user.stardust, 55);
    assert.equal(inventoryRefreshes, 2);

    // 3. Quay Gacha thất bại (không đủ Xu) -> stats client không đổi
    const prevCoins = state.user.freeCoins;
    state.user.freeCoins = 50;
    const failedRoll = await rollGachaService(state.user.id, 1);
    assert.equal(failedRoll.success, false);
    assert.equal(failedRoll.code, "INSUFFICIENT_COINS");
    // Client does not dispatch on failure
    assert.equal(headerUser.freeCoins, 800);
    assert.equal(sidebarUser.freeCoins, 800);
    assert.equal(statsModalData.user.freeCoins, 800);
    state.user.freeCoins = prevCoins;

    // 4. Hoàn thành Wiki study (applyExpAndRewardsInTx có lên cấp + hồi năng lượng)
    // User đang có xp=480, level=1 (reqXp=520), freeCoins=800, aiTokens=20
    const wikiReward = await applyExpAndRewardsInTx(
      mockClient as unknown as Parameters<typeof applyExpAndRewardsInTx>[0],
      state.user.id,
      100, // finalExp=100 -> 480+100=580 >= 520 -> level 2, xp=60, energy += maxEnergy(2,false)=55 -> 75
      25
    );
    assert.equal(wikiReward.success, true);
    assert.equal(wikiReward.userStats.level, 2);
    assert.equal(wikiReward.userStats.xp, 60);
    assert.equal(wikiReward.userStats.freeCoins, 825);
    assert.equal(wikiReward.userStats.aiTokens, 75);

    dispatchAuthoritativeUserSync({
      profile: wikiReward.userStats,
      statsDelta: { xpDelta: 100, coinsDelta: 25 }, // Must be suppressed because authoritative profile exists!
      refreshInventory: true,
      inventoryDetail: { source: "wiki-study", cardId: 18, awakenedStars: 1 },
      quizCompleted: true,
    });
    assert.equal(headerUser.level, 2);
    assert.equal(headerUser.xp, 60);
    assert.equal(headerUser.freeCoins, 825);
    assert.equal(headerUser.aiTokens, 75);
    assert.equal(sidebarUser.level, 2);
    assert.equal(sidebarUser.xp, 60);
    assert.equal(statsModalData.user.level, 2);
    assert.equal(statsModalData.user.freeCoins, 825);
    assert.equal(statsModalData.lastAwakenedStar, 1);
    assert.equal(statsDispatchCount, 0, "Must not double-apply statsDelta when profile is supplied");

    // 5. Hoàn thành Video/Task fixed reward (applyFixedRewardsInTx)
    const fixedReward = await applyFixedRewardsInTx(
      mockClient as unknown as Parameters<typeof applyFixedRewardsInTx>[0],
      state.user.id,
      { xpDelta: 50, coinsDelta: 50, coinReason: "Test fixed reward" }
    );
    assert.equal(fixedReward.userStats?.xp, 110);
    assert.equal(fixedReward.userStats?.freeCoins, 875);
    dispatchAuthoritativeUserSync({
      profile: fixedReward.userStats,
    });
    assert.equal(headerUser.xp, 110);
    assert.equal(headerUser.freeCoins, 875);
    assert.equal(sidebarUser.freeCoins, 875);
    assert.equal(statsModalData.user.freeCoins, 875);

    // 6. applyUserProfileUpdate ignores undefined keys
    const preserved = applyUserProfileUpdate(headerUser, {
      freeCoins: 999,
      stardust: undefined,
    });
    assert.equal(preserved.freeCoins, 999);
    assert.equal(preserved.stardust, 55);

    window.removeEventListener(USER_SYNC_EVENTS.STATS, onStats);
    window.removeEventListener(USER_SYNC_EVENTS.PROFILE, onProfile);
    window.removeEventListener(USER_SYNC_EVENTS.INVENTORY, onInventory);
  } finally {
    Math.random = origRandom;
    restoreWindow();
  }
  console.log("  -> PASS: All 7 Realtime State Sync checks passed.");
}

async function runSuiteD2ColorConsistency() {
  console.log("=== Suite D2: Color Consistency ===");
  for (const rarity of RARITY_ORDER) {
    const token = getCardRarityToken(rarity);
    assert.equal(token.key, rarity);
    assert.ok(token.hex.startsWith("#"));
    assert.ok(token.textClass.length > 0);
    assert.ok(token.borderClass.length > 0);
    assert.ok(token.badgeClass.length > 0);
    assert.ok(token.barClass.length > 0);
    assert.ok(CARD_RARITY_TOKENS[rarity]);
  }
  assert.ok(getCardRarityToken("LR").textClass.includes("teal"));
  assert.ok(getCardRarityToken("MR").borderClass.includes("pink"));
  assert.ok(CARD_STATUS_TOKENS.newBadge.includes("bg-red-500"));
  assert.ok(CARD_STATUS_TOKENS.studiedBadge.includes("green"));

  const rootDir = process.cwd();
  const filesToCheck = [
    "src/components/ui/wiki-card-3d.tsx",
    "src/components/features/gacha/exchange-modal.tsx",
    "src/components/features/gacha/info-modal.tsx",
    "src/components/modals/stats-modal.tsx",
    "src/app/(main)/social/page.tsx",
    "src/app/(main)/wiki-manager/page.tsx",
    "src/app/(main)/gacha/page.tsx",
  ];
  for (const rel of filesToCheck) {
    const src = await fs.readFile(path.join(rootDir, rel), "utf8");
    assert.ok(src.includes("@/lib/card-theme"), `${rel} must import @/lib/card-theme`);
    assert.equal(
      src.includes('MR: "bg-emerald-500"'),
      false,
      `${rel} must not contain mismatched MR emerald color`
    );
  }

  const infoModalSrc = await fs.readFile(
    path.join(rootDir, "src/components/features/gacha/info-modal.tsx"),
    "utf8"
  );
  assert.equal(
    infoModalSrc.includes('rank: "LR"') && infoModalSrc.includes("text-pink-600"),
    false,
    "info-modal.tsx must use teal LR token instead of pink"
  );
  console.log("  -> PASS: All 7 rarity tokens and 7 UI consumers verified.");
}

async function runSuiteD3LayoutContract() {
  console.log("=== Suite D3: Layout & Overflow Static Contract ===");
  const rootDir = process.cwd();

  const layoutSrc = await fs.readFile(path.join(rootDir, "src/app/(main)/layout.tsx"), "utf8");
  assert.ok(layoutSrc.includes("h-dvh"), "MainLayout must use h-dvh");
  assert.ok(layoutSrc.includes("flex-1 min-h-0"), "MainLayout <main> must have min-h-0");

  const noCalc64Files = [
    "src/app/(main)/gacha/page.tsx",
    "src/app/(main)/vocabulary/page.tsx",
    "src/app/(main)/leaderboard/page.tsx",
    "src/app/(main)/wiki-manager/page.tsx",
    "src/app/(main)/achievements/page.tsx",
  ];
  for (const rel of noCalc64Files) {
    const src = await fs.readFile(path.join(rootDir, rel), "utf8");
    assert.equal(
      src.includes("calc(100vh-64px)"),
      false,
      `${rel} must not hardcode calc(100vh-64px) against 80px header`
    );
  }

  const statsModalSrc = await fs.readFile(
    path.join(rootDir, "src/components/modals/stats-modal.tsx"),
    "utf8"
  );
  assert.equal(statsModalSrc.includes("top-16"), false, "stats-modal.tsx must use top-20");
  assert.equal(
    statsModalSrc.includes("lg:overflow-hidden"),
    false,
    "stats-modal.tsx must allow scrolling on compact desktop heights"
  );

  const exchangeModalSrc = await fs.readFile(
    path.join(rootDir, "src/components/features/gacha/exchange-modal.tsx"),
    "utf8"
  );
  assert.equal(exchangeModalSrc.includes("top-16"), false, "exchange-modal.tsx must use top-20");

  const inventoryTabSrc = await fs.readFile(
    path.join(rootDir, "src/components/features/gacha/inventory-tab.tsx"),
    "utf8"
  );
  assert.equal(inventoryTabSrc.includes("h-[92vh]"), false, "inventory-tab.tsx must not use h-[92vh]");

  const infoModalSrc = await fs.readFile(
    path.join(rootDir, "src/components/features/gacha/info-modal.tsx"),
    "utf8"
  );
  assert.equal(infoModalSrc.includes("lg:overflow-hidden"), false, "info-modal.tsx must allow scroll when needed");

  console.log("  -> PASS: All layout shell, modal offset, and scroll contracts verified.");
}

async function main() {
  await runSuiteD1RealtimeSync();
  await runSuiteD2ColorConsistency();
  await runSuiteD3LayoutContract();
  console.log("\nALL STABILITY, REALTIME SYNC & UI CONSISTENCY TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
