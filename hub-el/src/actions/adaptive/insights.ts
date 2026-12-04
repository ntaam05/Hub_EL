"use server";

import { auth } from "@/lib/auth";
import { isAdaptiveEnabled } from "@/lib/adaptive";
import {
  getAdaptiveOverview,
  getTopicHistory,
  isMasteryStatus,
  listUserTopics,
  TOPIC_SORTS,
  type TopicSort,
} from "@/services/adaptive/adaptive-query.service";

export type InsightsOverview = Awaited<ReturnType<typeof getAdaptiveOverview>>;
export type InsightsTopicPage = Awaited<ReturnType<typeof listUserTopics>>;
export type InsightsTopicHistory = NonNullable<Awaited<ReturnType<typeof getTopicHistory>>>;

export type InsightsErrorCode = "FEATURE_DISABLED" | "UNAUTHORIZED" | "INVALID_INPUT" | "NOT_FOUND" | "INTERNAL_ERROR";
export type InsightsResult<T> = { success: true; data: T } | { success: false; error: { code: InsightsErrorCode; message: string } };

const fail = <T>(code: InsightsErrorCode, message: string): InsightsResult<T> => ({ success: false, error: { code, message } });

async function withUser<T>(run: (userId: string) => Promise<InsightsResult<T>>): Promise<InsightsResult<T>> {
  if (!isAdaptiveEnabled()) return fail("FEATURE_DISABLED", "Tính năng phân tích học tập chưa được bật.");
  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) return fail("UNAUTHORIZED", "Vui lòng đăng nhập để xem phân tích học tập.");
    return await run(userId);
  } catch (error) {
    console.error("[adaptive] insights action:", error);
    return fail("INTERNAL_ERROR", "Không tải được dữ liệu phân tích. Vui lòng thử lại.");
  }
}

export async function getAdaptiveFeatureAction(): Promise<{ adaptive: boolean }> {
  return { adaptive: isAdaptiveEnabled() };
}

export async function getInsightsOverviewAction(): Promise<InsightsResult<InsightsOverview>> {
  return withUser(async (userId) => ({ success: true, data: await getAdaptiveOverview(userId) }));
}

export async function getInsightsTopicsAction(input: {
  status?: string | null;
  sort?: string | null;
  page?: number;
  limit?: number;
} = {}): Promise<InsightsResult<InsightsTopicPage>> {
  return withUser(async (userId) => {
    if (input.status && !isMasteryStatus(input.status)) return fail("INVALID_INPUT", "Trạng thái không hợp lệ.");
    if (input.sort && !TOPIC_SORTS.includes(input.sort as TopicSort)) return fail("INVALID_INPUT", "Cách sắp xếp không hợp lệ.");
    const page = Number.isInteger(input.page) && (input.page as number) > 0 ? input.page : 1;
    const limit = Number.isInteger(input.limit) && (input.limit as number) > 0 ? input.limit : 10;
    const data = await listUserTopics(userId, {
      status: input.status && isMasteryStatus(input.status) ? input.status : undefined,
      sort: (input.sort as TopicSort | null) ?? undefined,
      page,
      limit,
    });
    return { success: true, data };
  });
}

export async function getTopicHistoryAction(topicId: number): Promise<InsightsResult<InsightsTopicHistory>> {
  return withUser(async (userId) => {
    if (!Number.isInteger(topicId) || topicId <= 0) return fail("INVALID_INPUT", "Chủ đề không hợp lệ.");
    const data = await getTopicHistory(userId, topicId);
    if (!data) return fail("NOT_FOUND", "Không tìm thấy chủ đề.");
    return { success: true, data };
  });
}
