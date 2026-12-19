import "server-only";

import { GoogleGenerativeAI } from "@google/generative-ai";
import { prisma } from "@/lib/prisma";
import {
  advancedSearchAndRank,
  getPlaylistItems,
  getRelatedVideos,
} from "@/lib/video/youtube";
import type { SearchRequest } from "@/types/video/video";

function errMsg(error: unknown, fallback = "Lỗi máy chủ"): string {
  return error instanceof Error ? error.message : fallback;
}

function getVnTodayUtc(): Date {
  const vnTime = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" })
  );
  return new Date(Date.UTC(vnTime.getFullYear(), vnTime.getMonth(), vnTime.getDate()));
}

const MAX_TASK_PROGRESS_AMOUNT = 5000;

function normalizeRequiredUserId(userId: string): string | null {
  if (typeof userId !== "string") return null;
  const trimmed = userId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function updateTaskProgressService(
  userId: string,
  taskType: string,
  amount: number = 1
) {
  try {
    const normalizedUserId = normalizeRequiredUserId(userId);
    if (!normalizedUserId) return { success: false as const, error: "Thiếu userId" };

    const normalizedTaskType = typeof taskType === "string" ? taskType.trim() : "";
    if (!normalizedTaskType) return { success: false as const, error: "Thiếu taskType" };

    if (!Number.isInteger(amount) || amount < 1 || amount > MAX_TASK_PROGRESS_AMOUNT) {
      return { success: false as const, error: "Số lượng tiến độ nhiệm vụ không hợp lệ" };
    }

    const today = getVnTodayUtc();

    const user = await prisma.user.findUnique({
      where: { id: normalizedUserId },
      select: { isPro: true, isActive: true },
    });

    if (!user) return { success: false as const, error: "Không tìm thấy User" };
    if (user.isActive !== true) {
      return { success: false as const, error: "Tài khoản đã bị khóa hoặc vô hiệu hóa" };
    }

    const allTasks = await prisma.dailyTask.findMany({
      where: { taskType: normalizedTaskType },
    });

    const validTasks = allTasks.filter(
      (task) => !task.isProOnly || (task.isProOnly && user.isPro)
    );

    if (validTasks.length === 0) return { success: true as const };

    await Promise.all(
      validTasks.map((task) =>
        prisma.userTaskProgress.upsert({
          where: {
            userId_taskId_assignedDate: {
              userId: normalizedUserId,
              taskId: task.id,
              assignedDate: today,
            },
          },
          update: {
            current: { increment: amount },
          },
          create: {
            userId: normalizedUserId,
            taskId: task.id,
            assignedDate: today,
            current: amount,
          },
        })
      )
    );
    return { success: true as const };
  } catch (error: unknown) {
    const message = errMsg(error);
    console.error("Lỗi cập nhật tiến độ Quest:", message);
    return { success: false as const, error: message };
  }
}

export async function toggleFavoriteVideoService(data: {
  userId: string;
  videoId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
}) {
  try {
    if (!data.userId) throw new Error("Chưa đăng nhập");

    const existing = await prisma.favoriteVideo.findUnique({
      where: { userId_videoId: { userId: data.userId, videoId: data.videoId } },
    });

    if (existing) {
      await prisma.favoriteVideo.delete({ where: { id: existing.id } });
      return { success: true as const, isFavorited: false };
    }

    await prisma.favoriteVideo.create({
      data: {
        userId: data.userId,
        videoId: data.videoId,
        title: data.title || "Video không tên",
        channelTitle: data.channelTitle,
        thumbnailUrl: data.thumbnailUrl,
      },
    });
    updateTaskProgressService(data.userId, "COURSE_ADD", 1).catch(() => {});
    return { success: true as const, isFavorited: true };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function toggleFavoritePlaylistService(data: {
  userId: string;
  playlistId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl?: string;
  totalVideos: number;
  videoIds: string;
}) {
  try {
    if (!data.userId) throw new Error("Chưa đăng nhập");

    const existing = await prisma.favoritePlaylist.findUnique({
      where: {
        userId_playlistId: { userId: data.userId, playlistId: data.playlistId },
      },
    });

    if (existing) {
      await prisma.favoritePlaylist.delete({ where: { id: existing.id } });
      return { success: true as const, isFavorited: false };
    }

    await prisma.favoritePlaylist.create({
      data: {
        userId: data.userId,
        playlistId: data.playlistId,
        title: data.title || "Playlist không tên",
        channelTitle: data.channelTitle,
        thumbnailUrl: data.thumbnailUrl,
        totalVideos: data.totalVideos,
        videoIds: data.videoIds,
      },
    });

    const startOfToday = getVnTodayUtc();
    const saveTasks = await prisma.userTaskProgress.findMany({
      where: {
        userId: data.userId,
        assignedDate: { gte: startOfToday },
        isClaimed: false,
        task: { taskType: { in: ["SAVE_COURSE", "COURSE_ADD"] } },
      },
      include: { task: true },
    });
    for (const saveTask of saveTasks) {
      if (saveTask.current < saveTask.task.target) {
        await prisma.userTaskProgress.updateMany({
          where: {
            id: saveTask.id,
            userId: data.userId,
            isClaimed: false,
            current: { lt: saveTask.task.target },
          },
          data: { current: { increment: 1 } },
        });
      }
    }

    return { success: true as const, isFavorited: true };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function addFavoriteService(data: {
  userId: string;
  videoId: string;
  title?: string;
  channelTitle?: string;
  thumbnailUrl?: string;
}) {
  try {
    const exists = await prisma.favoriteVideo.findUnique({
      where: { userId_videoId: { userId: data.userId, videoId: data.videoId } },
    });

    if (!exists) {
      await prisma.favoriteVideo.create({
        data: {
          userId: data.userId,
          videoId: data.videoId,
          title: data.title,
          channelTitle: data.channelTitle,
          thumbnailUrl: data.thumbnailUrl,
        },
      });
      updateTaskProgressService(data.userId, "COURSE_ADD", 1).catch(() => {});
    }
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function removeFavoriteService(userId: string, videoId: string) {
  try {
    await prisma.favoriteVideo.delete({
      where: { userId_videoId: { userId, videoId } },
    });
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function checkFavoriteService(userId: string, videoId: string) {
  try {
    const exists = await prisma.favoriteVideo.findUnique({
      where: { userId_videoId: { userId, videoId } },
    });
    return { success: true as const, data: !!exists };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function getFavoriteVideosService(userId: string) {
  try {
    const normalizedUserId = normalizeRequiredUserId(userId);
    if (!normalizedUserId) {
      return { success: false as const, error: "Thiếu userId" };
    }
    const favorites = await prisma.favoriteVideo.findMany({
      where: { userId: normalizedUserId },
      orderBy: { createdAt: "desc" },
    });
    return { success: true as const, data: favorites };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function reportVideoService(data: {
  videoId: string;
  title: string;
  channelName: string;
  reason: string;
  userId: string;
}) {
  try {
    await prisma.reportedVideo.create({
      data: {
        videoId: data.videoId,
        title: data.title,
        channelName: data.channelName,
        reason: data.reason,
        reportedBy: data.userId,
      },
    });
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

async function getActiveKeywords() {
  try {
    const keywords = await prisma.filterKeyword.findMany({
      where: { isActive: true },
    });
    const blacklist = keywords
      .filter((k) => k.type === "BLACKLIST")
      .map((k) => k.word.toLowerCase());
    const whitelist = keywords
      .filter((k) => k.type === "WHITELIST")
      .map((k) => k.word.toLowerCase());

    if (blacklist.length === 0 && whitelist.length === 0) {
      return {
        blacklist: ["chơi", "game", "giải trí", "nhạc", "phim", "tiktok", "troll", "hài"],
        whitelist: ["học", "hướng dẫn", "bài giảng", "khóa học", "tutorial", "lập trình"],
      };
    }
    return { blacklist, whitelist };
  } catch {
    return { blacklist: [], whitelist: [] };
  }
}

function isEducationalFastCheck(
  title: string,
  channelName: string = "",
  blacklist: string[],
  whitelist: string[]
) {
  const text = `${title} ${channelName}`.toLowerCase();
  for (const word of blacklist) {
    if (text.includes(word)) return false;
  }
  for (const word of whitelist) {
    if (text.includes(word)) return true;
  }
  return null;
}

interface VideoListCandidate {
  videoId: string;
  title?: string;
  channelTitle?: string;
}

export async function searchAdvancedService(request: SearchRequest, pageToken?: string) {
  try {
    const result = await advancedSearchAndRank(request, pageToken);

    if (result && Array.isArray(result.items)) {
      const { blacklist, whitelist } = await getActiveKeywords();
      const bannedVideos = await prisma.moderatedVideo.findMany({
        where: { status: "BANNED" },
        select: { videoId: true },
      });
      const bannedIds = bannedVideos.map((v) => v.videoId);

      result.items = result.items.filter((video: VideoListCandidate) => {
        if (bannedIds.includes(video.videoId)) return false;
        const check = isEducationalFastCheck(
          video.title ?? "",
          video.channelTitle,
          blacklist,
          whitelist
        );
        return check !== false;
      });
    }
    return { success: true as const, data: result };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function getRelatedVideosService(videoId: string) {
  try {
    const videos = await getRelatedVideos(videoId);
    const { blacklist, whitelist } = await getActiveKeywords();
    const bannedVideos = await prisma.moderatedVideo.findMany({
      where: { status: "BANNED" },
      select: { videoId: true },
    });
    const bannedIds = bannedVideos.map((v) => v.videoId);

    const cleanVideos = videos.filter((video: VideoListCandidate) => {
      if (bannedIds.includes(video.videoId)) return false;
      return (
        isEducationalFastCheck(
          video.title ?? "",
          video.channelTitle,
          blacklist,
          whitelist
        ) !== false
      );
    });
    return { success: true as const, data: cleanVideos };
  } catch {
    return { success: true as const, data: [] };
  }
}

export async function getPlaylistItemsService(playlistId: string, pageToken?: string) {
  try {
    const items = await getPlaylistItems(playlistId, pageToken, 50);
    return { success: true as const, data: items };
  } catch (error: unknown) {
    return { success: false as const, error: `Lỗi lấy chi tiết: ${errMsg(error)}` };
  }
}

export async function checkEducationalVideoService(
  title: string,
  channelName: string,
  videoId?: string,
  userId?: string
) {
  void userId;
  try {
    if (videoId) {
      const modRecord = await prisma.moderatedVideo.findUnique({ where: { videoId } });
      if (modRecord) {
        if (modRecord.status === "BANNED") {
          return {
            success: true as const,
            isEducational: false,
            reason: "Video này đã bị Quản trị viên khóa do vi phạm nội quy học tập.",
          };
        }
        if (modRecord.status === "APPROVED") {
          return { success: true as const, isEducational: true };
        }
      }
    }

    if (title.trim().length === 0 && channelName.trim().length === 0) {
      return { success: true as const, isEducational: true };
    }

    const text = ` ${title} ${channelName} `.toLowerCase();
    const { blacklist, whitelist } = await getActiveKeywords();

    for (const word of blacklist) {
      if (text.includes(` ${word} `) || text.includes(word)) {
        return {
          success: true as const,
          isEducational: false,
          reason: `Hệ thống phát hiện từ khóa giải trí: "${word}"`,
        };
      }
    }

    for (const word of whitelist) {
      if (text.includes(` ${word} `)) {
        return { success: true as const, isEducational: true };
      }
    }

    const apiKeys = (process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || "")
      .split(",")
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (apiKeys.length === 0) {
      throw new Error("Thiếu cấu hình GEMINI_API_KEYS");
    }

    const prompt = `Bạn là hệ thống kiểm duyệt giáo dục. 
    Tiêu đề: "${title}" | Kênh: "${channelName}"
    Nhiệm vụ: Video này có thuộc chủ đề HỌC TẬP, KIẾN THỨC, KỸ NĂNG không? 
    Chỉ trả về DUY NHẤT "YES" hoặc "NO".`;

    const candidateModels = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"];
    let lastError: unknown = null;

    for (let i = 0; i < apiKeys.length; i++) {
      const genAI = new GoogleGenerativeAI(apiKeys[i]);
      for (const modelName of candidateModels) {
        try {
          const model = genAI.getGenerativeModel({ model: modelName });
          const result = await model.generateContent(prompt);
          const answer = result.response.text().trim().toUpperCase();
          const isEducational = answer.includes("YES");
          const reason = isEducational
            ? ""
            : "Hệ thống AI phân tích và đánh giá đây KHÔNG phải nội dung học tập.";
          return { success: true as const, isEducational, reason };
        } catch (err) {
          lastError = err;
        }
      }
    }

    throw lastError instanceof Error ? lastError : new Error("AI moderation failed");
  } catch (error: unknown) {
    console.error("🚨 Lỗi AI kiểm duyệt link:", errMsg(error));
    return {
      success: true as const,
      isEducational: false,
      reason: "Hệ thống AI kiểm duyệt đang bảo trì. Tạm thời từ chối link lạ!",
    };
  }
}

export async function validateSearchQueryService(query: string, userId?: string) {
  const text = query.toLowerCase();
  const { blacklist, whitelist } = await getActiveKeywords();

  for (const word of blacklist) {
    if (text.includes(word)) {
      return {
        isValid: false,
        reason: `Chứa từ khóa vi phạm chính sách giải trí/game ("${word}").`,
      };
    }
  }

  let hasEduTerm = false;
  for (const word of whitelist) {
    if (text.includes(word)) {
      hasEduTerm = true;
      break;
    }
  }

  if (!hasEduTerm) {
    return {
      isValid: false,
      reason:
        "Từ khóa quá chung chung hoặc không nằm trong danh mục giáo dục. Vui lòng thêm các từ như: 'học', 'hướng dẫn', 'lý thuyết', 'toán', 'lập trình'...",
    };
  }

  if (userId) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { searchHistory: true },
      });
      let history: string[] = [];
      if (user?.searchHistory) history = JSON.parse(user.searchHistory);

      if (!history.includes(text)) {
        history.unshift(text);
        if (history.length > 10) history.pop();
        await prisma.user.update({
          where: { id: userId },
          data: { searchHistory: JSON.stringify(history) },
        });
      }
    } catch {
      // ignore malformed history
    }
  }
  return { isValid: true };
}

export async function getRecommendedDashboardVideosService(userId: string) {
  try {
    const normalizedUserId = normalizeRequiredUserId(userId);
    if (!normalizedUserId) {
      return { success: false as const, error: "Thiếu userId" };
    }

    const user = await prisma.user.findUnique({
      where: { id: normalizedUserId },
      select: { isActive: true, interests: true, searchHistory: true },
    });
    if (!user || user.isActive !== true) {
      return { success: false as const, error: "Tài khoản không hợp lệ hoặc đã bị khóa" };
    }

    const recentProgress = await prisma.userProgress.findMany({
      where: { userId: normalizedUserId },
      orderBy: { updatedAt: "desc" },
      take: 3,
      include: { video: true },
    });
    const recentFavorites = await prisma.favoriteVideo.findMany({
      where: { userId: normalizedUserId },
      orderBy: { createdAt: "desc" },
      take: 3,
    });

    let parsedInterests: string[] = [];
    if (user?.interests) {
      try {
        const arr = JSON.parse(user.interests);
        if (Array.isArray(arr) && arr.length > 0) parsedInterests = arr;
      } catch {}
    }

    let parsedSearchHistory: string[] = [];
    if (user?.searchHistory) {
      try {
        const arr = JSON.parse(user.searchHistory);
        if (Array.isArray(arr) && arr.length > 0) parsedSearchHistory = arr;
      } catch {}
    }

    let historyWords: string[] = [];
    const sourceTitles: string[] = [];
    if (recentProgress.length > 0)
      sourceTitles.push(...recentProgress.map((p) => p.video?.title || ""));
    if (recentFavorites.length > 0)
      sourceTitles.push(...recentFavorites.map((f) => f.title || ""));

    if (sourceTitles.length > 0) {
      const randomTitle = sourceTitles[Math.floor(Math.random() * sourceTitles.length)];
      const cleanTitle = randomTitle
        .replace(/\[.*?\]|\(.*?\)/g, "")
        .replace(/[^a-zA-Z0-9\p{L}\s]/gu, " ")
        .trim();
      historyWords = cleanTitle.split(/\s+/).filter((w) => w.length > 2);
    }

    const searchKeywords: string[] = [];
    if (parsedInterests.length > 0) searchKeywords.push(...parsedInterests.slice(0, 2));
    if (parsedSearchHistory.length > 0) searchKeywords.push(...parsedSearchHistory.slice(0, 2));
    if (historyWords.length > 0) searchKeywords.push(...historyWords.slice(0, 3));
    if (searchKeywords.length === 0) searchKeywords.push("khóa học lập trình cơ bản");

    const finalKeyword = searchKeywords.join(" ").trim().substring(0, 100);
    const result = await advancedSearchAndRank({ keyword: finalKeyword });

    if (result && Array.isArray(result.items)) {
      const { blacklist, whitelist } = await getActiveKeywords();
      const bannedVideos = await prisma.moderatedVideo.findMany({
        where: { status: "BANNED" },
        select: { videoId: true },
      });
      const bannedIds = bannedVideos.map((v) => v.videoId);

      result.items = result.items.filter((video: VideoListCandidate) => {
        if (bannedIds.includes(video.videoId)) return false;
        return (
          isEducationalFastCheck(
            video.title ?? "",
            video.channelTitle,
            blacklist,
            whitelist
          ) !== false
        );
      });
    }

    return { success: true as const, data: result.items || [], keyword: finalKeyword };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function getSearchSuggestionsService(userId?: string, query: string = "") {
  try {
    const cleanQuery = query.trim().toLowerCase();
    let history: string[] = [];

    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { searchHistory: true },
      });
      if (user?.searchHistory) {
        try {
          const parsed = JSON.parse(user.searchHistory);
          if (Array.isArray(parsed)) {
            history = parsed.map((item) => String(item).trim()).filter(Boolean);
          }
        } catch {}
      }
    }

    if (!cleanQuery) {
      const defaultTopics = [
        "lập trình flutter cơ bản",
        "học tiếng anh giao tiếp",
        "hướng dẫn python cho người mới",
        "toán cao cấp đại học",
        "khóa học react nextjs",
      ].filter((t) => !history.includes(t));

      return {
        success: true as const,
        history: history.slice(0, 8),
        suggestions: history.length < 5 ? defaultTopics.slice(0, 5 - history.length) : [],
      };
    }

    const matchedHistory = history
      .filter((item) => item.toLowerCase().includes(cleanQuery))
      .slice(0, 4);

    const { blacklist, whitelist } = await getActiveKeywords();
    const isEducationalSuggestion = (text: string) => {
      const lower = text.toLowerCase();
      if (blacklist.some((b) => lower.includes(b))) return false;
      return whitelist.some((w) => lower.includes(w));
    };

    if (blacklist.some((b) => cleanQuery.includes(b))) {
      return {
        success: true as const,
        history: matchedHistory,
        suggestions: [],
      };
    }

    const suggestionSet = new Set<string>();

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const ytSuggestUrl = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=vi&q=${encodeURIComponent(cleanQuery)}`;
      const res = await fetch(ytSuggestUrl, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json) && Array.isArray(json[1])) {
          for (const item of json[1]) {
            const term = String(item).trim();
            if (
              term &&
              term.toLowerCase() !== cleanQuery &&
              isEducationalSuggestion(term) &&
              !matchedHistory.some((h) => h.toLowerCase() === term.toLowerCase())
            ) {
              suggestionSet.add(term);
              if (suggestionSet.size >= 8) break;
            }
          }
        }
      }
    } catch {
      // ignore timeout
    }

    if (suggestionSet.size < 5) {
      const eduTemplates = [
        `${cleanQuery} cơ bản`,
        `hướng dẫn ${cleanQuery}`,
        `học ${cleanQuery} từ đầu`,
        `${cleanQuery} nâng cao`,
        `bài giảng ${cleanQuery}`,
      ];
      for (const tpl of eduTemplates) {
        if (
          !matchedHistory.some((h) => h.toLowerCase() === tpl.toLowerCase()) &&
          isEducationalSuggestion(tpl)
        ) {
          suggestionSet.add(tpl);
        }
        if (suggestionSet.size >= 8) break;
      }
    }

    return {
      success: true as const,
      history: matchedHistory,
      suggestions: Array.from(suggestionSet).slice(0, 8),
    };
  } catch (error: unknown) {
    return {
      success: false as const,
      history: [],
      suggestions: [],
      error: errMsg(error),
    };
  }
}
