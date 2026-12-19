"use server";

import { requireAdminAction } from "@/lib/auth-guard";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";

// ==========================================
// 1. QUẢN LÝ BÁO CÁO CỦA NGƯỜI DÙNG (REPORTS)
// ==========================================

// Lấy danh sách báo cáo (ĐÃ GỘP THEO VIDEO VÀ SẮP XẾP SỐ LƯỢNG)
export async function getPendingReportsAction() {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  try {
    // 1. Lấy toàn bộ báo cáo PENDING
    const rawReports = await prisma.reportedVideo.findMany({
      where: { status: "PENDING" },
      orderBy: { createdAt: 'desc' }
    });

    // 2. Gộp các báo cáo trùng videoId
    const grouped: Record<string, any> = {};
    rawReports.forEach(report => {
      if (!grouped[report.videoId]) {
        grouped[report.videoId] = {
          videoId: report.videoId,
          title: report.title,
          channelName: report.channelName,
          reportCount: 0, // Bộ đếm số phiếu
          reasons: [], // Mảng lưu các lý do khác nhau
          latestReportTime: report.createdAt
        };
      }
      grouped[report.videoId].reportCount += 1;
      
      // Chỉ push lý do vào mảng nếu chưa có (tránh trùng lặp text)
      if (!grouped[report.videoId].reasons.includes(report.reason)) {
          grouped[report.videoId].reasons.push(report.reason);
      }
    });

    // 3. Chuyển object thành mảng và SẮP XẾP (Video nhiều phiếu báo cáo nhất lên đầu)
    const sortedReports = Object.values(grouped).sort((a, b) => b.reportCount - a.reportCount);

    return { success: true, data: sortedReports };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

const REPORT_BAN_REWARD_COINS = 5;

// Xử lý hàng loạt báo cáo cho 1 video
export async function resolveReportGroupAction(videoId: string, actionType: "BAN" | "IGNORE", _adminName?: string) {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  const adminName = guard.adminName;
  try {
    const result = await prisma.$transaction(async (tx) => {
      // 1. Lấy tất cả báo cáo PENDING của video này trước khi cập nhật
      const pendingReports = await tx.reportedVideo.findMany({
        where: { videoId, status: "PENDING" },
        select: {
          id: true,
          title: true,
          channelName: true,
          reportedBy: true,
        },
      });

      // 2. Cập nhật trạng thái cho TẤT CẢ các report PENDING của video này
      await tx.reportedVideo.updateMany({
        where: { videoId, status: "PENDING" },
        data: { status: actionType === "BAN" ? "RESOLVED" : "IGNORED" },
      });

      let rewardedCount = 0;

      // 3. Nếu Admin chọn CẤM, đưa video này vào danh sách cấm (ModeratedVideo) và thưởng 5 xu cho người báo cáo
      if (actionType === "BAN") {
        const sampleReport =
          pendingReports[0] ??
          (await tx.reportedVideo.findFirst({ where: { videoId } }));
        const videoTitle = sampleReport?.title || "Unknown";

        await tx.moderatedVideo.upsert({
          where: { videoId },
          create: {
            videoId,
            title: videoTitle,
            channelName: sampleReport?.channelName,
            status: "BANNED",
            reason: `Bị cấm do cộng đồng báo cáo`,
            moderatedBy: adminName,
          },
          update: {
            status: "BANNED",
            moderatedBy: adminName,
            reason: `Bị cấm do cộng đồng báo cáo`,
          },
        });

        // Lọc danh sách người báo cáo duy nhất (mỗi người chỉ nhận 5 xu 1 lần cho video này)
        const uniqueReporterIds = Array.from(
          new Set(
            pendingReports
              .map((r) => r.reportedBy?.trim())
              .filter((id): id is string => Boolean(id))
          )
        );

        if (uniqueReporterIds.length > 0) {
          const validUsers = await tx.user.findMany({
            where: { id: { in: uniqueReporterIds } },
            select: { id: true },
          });

          const rewardReason = `Thưởng báo cáo video vi phạm: ${videoTitle}`.slice(0, 255);

          for (const user of validUsers) {
            await tx.user.update({
              where: { id: user.id },
              data: { freeCoins: { increment: REPORT_BAN_REWARD_COINS } },
            });

            await tx.coinTransaction.create({
              data: {
                userId: user.id,
                amount: REPORT_BAN_REWARD_COINS,
                currencyType: "FREE",
                reason: rewardReason,
              },
            });
          }

          rewardedCount = validUsers.length;
        }
      }

      const reporterIds = Array.from(
        new Set(
          pendingReports
            .map((r) => r.reportedBy?.trim())
            .filter((id): id is string => Boolean(id))
        )
      );
      const sampleTitle = pendingReports[0]?.title || "Video";

      return { rewardedCount, reporterIds, sampleTitle };
    });

    if (result.reporterIds.length > 0) {
      await Promise.all(
        result.reporterIds.map((uid) =>
          createNotificationSafely(
            actionType === "BAN"
              ? {
                  userId: uid,
                  category: NOTIFICATION_CATEGORY.REWARD,
                  type: "REPORT_APPROVED",
                  title: `Báo cáo video được duyệt (+${REPORT_BAN_REWARD_COINS} xu)`,
                  message: `Cảm ơn bạn đã báo cáo "${result.sampleTitle}". Admin đã xác nhận vi phạm và thưởng bạn +${REPORT_BAN_REWARD_COINS} xu!`,
                  actionUrl: "/dashboard",
                  metadata: { videoId, rewardCoins: REPORT_BAN_REWARD_COINS },
                }
              : {
                  userId: uid,
                  category: NOTIFICATION_CATEGORY.SYSTEM,
                  type: "REPORT_REJECTED",
                  title: "Kết quả xử lý báo cáo video",
                  message: `Admin đã xem xét báo cáo của bạn cho "${result.sampleTitle}" và xác định video không vi phạm.`,
                  actionUrl: "/dashboard",
                  metadata: { videoId },
                }
          )
        )
      );
    }

    revalidatePath('/admin/moderation');
    return {
      success: true,
      rewardedCount: result.rewardedCount,
      rewardCoins: actionType === "BAN" ? REPORT_BAN_REWARD_COINS : 0,
    };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

export async function moderateVideoAction(videoId: string, title: string, channelName: string, status: "BANNED" | "APPROVED", _adminName?: string) {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  const adminName = guard.adminName;
  try {
    const existing = await prisma.moderatedVideo.findUnique({ where: { videoId } });
    
    if (existing) {
      await prisma.moderatedVideo.update({
        where: { videoId },
        data: { status, moderatedBy: adminName, title, channelName }
      });
    } else {
      await prisma.moderatedVideo.create({
        data: { videoId, title, channelName, status, moderatedBy: adminName }
      });
    }

    revalidatePath('/admin/moderation');
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}
// ==========================================
// 3. QUẢN LÝ LỊCH SỬ CẤM (BANNED HISTORY)
// ==========================================

// Lấy danh sách các video đã bị đưa vào danh sách đen
export async function getBannedVideosAction() {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  try {
    const bannedVideos = await prisma.moderatedVideo.findMany({
      where: { status: "BANNED" },
      orderBy: { updatedAt: 'desc' }
    });
    return { success: true, data: bannedVideos };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

// Khôi phục video (Gỡ bỏ lệnh cấm)
export async function unbanVideoAction(videoId: string) {
  const guard = await requireAdminAction();
  if (!guard.ok) return { success: false, code: guard.code, error: guard.error };
  try {
    // Xóa record khỏi bảng ModeratedVideo để video trở về trạng thái bình thường (vùng xám)
    await prisma.moderatedVideo.delete({
      where: { videoId }
    });
    revalidatePath('/admin/moderation');
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}