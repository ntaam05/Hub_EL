import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const NOTIFICATION_CATEGORY = {
  REWARD: "REWARD",
  LEARNING: "LEARNING",
  STORE: "STORE",
  SOCIAL: "SOCIAL",
  SYSTEM: "SYSTEM",
} as const;

export type NotificationCategory =
  (typeof NOTIFICATION_CATEGORY)[keyof typeof NOTIFICATION_CATEGORY];

export const VALID_NOTIFICATION_CATEGORIES = new Set<string>(
  Object.values(NOTIFICATION_CATEGORY)
);

export interface NotificationItem {
  id: number;
  userId: string;
  category: NotificationCategory;
  type: string;
  title: string;
  message: string;
  actionUrl: string | null;
  metadata: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: string;
}

export interface CreateNotificationInput {
  userId: string;
  category: NotificationCategory;
  type: string;
  title: string;
  message: string;
  actionUrl?: string | null;
  metadata?: Record<string, unknown> | null;
}

interface RawNotificationRow {
  id: number;
  userId: string;
  category: string;
  type: string;
  title: string;
  message: string;
  actionUrl: string | null;
  metadataJson: string | null;
  isRead: boolean | number;
  createdAt: Date;
}

function mapRow(row: RawNotificationRow): NotificationItem {
  let metadata: Record<string, unknown> | null = null;
  if (row.metadataJson) {
    try {
      const parsed = JSON.parse(row.metadataJson);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      metadata = null;
    }
  }
  const cat = VALID_NOTIFICATION_CATEGORIES.has(row.category)
    ? (row.category as NotificationCategory)
    : NOTIFICATION_CATEGORY.SYSTEM;
  return {
    id: Number(row.id),
    userId: row.userId,
    category: cat,
    type: row.type,
    title: row.title,
    message: row.message,
    actionUrl: row.actionUrl ?? null,
    metadata,
    isRead: Boolean(row.isRead),
    createdAt:
      row.createdAt instanceof Date
        ? row.createdAt.toISOString()
        : new Date(row.createdAt).toISOString(),
  };
}

async function isCategoryAllowed(
  userId: string,
  category: NotificationCategory
): Promise<boolean> {
  // SYSTEM & REWARD (report result, security, purchases) always allowed unless explicitly muted
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationSettings: true },
    });
    if (!user?.notificationSettings) return true;
    const settings = JSON.parse(user.notificationSettings) as Record<string, unknown>;
    if (settings.muteAll === true) return false;
    if (category === NOTIFICATION_CATEGORY.SOCIAL && settings.social === false) return false;
    if (category === NOTIFICATION_CATEGORY.LEARNING && settings.learning === false) return false;
    if (category === NOTIFICATION_CATEGORY.REWARD && settings.rewards === false) return false;
    if (category === NOTIFICATION_CATEGORY.STORE && settings.store === false) return false;
    return true;
  } catch {
    return true;
  }
}

function emitRealtimeNotification(userId: string, item: NotificationItem): void {
  try {
    const io = (globalThis as unknown as { io?: { to: (room: string) => { emit: (ev: string, payload: unknown) => void } } }).io;
    if (io) {
      io.to(userId).emit("notification:new", item);
    }
  } catch {
    // Ignore socket emit errors in non-server contexts
  }
}

export async function createNotification(
  input: CreateNotificationInput
): Promise<NotificationItem | null> {
  const userId = input.userId?.trim();
  if (!userId) return null;

  const allowed = await isCategoryAllowed(userId, input.category);
  if (!allowed) return null;

  const title = input.title.trim().slice(0, 200);
  const message = input.message.trim().slice(0, 1000);
  const actionUrl = input.actionUrl ? input.actionUrl.trim().slice(0, 300) : null;
  const metadataJson = input.metadata ? JSON.stringify(input.metadata) : null;
  const now = new Date();

  const rows = await prisma.$queryRaw<RawNotificationRow[]>(Prisma.sql`
    INSERT INTO notifications (userId, category, type, title, message, actionUrl, metadataJson, isRead, createdAt)
    OUTPUT INSERTED.id, INSERTED.userId, INSERTED.category, INSERTED.type, INSERTED.title, INSERTED.message, INSERTED.actionUrl, INSERTED.metadataJson, INSERTED.isRead, INSERTED.createdAt
    VALUES (${userId}, ${input.category}, ${input.type}, ${title}, ${message}, ${actionUrl}, ${metadataJson}, ${false}, ${now})
  `);

  const created = rows[0] ? mapRow(rows[0]) : null;
  if (created) {
    emitRealtimeNotification(userId, created);
  }
  return created;
}

export async function createNotificationSafely(
  input: CreateNotificationInput
): Promise<NotificationItem | null> {
  try {
    return await createNotification(input);
  } catch (error) {
    console.error("[notifications] createNotificationSafely:", error);
    return null;
  }
}

export async function listUserNotifications(
  userId: string,
  options: {
    category?: string | null;
    unreadOnly?: boolean;
    page?: number;
    limit?: number;
  } = {}
): Promise<{
  items: NotificationItem[];
  unreadCount: number;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const page = Math.max(1, Math.floor(options.page ?? 1));
  const limit = Math.min(50, Math.max(1, Math.floor(options.limit ?? 20)));
  const offset = (page - 1) * limit;
  const category =
    options.category && VALID_NOTIFICATION_CATEGORIES.has(options.category)
      ? options.category
      : null;
  const unreadOnly = Boolean(options.unreadOnly);

  const whereParts: Prisma.Sql[] = [Prisma.sql`userId = ${userId}`];
  if (category) whereParts.push(Prisma.sql`category = ${category}`);
  if (unreadOnly) whereParts.push(Prisma.sql`isRead = 0`);
  const whereClause = Prisma.join(whereParts, " AND ");

  const [rows, totalRows, unreadRows] = await Promise.all([
    prisma.$queryRaw<RawNotificationRow[]>(Prisma.sql`
      SELECT id, userId, category, type, title, message, actionUrl, metadataJson, isRead, createdAt
      FROM notifications
      WHERE ${whereClause}
      ORDER BY createdAt DESC, id DESC
      OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
    `),
    prisma.$queryRaw<Array<{ cnt: number }>>(Prisma.sql`
      SELECT COUNT(*) AS cnt FROM notifications WHERE ${whereClause}
    `),
    prisma.$queryRaw<Array<{ cnt: number }>>(Prisma.sql`
      SELECT COUNT(*) AS cnt FROM notifications WHERE userId = ${userId} AND isRead = 0
    `),
  ]);

  const total = Number(totalRows[0]?.cnt ?? 0);
  const unreadCount = Number(unreadRows[0]?.cnt ?? 0);

  return {
    items: rows.map(mapRow),
    unreadCount,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function markNotificationRead(userId: string, id: number): Promise<boolean> {
  const affected = await prisma.$executeRaw(Prisma.sql`
    UPDATE notifications SET isRead = 1 WHERE id = ${id} AND userId = ${userId}
  `);
  return affected > 0;
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  return prisma.$executeRaw(Prisma.sql`
    UPDATE notifications SET isRead = 1 WHERE userId = ${userId} AND isRead = 0
  `);
}

export async function deleteNotification(userId: string, id: number): Promise<boolean> {
  const affected = await prisma.$executeRaw(Prisma.sql`
    DELETE FROM notifications WHERE id = ${id} AND userId = ${userId}
  `);
  return affected > 0;
}
