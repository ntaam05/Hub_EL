// src/actions/user/feedback.ts
"use server";

import { requireActiveUserAction, requireAdminAction } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { submitFeedbackService } from "@/services/settings.service";

// USER GỬI GÓP Ý
export async function submitFeedbackAction(data: {
  userId?: string;
  userName?: string;
  content: string;
  category?: string;
}) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error, message: guard.error };
  }

  // Luôn lấy danh tính người dùng từ phiên đã xác thực, không tin userId/userName do client truyền
  const user = await prisma.user.findUnique({
    where: { id: guard.userId },
    select: { fullName: true, name: true },
  });
  const verifiedUserName =
    user?.fullName?.trim() || user?.name?.trim() || "Người dùng Hub-EL";

  return await submitFeedbackService(
    guard.userId,
    verifiedUserName,
    data?.content ?? "",
    data?.category
  );
}

// ADMIN LẤY DANH SÁCH GÓP Ý
export async function getFeedbacksAction() {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  try {
    const feedbacks = await prisma.feedback.findMany({
      orderBy: { createdAt: "desc" },
    });
    return { success: true, data: feedbacks };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// ADMIN ĐÁNH DẤU LÀ "ĐÃ ĐỌC"
export async function markFeedbackReadAction(id: number) {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  try {
    await prisma.feedback.update({
      where: { id },
      data: { status: "READ" },
    });
    revalidatePath("/admin/feedback");
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
