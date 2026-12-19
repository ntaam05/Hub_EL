"use server";

import { prisma } from "@/lib/prisma";

interface ReportData {
  videoId: string;
  title: string;
  channelName: string;
  reason: string;
  userId: string;
}

export async function reportVideoAction(data: ReportData) {
  try {
    const videoId = data.videoId?.trim();
    const reason = data.reason?.trim();
    const userId = data.userId?.trim();

    if (!userId) {
      return { success: false, error: "Vui lòng đăng nhập để báo cáo video." };
    }
    if (!videoId) {
      return { success: false, error: "Thiếu mã video cần báo cáo." };
    }
    if (!reason) {
      return { success: false, error: "Vui lòng chọn lý do hoặc nhập mô tả lỗi." };
    }
    if (reason.length > 500) {
      return { success: false, error: "Mô tả lỗi không được vượt quá 500 ký tự." };
    }

    // Kiểm tra video đã bị cấm trước đó chưa
    const moderated = await prisma.moderatedVideo.findUnique({
      where: { videoId },
      select: { status: true },
    });
    if (moderated?.status === "BANNED") {
      return { success: false, error: "Video này đã bị cấm khỏi hệ thống." };
    }

    // Tránh 1 người dùng gửi nhiều báo cáo PENDING trùng lặp cho cùng 1 video
    const existingPending = await prisma.reportedVideo.findFirst({
      where: {
        videoId,
        reportedBy: userId,
        status: "PENDING",
      },
      select: { id: true },
    });
    if (existingPending) {
      return {
        success: false,
        error: "Bạn đã báo cáo video này rồi và báo cáo đang chờ Ban Quản Trị xem xét.",
      };
    }

    // Lưu báo cáo vào database với trạng thái mặc định là PENDING
    await prisma.reportedVideo.create({
      data: {
        videoId,
        title: (data.title || "Video không tên").trim().slice(0, 255),
        channelName: (data.channelName || "Kênh ẩn danh").trim().slice(0, 255),
        reason,
        reportedBy: userId,
      },
    });
    return { success: true };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}