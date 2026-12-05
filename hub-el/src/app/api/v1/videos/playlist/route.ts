import { NextResponse } from "next/server";
import { authenticateActiveApiRequest } from "@/lib/api-auth";
import { getPlaylistItemsService } from "@/services/video-actions.service";
import { calculatePlaylistMetrics } from "@/services/learning.service";
import { prisma } from "@/lib/prisma";

export async function GET(req: Request) {
  try {
    const auth = await authenticateActiveApiRequest(req);
    if (auth.errorResponse) return auth.errorResponse;

    const url = new URL(req.url);
    const playlistId = url.searchParams.get("playlistId");
    const pageToken = url.searchParams.get("pageToken") || undefined;

    if (!playlistId) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "MISSING_PLAYLIST_ID",
            message: "Thiếu mã danh sách phát (playlistId)!",
          },
        },
        { status: 400 }
      );
    }

    // 1. Lấy danh sách video từ YouTube API hoặc Cache
    const itemsRes = await getPlaylistItemsService(playlistId, pageToken);
    const items = itemsRes.success && itemsRes.data?.items ? itemsRes.data.items : [];
    const nextPageToken = itemsRes.success ? (itemsRes.data?.nextPageToken || null) : null;

    // 2. Kiểm tra xem người dùng đã lưu playlist này vào mục Khóa học chưa
    const favorite = await prisma.favoritePlaylist.findUnique({
      where: {
        userId_playlistId: {
          userId: auth.userId,
          playlistId: playlistId,
        },
      },
    });

    const isFavorited = !!favorite;

    // Nếu YouTube API không trả về items nhưng đã lưu trong DB trước đó, fallback danh sách videoIds
    let finalItems = items;
    if (finalItems.length === 0 && favorite?.videoIds) {
      const savedIds = favorite.videoIds.split(",").map((s) => s.trim()).filter(Boolean);
      finalItems = savedIds.map((vidId, idx) => ({
        videoId: vidId,
        type: "video",
        title: `${favorite.title} - Bài ${idx + 1}`,
        channelTitle: favorite.channelTitle || "Kênh đào tạo",
        thumbnailUrl: `https://img.youtube.com/vi/${vidId}/mqdefault.jpg`,
      }));
    }

    // 3. Lấy điểm số và tiến độ khóa học chuẩn hóa theo learning.service.ts
    let videoScore = 0;
    let videoScore50 = 0;
    let summaryScore = favorite?.summaryScore || 0;
    let summaryScore50 = Math.round(summaryScore * 0.5);
    let finalScore = 0;
    let grade = "Chưa đạt";
    let isCompleted = false;

    if (favorite) {
      const quizAttempts = await prisma.quizAttempt.findMany({
        where: { userId: auth.userId },
        include: { video: true },
        orderBy: { createdAt: "desc" },
      });

      const metrics = calculatePlaylistMetrics({
        videoIds: favorite.videoIds,
        totalVideos: favorite.totalVideos,
        summaryScore: favorite.summaryScore,
        quizAttempts,
      });

      videoScore = metrics.videoScore100;
      videoScore50 = metrics.videoScore50;
      summaryScore = metrics.summaryScore100;
      summaryScore50 = metrics.summaryScore50;
      finalScore = metrics.finalScore;
      grade = metrics.grade;
      isCompleted = metrics.isCompleted;
    }

    return NextResponse.json({
      success: true,
      data: {
        playlistId,
        title: favorite?.title || (finalItems.length > 0 ? finalItems[0]?.title : "Danh sách phát"),
        channelTitle: favorite?.channelTitle || (finalItems.length > 0 ? finalItems[0]?.channelTitle : ""),
        thumbnailUrl: favorite?.thumbnailUrl || (finalItems.length > 0 ? finalItems[0]?.thumbnailUrl : ""),
        totalVideos: favorite?.totalVideos || finalItems.length,
        isFavorited,
        videoScore,
        videoScore100: videoScore,
        videoScore50,
        summaryScore,
        summaryScore100: summaryScore,
        summaryScore50,
        finalScore,
        grade,
        isCompleted,
        items: finalItems,
        nextPageToken,
        videoIds: finalItems.map((it: any) => it.videoId).join(","),
      },
    });
  } catch (error: any) {
    console.error("API /api/v1/videos/playlist error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: error.message || "Lỗi máy chủ khi lấy danh sách phát.",
        },
      },
      { status: 500 }
    );
  }
}

