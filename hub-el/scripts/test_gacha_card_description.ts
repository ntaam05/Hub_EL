import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";

import { prisma } from "@/lib/prisma";
import {
  MISSING_CARD_DESCRIPTION,
  getDisplayWikiCardDescription,
  resolveWikiCardDescription,
} from "@/lib/wiki-card-description";
import {
  rollGachaService,
  getGachaExchangeService,
  exchangeGachaCardService,
  getGachaHistoryService,
} from "@/services/gacha.service";

interface RealCardSnapshot {
  id: number;
  title: string;
  rarity: string;
  imageUrl: string | null;
  wikiUrl: string | null;
  contentText: string | null;
  chunkData: string | null;
  totalStars: number;
  awakenedStars: number;
}

function createMockEnv(cards: RealCardSnapshot[]) {
  const state = {
    user: {
      id: "mock-user-1",
      freeCoins: 5000,
      stardust: 5000,
      pitySR: 0,
      pitySSR: 0,
      pityUR: 0,
      isPro: false,
      premiumExpiresAt: null as Date | null,
      lastFreeGachaDate: null as Date | null,
    },
    userStats: new Map<
      string,
      { userId: string; totalGachaPulls: number; totalCoinsSpent: number; consecutiveDupes: number }
    >(),
    wikiCards: cards.map((c) => ({ ...c })),
    userInventory: [] as Array<{
      id: number;
      userId: string;
      cardId: number;
      acquiredAt: Date;
      source: string;
      isNew: boolean;
      currentStar: number;
      isCompleted: boolean;
    }>,
    achievements: [{ id: 77, code: "EGG_7" }],
    userAchievements: [] as Array<{ id: number; userId: string; achievementId: number }>,
    throwDbError: false,
  };

  const mockClient: Record<string, unknown> = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        if (where.id === state.user.id) return { ...state.user };
        return null;
      },
      updateMany: async ({ data }: { data?: { freeCoins?: { decrement?: number }; stardust?: { decrement?: number } } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        if (data?.freeCoins?.decrement) state.user.freeCoins -= data.freeCoins.decrement;
        if (data?.stardust?.decrement) state.user.stardust -= data.stardust.decrement;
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
          stardust?: { increment?: number };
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
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        if (where.id !== state.user.id) throw new Error("USER_NOT_FOUND");
        if (typeof data.pitySR === "number") state.user.pitySR = data.pitySR;
        if (typeof data.pitySSR === "number") state.user.pitySSR = data.pitySSR;
        if (typeof data.pityUR === "number") state.user.pityUR = data.pityUR;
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
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        return state.userStats.get(where.userId) ?? null;
      },
    },
    wikiCard: {
      count: async ({ where }: { where?: { rarity?: string } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        if (!where?.rarity) return state.wikiCards.length;
        return state.wikiCards.filter((c) => c.rarity === where.rarity).length;
      },
      findFirst: async ({ where, skip = 0 }: { where?: { rarity?: string }; skip?: number }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        const list = where?.rarity
          ? state.wikiCards.filter((c) => c.rarity === where.rarity)
          : state.wikiCards;
        return list[skip] ?? null;
      },
      findUnique: async ({ where }: { where: { id: number } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        return state.wikiCards.find((c) => c.id === where.id) ?? null;
      },
      findMany: async ({
        where,
      }: {
        where?: { NOT?: { owners?: { some?: { userId?: string } } } };
      }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        const excludedUserId = where?.NOT?.owners?.some?.userId;
        if (excludedUserId) {
          const ownedIds = new Set(
            state.userInventory.filter((i) => i.userId === excludedUserId).map((i) => i.cardId)
          );
          return state.wikiCards.filter((c) => !ownedIds.has(c.id));
        }
        return state.wikiCards;
      },
    },
    userInventory: {
      count: async ({ where }: { where: { userId: string } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        return state.userInventory.filter((i) => i.userId === where.userId).length;
      },
      findFirst: async () => null,
      findUnique: async ({
        where,
      }: {
        where: { userId_cardId: { userId: string; cardId: number } };
      }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        return (
          state.userInventory.find(
            (i) => i.userId === where.userId_cardId.userId && i.cardId === where.userId_cardId.cardId
          ) ?? null
        );
      },
      findMany: async ({ where }: { where: { userId: string } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
        return state.userInventory
          .filter((i) => i.userId === where.userId)
          .map((inv) => ({
            ...inv,
            card: state.wikiCards.find((c) => c.id === inv.cardId)!,
          }));
      },
      create: async ({ data }: { data: { userId: string; cardId: number; source: string } }) => {
        if (state.throwDbError) throw new Error("SIMULATED_DB_FAILURE");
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
      findMany: async () => state.achievements,
    },
    userAchievement: {
      findMany: async () => [],
      create: async () => ({ id: 1 }),
    },
    userTaskProgress: {
      findMany: async () => [],
      upsert: async () => ({}),
    },
    dailyTask: {
      findMany: async () => [],
    },
  };

  Object.assign(prisma, mockClient);
  (prisma as unknown as { $transaction: <T>(fn: (tx: unknown) => Promise<T>) => Promise<T> }).$transaction =
    async (fn) => fn(mockClient);

  return state;
}

async function main() {
  console.log("=== Part 1: Read-only DB check (Kotagala + second card) ===");
  const countBefore = await prisma.wikiCard.count();
  const kotagala = await prisma.wikiCard.findFirst({
    where: { title: "Kotagala" },
    select: {
      id: true,
      title: true,
      rarity: true,
      imageUrl: true,
      wikiUrl: true,
      contentText: true,
      chunkData: true,
      totalStars: true,
      awakenedStars: true,
    },
  });
  const secondCard = await prisma.wikiCard.findFirst({
    where: { id: { not: kotagala?.id ?? 0 }, rarity: "SSR" },
    orderBy: { id: "asc" },
    select: {
      id: true,
      title: true,
      rarity: true,
      imageUrl: true,
      wikiUrl: true,
      contentText: true,
      chunkData: true,
      totalStars: true,
      awakenedStars: true,
    },
  });
  const countAfter = await prisma.wikiCard.count();

  assert.equal(countBefore, countAfter, "WikiCard count must remain unchanged");
  assert.ok(kotagala, "Kotagala card must exist in DB");
  assert.ok(secondCard, "Second card must exist in DB");
  assert.ok(kotagala.contentText && kotagala.contentText.trim().length > 0, "Kotagala must have contentText in DB");
  assert.ok(secondCard.contentText && secondCard.contentText.trim().length > 0, "Second card must have contentText in DB");

  const kotagalaSnapshot: RealCardSnapshot = { ...kotagala };
  const secondCardSnapshot: RealCardSnapshot = { ...secondCard };
  await prisma.$disconnect();

  console.log(`  -> Read-only verified: Kotagala (#${kotagalaSnapshot.id}, ${kotagalaSnapshot.rarity}, ${kotagalaSnapshot.contentText?.length} chars) & ${secondCardSnapshot.title} (#${secondCardSnapshot.id}, ${secondCardSnapshot.rarity}).`);

  console.log("=== Part 2: Helper & In-Memory Mocked Gacha Service Tests (0 DB writes) ===");
  const chunkFallbackCard: RealCardSnapshot = {
    id: 9001,
    title: "Chunk Fallback Card",
    rarity: "SR",
    imageUrl: null,
    wikiUrl: null,
    contentText: "   ",
    chunkData: JSON.stringify(["Mô tả lấy từ chunkData khi contentText rỗng."]),
    totalStars: 3,
    awakenedStars: 0,
  };
  const emptyCard: RealCardSnapshot = {
    id: 9002,
    title: "Empty Description Card",
    rarity: "UR",
    imageUrl: null,
    wikiUrl: null,
    contentText: null,
    chunkData: null,
    totalStars: 5,
    awakenedStars: 0,
  };

  assert.equal(
    resolveWikiCardDescription(kotagalaSnapshot),
    kotagalaSnapshot.contentText?.trim()
  );
  assert.equal(
    resolveWikiCardDescription(chunkFallbackCard),
    "Mô tả lấy từ chunkData khi contentText rỗng."
  );
  assert.equal(resolveWikiCardDescription(emptyCard), null);
  assert.equal(getDisplayWikiCardDescription(emptyCard), MISSING_CARD_DESCRIPTION);

  const state = createMockEnv([
    kotagalaSnapshot,
    secondCardSnapshot,
    chunkFallbackCard,
    emptyCard,
  ]);

  const origRandom = Math.random;
  try {
    // 1. Quay được KOTAGALA (R) lần đầu -> thẻ mới
    Math.random = () => 0.35; // roll = 35 -> rarity R (chỉ có Kotagala)
    const rollNewKota = await rollGachaService("mock-user-1", 1);
    assert.equal(rollNewKota.success, true);
    assert.equal(rollNewKota.data?.rolls[0]?.isNew, true);
    assert.equal(rollNewKota.data?.rolls[0]?.card.title, "Kotagala");
    assert.equal(
      rollNewKota.data?.rolls[0]?.card.contentText,
      kotagalaSnapshot.contentText?.trim()
    );
    assert.notEqual(
      rollNewKota.data?.rolls[0]?.card.contentText,
      "Dữ liệu đang được cập nhật..."
    );

    // 2. Quay trùng KOTAGALA (thẻ đã sở hữu, giả lập đã nâng 2 sao)
    const invKota = state.userInventory.find((i) => i.cardId === kotagalaSnapshot.id);
    assert.ok(invKota);
    invKota.currentStar = 2;

    const rollOwnedKota = await rollGachaService("mock-user-1", 1);
    assert.equal(rollOwnedKota.success, true);
    assert.equal(rollOwnedKota.data?.rolls[0]?.isNew, false);
    assert.equal(rollOwnedKota.data?.rolls[0]?.card.awakenedStars, 2);
    assert.equal(
      rollOwnedKota.data?.rolls[0]?.card.contentText,
      kotagalaSnapshot.contentText?.trim()
    );

    // 3. Quay được thẻ thứ 2 (SSR) -> hiển thị đúng contentText thật
    Math.random = () => 0.03; // roll = 3 -> rarity SSR (chỉ có secondCardSnapshot)
    const rollSecond = await rollGachaService("mock-user-1", 1);
    assert.equal(rollSecond.success, true);
    assert.equal(rollSecond.data?.rolls[0]?.card.title, secondCardSnapshot.title);
    assert.equal(
      rollSecond.data?.rolls[0]?.card.contentText,
      secondCardSnapshot.contentText?.trim()
    );

    // 4. Lịch sử / Kho thẻ đã sở hữu (getGachaHistoryService)
    const historyRes = await getGachaHistoryService("mock-user-1", { page: 1, limit: 20 });
    assert.equal(historyRes.success, true);
    const historyKota = historyRes.data?.items.find((x) => x.card.id === kotagalaSnapshot.id);
    const historySecond = historyRes.data?.items.find((x) => x.card.id === secondCardSnapshot.id);
    assert.equal(historyKota?.card.contentText, kotagalaSnapshot.contentText?.trim());
    assert.equal(historySecond?.card.contentText, secondCardSnapshot.contentText?.trim());

    // 5. Tiệm đổi bụi sao (getGachaExchangeService & exchangeGachaCardService)
    const exchangeListRes = await getGachaExchangeService("mock-user-1");
    assert.equal(exchangeListRes.success, true);
    const chunkCardInShop = exchangeListRes.data?.unownedCards.find((c) => c.id === chunkFallbackCard.id);
    const emptyCardInShop = exchangeListRes.data?.unownedCards.find((c) => c.id === emptyCard.id);
    assert.equal(chunkCardInShop?.contentText, "Mô tả lấy từ chunkData khi contentText rỗng.");
    assert.equal(emptyCardInShop?.contentText, null);

    const exchangeExecRes = await exchangeGachaCardService("mock-user-1", chunkFallbackCard.id);
    assert.equal(exchangeExecRes.success, true);
    assert.equal(
      exchangeExecRes.data?.card.contentText,
      "Mô tả lấy từ chunkData khi contentText rỗng."
    );

    // 6. Mô phỏng lỗi API / DB -> trả lỗi sạch, không reject/loading vô hạn
    state.throwDbError = true;
    const errRoll = await rollGachaService("mock-user-1", 1);
    const errList = await getGachaExchangeService("mock-user-1");
    const errExchange = await exchangeGachaCardService("mock-user-1", emptyCard.id);
    const errHistory = await getGachaHistoryService("mock-user-1");
    assert.equal(errRoll.success, false);
    assert.ok(errRoll.message);
    assert.equal(errList.success, false);
    assert.ok(errList.message);
    assert.equal(errExchange.success, false);
    assert.ok(errExchange.message);
    assert.equal(errHistory.success, false);
    assert.ok(errHistory.message);
  } finally {
    Math.random = origRandom;
    state.throwDbError = false;
  }
  console.log("  -> PASS: New/owned Kotagala, second card, chunk fallback, empty fallback, and API error paths verified.");

  console.log("=== Part 3: Static Verification on Client Components ===");
  const rootDir = process.cwd();
  const gachaPageSrc = await fs.readFile(path.join(rootDir, "src/app/(main)/gacha/page.tsx"), "utf8");
  const exchangeModalSrc = await fs.readFile(
    path.join(rootDir, "src/components/features/gacha/exchange-modal.tsx"),
    "utf8"
  );
  const inventoryTabSrc = await fs.readFile(
    path.join(rootDir, "src/components/features/gacha/inventory-tab.tsx"),
    "utf8"
  );
  const wikiCard3dSrc = await fs.readFile(
    path.join(rootDir, "src/components/ui/wiki-card-3d.tsx"),
    "utf8"
  );

  assert.equal(
    gachaPageSrc.includes("Dữ liệu đang được cập nhật"),
    false,
    "gacha/page.tsx must not contain hardcoded loading placeholder"
  );
  assert.equal(
    exchangeModalSrc.includes("Dữ liệu đang được cập nhật"),
    false,
    "exchange-modal.tsx must not contain hardcoded loading placeholder"
  );
  assert.ok(exchangeModalSrc.includes("finally"), "exchange-modal.tsx must reset loading in finally");
  assert.ok(exchangeModalSrc.includes("Thử lại"), "exchange-modal.tsx must provide retry UI on error");
  assert.ok(inventoryTabSrc.includes("finally"), "inventory-tab.tsx must reset loading in finally");
  assert.ok(inventoryTabSrc.includes("Thử lại"), "inventory-tab.tsx must provide retry UI on error");
  assert.ok(
    wikiCard3dSrc.includes("getDisplayWikiCardDescription"),
    "wiki-card-3d.tsx must use getDisplayWikiCardDescription"
  );

  console.log("  -> PASS: Client components clean and protected against infinite loading.");
  console.log("\nALL GACHA CARD DESCRIPTION TESTS PASSED!");
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
