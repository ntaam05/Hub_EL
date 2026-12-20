import { prisma } from "@/lib/prisma";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import { resolveDisplayAvatar } from "@/lib/avatar";
import { isSafeChatImageUrl, validateImageDataUrl } from "@/lib/chat-upload";
import {
  assertValidStorageKey,
  buildChatAttachmentPath,
  decorateAttachmentUrlForUser,
  getObjectStorageProvider,
  validateChatImageBuffer,
} from "@/lib/storage";
import { updateTaskProgressService } from "@/services/video-actions.service";

export interface ServiceResult<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
  code?: string;
  statusCode?: number;
  stardust?: number;
  leaveMessage?: any;
}

export interface ConversationDTO {
  id: string; // userId hoặc groupId (string)
  name: string;
  avatar: string | null;
  isGroup: boolean;
  isOnline?: boolean;
  isBlockedByMe?: boolean;
  isBlockedByThem?: boolean;
  lastMsg: string;
  lastMessageTime: Date | null;
  lastSenderId?: string;
  unreadCount?: number;
  memberCount?: number;
  isKicked?: boolean;
  leaderId?: string | null;
}

/**
 * Lấy danh sách tất cả các cuộc trò chuyện (1-1 và Nhóm) của người dùng
 */
export async function getConversationsService(userId: string): Promise<ServiceResult<ConversationDTO[]>> {
  try {
    // 1. Lấy tất cả bạn bè được chấp nhận
    const friendships = await prisma.friendship.findMany({
      where: {
        OR: [
          { userId1: userId, status: { in: ["ACCEPTED", "BLOCKED"] } },
          { userId2: userId, status: { in: ["ACCEPTED", "BLOCKED"] } },
        ],
      },
      include: {
        user1: { select: { id: true, name: true, image: true, avatar: true, isActive: true } },
        user2: { select: { id: true, name: true, image: true, avatar: true, isActive: true } },
      },
    });

    // 2. Lấy tất cả các nhóm người dùng đang tham gia hoặc từng tham gia
    const groups = await prisma.chatGroup.findMany({
      where: {
        OR: [
          { members: { some: { userId } } },
          { messages: { some: { senderId: userId } } },
        ],
      },
      include: {
        members: true,
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
        },
      },
    });

    const conversations: ConversationDTO[] = [];

    // Xử lý các cuộc trò chuyện 1-1
    for (const f of friendships) {
      const isUser1Me = f.userId1 === userId;
      const partner = isUser1Me ? f.user2 : f.user1;
      const isBlockedByMe = f.status === "BLOCKED" && isUser1Me;
      const isBlockedByThem = f.status === "BLOCKED" && !isUser1Me;

      // Lấy tin nhắn gần nhất giữa 2 người
      const lastMessage = await prisma.chatMessage.findFirst({
        where: {
          groupId: null,
          OR: [
            { senderId: userId, receiverId: partner.id },
            { senderId: partner.id, receiverId: userId },
          ],
        },
        orderBy: { createdAt: "desc" },
      });

      let lastMsgText = "Bắt đầu cuộc trò chuyện...";
      if (lastMessage) {
        if (lastMessage.messageType === "IMAGE") {
          lastMsgText = "[Hình ảnh]";
        } else if (lastMessage.messageType === "WIKI_CARD") {
          lastMsgText = "[Hộp Quà Thẻ Wiki]";
        } else if (lastMessage.messageType === "SHARE_VIDEO") {
          lastMsgText = "[Chia sẻ Video]";
        } else if (lastMessage.content.startsWith("[SYS:")) {
          lastMsgText = "[Thông báo hệ thống]";
        } else {
          lastMsgText = lastMessage.content;
        }
      }

      conversations.push({
        id: partner.id,
        name: partner.name || "Người dùng",
        avatar: resolveDisplayAvatar(partner) || "https://i.pravatar.cc/150",
        isGroup: false,
        isOnline: partner.isActive && !isBlockedByMe && !isBlockedByThem,
        isBlockedByMe,
        isBlockedByThem,
        lastMsg: lastMsgText,
        lastMessageTime: lastMessage ? lastMessage.createdAt : f.createdAt,
        lastSenderId: lastMessage?.senderId,
      });
    }

    // Xử lý các cuộc trò chuyện Nhóm
    for (const g of groups) {
      const isStillMember = g.members.some((m) => m.userId === userId);
      const lastMessage = g.messages[0];

      let lastMsgText = isStillMember ? "Bắt đầu cuộc trò chuyện nhóm..." : "Bạn không còn trong nhóm này";
      if (lastMessage) {
        if (lastMessage.messageType === "IMAGE") {
          lastMsgText = "[Hình ảnh]";
        } else if (lastMessage.messageType === "WIKI_CARD") {
          lastMsgText = "[Hộp Quà Thẻ Wiki]";
        } else {
          lastMsgText = lastMessage.content;
        }
      }

      conversations.push({
        id: g.id.toString(),
        name: g.name,
        avatar: g.avatar || "https://ui-avatars.com/api/?name=Group&background=3b82f6&color=fff",
        isGroup: true,
        memberCount: g.members.length,
        isKicked: !isStillMember,
        leaderId: g.leaderId,
        lastMsg: lastMsgText,
        lastMessageTime: lastMessage ? lastMessage.createdAt : null,
        lastSenderId: lastMessage?.senderId,
      });
    }

    // Sắp xếp các cuộc trò chuyện theo thời gian tin nhắn mới nhất giảm dần
    conversations.sort((a, b) => {
      const timeA = a.lastMessageTime ? new Date(a.lastMessageTime).getTime() : 0;
      const timeB = b.lastMessageTime ? new Date(b.lastMessageTime).getTime() : 0;
      return timeB - timeA;
    });

    return { success: true, data: conversations };
  } catch (error: any) {
    console.error("LỖI LẤY DANH SÁCH CUỘC TRÒ CHUYỆN:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Lấy lịch sử tin nhắn giữa 2 người dùng (1-1) hoặc trong nhóm chat
 */
export async function getChatHistoryService(
  currentUserId: string,
  targetId: string,
  isGroup: boolean = false,
  options?: {
    take?: number;
    skip?: number;
    limit?: number;
    beforeId?: number;
    before?: string;
  }
): Promise<ServiceResult> {
  try {
    if (isGroup) {
      const groupId = parseInt(targetId);
      if (isNaN(groupId)) {
        return { success: false, error: "ID nhóm không hợp lệ", statusCode: 400 };
      }
      const member = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId: currentUserId } },
      });
      if (!member) {
        return {
          success: false,
          error: "Bạn không phải thành viên của nhóm này",
          statusCode: 403,
        };
      }
    } else {
      const blocked = await prisma.friendship.findFirst({
        where: {
          status: "BLOCKED",
          OR: [
            { userId1: currentUserId, userId2: targetId },
            { userId1: targetId, userId2: currentUserId },
          ],
        },
      });
      if (blocked) {
        return {
          success: false,
          error: "Không thể xem lịch sử do quan hệ bị chặn",
          statusCode: 403,
        };
      }
    }

    const limit = Math.min(Math.max(options?.limit ?? options?.take ?? 50, 1), 100);
    const beforeId = options?.beforeId ? parseInt(options.beforeId.toString()) : undefined;
    const before = options?.before ? new Date(options.before) : undefined;

    const baseWhere: any = isGroup
      ? { groupId: parseInt(targetId) }
      : {
          OR: [
            { senderId: currentUserId, receiverId: targetId },
            { senderId: targetId, receiverId: currentUserId },
          ],
        };

    if (beforeId) {
      baseWhere.id = { lt: beforeId };
    } else if (before && !isNaN(before.getTime())) {
      baseWhere.createdAt = { lt: before };
    }

    // Nếu truyền skip (hỗ trợ phân trang legacy theo offset)
    if (options?.skip !== undefined) {
      const messages = await prisma.chatMessage.findMany({
        where: baseWhere,
        orderBy: { createdAt: "asc" },
        take: limit,
        skip: options.skip,
        include: {
          sender: {
            select: {
              id: true,
              name: true,
              image: true,
              avatar: true,
            },
          },
        },
      });
      return {
        success: true,
        data: messages.map((msg) => ({
          ...msg,
          fileUrl:
            msg.messageType === "IMAGE"
              ? decorateAttachmentUrlForUser(msg.fileUrl, currentUserId)
              : msg.fileUrl,
        })),
      };
    }

    // Phân trang chuẩn Cursor: Lấy các tin nhắn mới nhất trước cursor theo thứ tự giảm dần rồi đảo ngược
    const messages = await prisma.chatMessage.findMany({
      where: baseWhere,
      orderBy: { id: "desc" },
      take: limit,
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            image: true,
            avatar: true,
          },
        },
      },
    });

    const ordered = messages.reverse().map((msg) => ({
      ...msg,
      fileUrl:
        msg.messageType === "IMAGE"
          ? decorateAttachmentUrlForUser(msg.fileUrl, currentUserId)
          : msg.fileUrl,
    }));

    return { success: true, data: ordered };
  } catch (error: any) {
    console.error("LỖI LẤY LỊCH SỬ CHAT:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Gửi tin nhắn mới (văn bản, ảnh, thẻ wiki, chia sẻ video)
 */
export async function sendMessageService(
  senderId: string,
  receiverId: string | null,
  content: string,
  messageType: "TEXT" | "IMAGE" | "WIKI_CARD" | "SHARE_VIDEO" = "TEXT",
  fileUrl?: string,
  isGiftCard: boolean = false,
  groupId?: number
): Promise<ServiceResult> {
  try {
    if (!content.trim() && !fileUrl) {
      return { success: false, error: "Nội dung tin nhắn không được để trống", statusCode: 400 };
    }

    if (messageType === "IMAGE" && !isSafeChatImageUrl(fileUrl)) {
      return {
        success: false,
        error: "Ảnh đính kèm không hợp lệ hoặc vượt quá giới hạn cho phép",
        code: "INVALID_IMAGE",
        statusCode: 400,
      };
    }

    if (!receiverId && !groupId) {
      return { success: false, error: "Cần chỉ định người nhận hoặc nhóm nhận", statusCode: 400 };
    }

    // Nếu là chat 1-1, kiểm tra chặn
    if (receiverId) {
      const blocked = await prisma.friendship.findFirst({
        where: {
          status: "BLOCKED",
          OR: [
            { userId1: senderId, userId2: receiverId },
            { userId1: receiverId, userId2: senderId },
          ],
        },
      });

      if (blocked) {
        return {
          success: false,
          error: "Không thể gửi tin nhắn do quan hệ đã bị chặn",
          statusCode: 403,
        };
      }
    }

    // Nếu là nhóm, kiểm tra xem có phải là thành viên còn hiệu lực không
    if (groupId) {
      const member = await prisma.groupMember.findUnique({
        where: { groupId_userId: { groupId, userId: senderId } },
      });
      if (!member) {
        return {
          success: false,
          error: "Bạn không phải thành viên của nhóm này",
          statusCode: 403,
        };
      }
    }

    let safeFileUrl = fileUrl;

    if (messageType === "WIKI_CARD" && isGiftCard) {
      let parsedCard: { id?: unknown } | null = null;
      try {
        parsedCard = JSON.parse(fileUrl || "{}");
      } catch {
        parsedCard = null;
      }
      const cardId = Number(parsedCard?.id);
      if (!Number.isInteger(cardId) || cardId <= 0) {
        return {
          success: false,
          error: "Dữ liệu thẻ quà tặng không hợp lệ",
          statusCode: 400,
        };
      }

      const senderInv = await prisma.userInventory.findUnique({
        where: { userId_cardId: { userId: senderId, cardId } },
        include: {
          card: {
            select: { id: true, title: true, rarity: true, imageUrl: true },
          },
        },
      });
      if (!senderInv || !senderInv.card) {
        return {
          success: false,
          error: "Bạn không sở hữu thẻ Wiki này để tặng",
          statusCode: 403,
        };
      }

      safeFileUrl = JSON.stringify({
        id: senderInv.card.id,
        title: senderInv.card.title,
        rarity: senderInv.card.rarity,
        imageUrl: senderInv.card.imageUrl,
        claimed: false,
      });
    }

    const newMessage = await prisma.chatMessage.create({
      data: {
        senderId,
        receiverId: groupId ? null : receiverId,
        groupId: groupId || null,
        content,
        messageType,
        fileUrl: safeFileUrl,
        isGiftCard,
        createdAt: new Date(),
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            image: true,
            avatar: true,
          },
        },
      },
    });

    if (!content.startsWith("[SYS:")) {
      updateTaskProgressService(senderId, "MESSAGE_SEND", 1).catch(() => {});
    }

    if (messageType === "WIKI_CARD" && isGiftCard && receiverId) {
      const senderName = newMessage.sender?.name || "Một người bạn";
      createNotificationSafely({
        userId: receiverId,
        category: NOTIFICATION_CATEGORY.SOCIAL,
        type: "CHAT_WIKI_GIFT",
        title: "Bạn nhận được quà tặng thẻ Wiki!",
        message: `${senderName} vừa gửi tặng bạn một thẻ Wiki trong khung trò chuyện. Mở Chat để nhận ngay!`,
        actionUrl: "/social",
      }).catch(() => {});
    }

    return { success: true, data: newMessage };
  } catch (error: any) {
    console.error("LỖI GỬI TIN NHẮN:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

export interface UploadChatImageInput {
  receiverId?: unknown;
  groupId?: unknown;
  fileUrl?: unknown;
  fileBuffer?: Buffer;
  declaredMime?: string;
  originalFilename?: string;
}

/**
 * Validates and persists an uploaded chat image (either multipart binary or base64 raster data URL)
 * into pluggable Object Storage (S3/R2/MinIO or Local FS fallback) — never storing binaries in SQL Server —
 * and records only the canonical attachment URL in ChatMessage.fileUrl.
 */
export async function uploadChatImageService(
  senderId: string,
  input: UploadChatImageInput
): Promise<ServiceResult> {
  const imageValidation = Buffer.isBuffer(input.fileBuffer)
    ? validateChatImageBuffer(input.fileBuffer, {
        declaredMime: input.declaredMime,
        originalFilename: input.originalFilename,
      })
    : validateImageDataUrl(input.fileUrl);

  if (!imageValidation.ok) {
    return {
      success: false,
      error: imageValidation.error,
      code: imageValidation.code,
      statusCode: imageValidation.status,
    };
  }

  const normalizedReceiverId =
    typeof input.receiverId === "string" && input.receiverId.trim() !== ""
      ? input.receiverId.trim()
      : null;

  const hasGroupId =
    input.groupId !== undefined &&
    input.groupId !== null &&
    String(input.groupId).trim() !== "";

  let parsedGroupId: number | undefined;
  if (hasGroupId) {
    const num = Number(input.groupId);
    if (!Number.isInteger(num) || num <= 0) {
      return {
        success: false,
        error: "groupId không hợp lệ",
        code: "INVALID_GROUP_ID",
        statusCode: 400,
      };
    }
    parsedGroupId = num;
  }

  if (normalizedReceiverId && parsedGroupId) {
    return {
      success: false,
      error: "Không thể chỉ định đồng thời receiverId và groupId",
      code: "AMBIGUOUS_TARGET",
      statusCode: 400,
    };
  }

  if (!normalizedReceiverId && !parsedGroupId) {
    return {
      success: false,
      error: "Thiếu thông tin người nhận hoặc nhóm nhận",
      code: "MISSING_TARGET",
      statusCode: 400,
    };
  }

  if (normalizedReceiverId) {
    if (normalizedReceiverId === senderId) {
      return {
        success: false,
        error: "Không thể gửi ảnh cho chính mình",
        code: "INVALID_RECEIVER",
        statusCode: 400,
      };
    }

    const receiver = await prisma.user.findUnique({
      where: { id: normalizedReceiverId },
      select: { id: true },
    });
    if (!receiver) {
      return {
        success: false,
        error: "Không tìm thấy người nhận",
        code: "RECEIVER_NOT_FOUND",
        statusCode: 404,
      };
    }

    const blocked = await prisma.friendship.findFirst({
      where: {
        status: "BLOCKED",
        OR: [
          { userId1: senderId, userId2: normalizedReceiverId },
          { userId1: normalizedReceiverId, userId2: senderId },
        ],
      },
      select: { id: true },
    });
    if (blocked) {
      return {
        success: false,
        error: "Không thể gửi ảnh do quan hệ đã bị chặn",
        code: "FORBIDDEN",
        statusCode: 403,
      };
    }
  }

  if (parsedGroupId) {
    const group = await prisma.chatGroup.findUnique({
      where: { id: parsedGroupId },
      select: { id: true },
    });
    if (!group) {
      return {
        success: false,
        error: "Không tìm thấy nhóm chat",
        code: "GROUP_NOT_FOUND",
        statusCode: 404,
      };
    }

    const member = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId: parsedGroupId, userId: senderId } },
      select: { id: true },
    });
    if (!member) {
      return {
        success: false,
        error: "Bạn không phải thành viên của nhóm này",
        code: "FORBIDDEN",
        statusCode: 403,
      };
    }
  }

  const storage = getObjectStorageProvider();
  const storageKey = imageValidation.storageKey;
  const canonicalUrl = buildChatAttachmentPath(storageKey);

  try {
    await storage.putObject({
      key: storageKey,
      body: imageValidation.buffer,
      contentType: imageValidation.mimeType,
    });
  } catch (storageErr: unknown) {
    console.error("OBJECT STORAGE UPLOAD ERROR:", storageErr);
    return {
      success: false,
      error: "Dịch vụ lưu trữ tệp tin hiện không khả dụng. Vui lòng thử lại sau.",
      code: "STORAGE_UNAVAILABLE",
      statusCode: 503,
    };
  }

  let sendRes: ServiceResult;
  try {
    sendRes = await sendMessageService(
      senderId,
      parsedGroupId ? null : normalizedReceiverId,
      "Đã gửi một ảnh đính kèm",
      "IMAGE",
      canonicalUrl,
      false,
      parsedGroupId
    );
  } catch (err) {
    await storage.deleteObject(storageKey).catch(() => {});
    throw err;
  }

  if (!sendRes.success) {
    await storage.deleteObject(storageKey).catch(() => {});
    return sendRes;
  }

  return {
    ...sendRes,
    data: {
      ...sendRes.data,
      storageKey,
      canonicalFileUrl: canonicalUrl,
      fileUrl: decorateAttachmentUrlForUser(canonicalUrl, senderId) || canonicalUrl,
    },
  };
}

/**
 * Verifies whether `requesterId` is allowed to read a stored chat attachment
 * (must be sender, receiver, or current member of the target group).
 */
export async function authorizeChatAttachmentAccess(
  requesterId: string,
  rawStorageKey: string
): Promise<ServiceResult<{ id: number; senderId: string; receiverId: string | null; groupId: number | null; storageKey: string }>> {
  const storageKey = assertValidStorageKey(rawStorageKey);
  if (!storageKey) {
    return {
      success: false,
      error: "Định danh tệp đính kèm không hợp lệ",
      code: "INVALID_ATTACHMENT_KEY",
      statusCode: 400,
    };
  }

  const canonicalUrl = buildChatAttachmentPath(storageKey);
  const message = await prisma.chatMessage.findFirst({
    where: {
      OR: [{ fileUrl: canonicalUrl }, { fileUrl: { startsWith: `${canonicalUrl}?` } }],
    },
    select: {
      id: true,
      senderId: true,
      receiverId: true,
      groupId: true,
    },
  });

  if (!message) {
    return {
      success: false,
      error: "Không tìm thấy tệp đính kèm",
      code: "ATTACHMENT_NOT_FOUND",
      statusCode: 404,
    };
  }

  if (message.senderId === requesterId || message.receiverId === requesterId) {
    return {
      success: true,
      data: { ...message, storageKey },
    };
  }

  if (message.groupId != null) {
    const member = await prisma.groupMember.findUnique({
      where: {
        groupId_userId: { groupId: message.groupId, userId: requesterId },
      },
      select: { id: true },
    });
    if (member) {
      return {
        success: true,
        data: { ...message, storageKey },
      };
    }
  }

  return {
    success: false,
    error: "Bạn không có quyền truy cập tệp đính kèm này",
    code: "FORBIDDEN",
    statusCode: 403,
  };
}

/**
 * Deletes an attachment from Object Storage and clears the DB message attachment
 * reference. Restricted to the original sender or an admin.
 */
export async function deleteChatAttachmentService(
  requesterId: string,
  rawStorageKey: string,
  isAdmin = false
): Promise<ServiceResult> {
  const storageKey = assertValidStorageKey(rawStorageKey);
  if (!storageKey) {
    return {
      success: false,
      error: "Định danh tệp đính kèm không hợp lệ",
      code: "INVALID_ATTACHMENT_KEY",
      statusCode: 400,
    };
  }

  const canonicalUrl = buildChatAttachmentPath(storageKey);
  const message = await prisma.chatMessage.findFirst({
    where: {
      OR: [{ fileUrl: canonicalUrl }, { fileUrl: { startsWith: `${canonicalUrl}?` } }],
    },
    select: {
      id: true,
      senderId: true,
    },
  });

  if (!message) {
    return {
      success: false,
      error: "Không tìm thấy tệp đính kèm",
      code: "ATTACHMENT_NOT_FOUND",
      statusCode: 404,
    };
  }

  if (message.senderId !== requesterId && !isAdmin) {
    return {
      success: false,
      error: "Chỉ người gửi hoặc quản trị viên mới có thể xóa tệp đính kèm này",
      code: "FORBIDDEN",
      statusCode: 403,
    };
  }

  const storage = getObjectStorageProvider();
  await storage.deleteObject(storageKey);

  await prisma.chatMessage.update({
    where: { id: message.id },
    data: {
      fileUrl: null,
      content: "[Hình ảnh đã bị xóa]",
    },
  });

  return {
    success: true,
    message: "Đã xóa ảnh đính kèm",
  };
}

/**
 * Mở hộp quà thẻ Wiki được tặng trong tin nhắn
 */
export async function claimWikiGiftService(
  messageId: number,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    return await prisma.$transaction(async (tx) => {
      const msg = await tx.chatMessage.findUnique({
        where: { id: messageId },
        include: {
          sender: {
            select: { id: true, name: true, image: true, avatar: true },
          },
        },
      });

      if (!msg) {
        return { success: false, error: "Không tìm thấy hộp quà.", statusCode: 404 };
      }

      if (msg.receiverId !== currentUserId) {
        return { success: false, error: "Đây không phải quà của bạn.", statusCode: 403 };
      }

      let cardData: any = {};
      try {
        cardData = JSON.parse(msg.fileUrl || "{}");
      } catch (e) {
        return { success: false, error: "Dữ liệu hộp quà không hợp lệ.", statusCode: 400 };
      }

      if (cardData.claimed) {
        return { success: false, error: "Hộp quà này đã được mở rồi.", statusCode: 400 };
      }

      const cardId = cardData.id;
      if (!cardId) {
        return { success: false, error: "Dữ liệu thẻ bị lỗi.", statusCode: 400 };
      }

      // Khóa nguyên tử chống mở hộp quà 2 lần song song (replay/double-tap)
      const claimedFileUrl = JSON.stringify({ ...cardData, claimed: true });
      const claimGuard = await tx.chatMessage.updateMany({
        where: {
          id: messageId,
          receiverId: currentUserId,
          isGiftCard: true,
          fileUrl: msg.fileUrl,
        },
        data: {
          fileUrl: claimedFileUrl,
          content: "Bạn đã nhận một thẻ Wiki!",
        },
      });

      if (claimGuard.count !== 1) {
        return { success: false, error: "Hộp quà này đã được mở trước đó.", statusCode: 400 };
      }

      // 1. Kiểm tra xem người gửi còn giữ thẻ này không
      const senderInventory = await tx.userInventory.findFirst({
        where: { userId: msg.senderId, cardId: cardId },
      });

      if (!senderInventory) {
        await tx.chatMessage.update({
          where: { id: messageId },
          data: {
            content: "Hộp quà đã hỏng do người gửi không còn sở hữu thẻ này.",
          },
        });
        return {
          success: false,
          error: "Người gửi không còn sở hữu thẻ này nữa.",
          statusCode: 400,
        };
      }

      // 2. Tịch thu thẻ của người gửi nguyên tử
      const deletedSender = await tx.userInventory.deleteMany({
        where: { id: senderInventory.id, userId: msg.senderId, cardId: cardId },
      });
      if (deletedSender.count !== 1) {
        throw new Error("Người gửi không còn sở hữu thẻ này nữa.");
      }

      // 3. Trao thẻ cho người nhận
      const receiverInventory = await tx.userInventory.findUnique({
        where: { userId_cardId: { userId: currentUserId, cardId: cardId } },
      });

      let stardustGained = 0;
      if (receiverInventory) {
        // Đã có thẻ -> Phân rã thành Bụi Sao (đọc rarity chuẩn từ DB)
        const dbCard = await tx.wikiCard.findUnique({
          where: { id: cardId },
          select: { rarity: true },
        });
        const STARDUST_MAP: Record<string, number> = {
          N: 1,
          R: 5,
          SR: 20,
          SSR: 100,
          UR: 500,
          LR: 1000,
          MR: 5000,
        };
        stardustGained = STARDUST_MAP[dbCard?.rarity || "N"] || 1;
        await tx.user.update({
          where: { id: currentUserId },
          data: { stardust: { increment: stardustGained } },
        });
      } else {
        // Thêm vào tủ đồ người nhận
        await tx.userInventory.create({
          data: { userId: currentUserId, cardId: cardId, source: "SHARED" },
        });
      }

      // 4. Đọc lại tin nhắn đã đánh dấu đã nhận
      const updatedMsg = await tx.chatMessage.findUnique({
        where: { id: messageId },
        include: {
          sender: {
            select: { id: true, name: true, image: true, avatar: true },
          },
        },
      });

      return {
        success: true,
        data: updatedMsg,
        stardust: stardustGained,
        message: stardustGained > 0
          ? `Bạn đã nhận được ${stardustGained} Bụi Sao do đã sở hữu thẻ này!`
          : "Bạn đã nhận thẻ vào kho đồ thành công!",
      };
    });
  } catch (error: any) {
    console.error("LỖI NHẬN QUÀ WIKI:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Lấy danh sách thẻ Wiki mà người dùng sở hữu để làm quà tặng
 */
export async function getOwnedWikiCardsService(userId: string): Promise<ServiceResult> {
  try {
    const inventory = await prisma.userInventory.findMany({
      where: { userId },
      include: {
        card: {
          select: {
            id: true,
            title: true,
            rarity: true,
            imageUrl: true,
          },
        },
      },
      orderBy: { acquiredAt: "desc" },
    });

    const cards = inventory.map((item) => item.card);
    return { success: true, data: cards };
  } catch (error: any) {
    console.error("LỖI LẤY KHO THẺ ĐỂ TẶNG:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

// ==========================================
// NHÓM CHỨC NĂNG QUẢN LÝ CHAT GROUP
// ==========================================

/**
 * Lấy danh sách nhóm chat của người dùng
 */
export async function getChatGroupsService(userId: string): Promise<ServiceResult> {
  try {
    const groups = await prisma.chatGroup.findMany({
      where: {
        OR: [
          { members: { some: { userId } } },
          { messages: { some: { senderId: userId } } },
        ],
      },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, avatar: true, image: true } },
          },
        },
      },
    });

    const formatted = groups.map((g) => {
      const isStillMember = g.members.some((m) => m.userId === userId);
      return {
        ...g,
        leaderId: g.leaderId || (g.members.length > 0 ? g.members[0].userId : null),
        isKicked: !isStillMember,
        memberCount: g.members.length,
      };
    });

    return { success: true, data: formatted };
  } catch (error: any) {
    console.error("LỖI LẤY DANH SÁCH NHÓM:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Tạo nhóm chat mới
 */
export async function createChatGroupService(
  creatorId: string,
  memberIds: string[],
  groupName: string
): Promise<ServiceResult> {
  try {
    const finalName = groupName.trim() || `Nhóm ${memberIds.length + 1} thành viên`;
    const allMembers = Array.from(new Set([creatorId, ...memberIds]));

    const group = await prisma.chatGroup.create({
      data: {
        name: finalName,
        leaderId: creatorId,
        members: {
          create: allMembers.map((id) => ({ userId: id })),
        },
      },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, avatar: true, image: true } },
          },
        },
      },
    });

    return { success: true, data: group, message: "Tạo nhóm chat thành công" };
  } catch (error: any) {
    console.error("LỖI TẠO NHÓM CHAT:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Lấy danh sách thành viên trong nhóm
 */
export async function getGroupMembersService(
  groupId: number,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    const group = await prisma.chatGroup.findUnique({
      where: { id: groupId },
      include: {
        members: {
          include: {
            user: { select: { id: true, name: true, avatar: true, image: true } },
          },
        },
      },
    });

    if (!group) {
      return { success: false, error: "Không tìm thấy nhóm", statusCode: 404 };
    }

    // Xác minh quyền: Chỉ thành viên mới được xem danh sách thành viên nhóm
    const isMember = group.members.some((m) => m.userId === currentUserId);
    if (!isMember) {
      return {
        success: false,
        error: "Bạn không phải thành viên của nhóm này",
        statusCode: 403,
      };
    }

    const members = group.members.map((m) => ({
      ...m.user,
      isLeader: m.userId === group.leaderId,
      joinedAt: m.joinedAt,
    }));

    return { success: true, data: members };
  } catch (error: any) {
    console.error("LỖI LẤY THÀNH VIÊN NHÓM:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Thêm thành viên vào nhóm (Chỉ trưởng nhóm hoặc thành viên được phép)
 */
export async function addMemberToGroupService(
  groupId: number,
  targetUserId: string,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    const group = await prisma.chatGroup.findUnique({
      where: { id: groupId },
      include: { members: true },
    });

    if (!group) {
      return { success: false, error: "Không tìm thấy nhóm", statusCode: 404 };
    }

    const isMember = group.members.some((m) => m.userId === currentUserId);
    if (!isMember) {
      return { success: false, error: "Bạn không phải thành viên của nhóm này", statusCode: 403 };
    }

    const alreadyIn = group.members.some((m) => m.userId === targetUserId);
    if (alreadyIn) {
      return { success: false, error: "Người dùng đã ở trong nhóm", statusCode: 400 };
    }

    await prisma.groupMember.create({
      data: {
        groupId,
        userId: targetUserId,
      },
    });

    return { success: true, message: "Đã thêm thành viên vào nhóm" };
  } catch (error: any) {
    console.error("LỖI THÊM THÀNH VIÊN VÀO NHÓM:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Xóa thành viên khỏi nhóm (Chỉ trưởng nhóm)
 */
export async function removeMemberFromGroupService(
  groupId: number,
  targetUserId: string,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    const group = await prisma.chatGroup.findUnique({ where: { id: groupId } });
    if (!group) {
      return { success: false, error: "Không tìm thấy nhóm", statusCode: 404 };
    }

    if (group.leaderId !== currentUserId) {
      return { success: false, error: "Chỉ trưởng nhóm mới có quyền xóa thành viên!", statusCode: 403 };
    }

    await prisma.groupMember.delete({
      where: { groupId_userId: { groupId, userId: targetUserId } },
    });

    // Thu hồi quyền truy cập Socket.IO room tức thì
    if ((global as any).__socketIo) {
      (global as any).__socketIo.in(targetUserId).socketsLeave(`group_${groupId}`);
      (global as any).__socketIo.to(`group_${groupId}`).emit("receive_message", {
        content: `[SYS:KICK:${targetUserId}]`,
        groupId,
      });
      (global as any).__socketIo.to(targetUserId).emit("receive_message", {
        content: `[SYS:KICK:${targetUserId}]`,
        groupId,
      });
    }

    return { success: true, message: "Đã xóa thành viên khỏi nhóm" };
  } catch (error: any) {
    console.error("LỖI XÓA THÀNH VIÊN:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Đổi tên nhóm chat
 */
export async function renameChatGroupService(
  groupId: number,
  newName: string,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    if (!newName.trim()) {
      return { success: false, error: "Tên nhóm không được để trống", statusCode: 400 };
    }

    const group = await prisma.chatGroup.findUnique({
      where: { id: groupId },
      include: { members: true },
    });

    if (!group) {
      return { success: false, error: "Không tìm thấy nhóm", statusCode: 404 };
    }

    const isMember = group.members.some((m) => m.userId === currentUserId);
    if (!isMember) {
      return { success: false, error: "Bạn không có quyền đổi tên nhóm này", statusCode: 403 };
    }

    const updated = await prisma.chatGroup.update({
      where: { id: groupId },
      data: { name: newName.trim() },
    });

    return { success: true, data: updated, message: "Đổi tên nhóm thành công" };
  } catch (error: any) {
    console.error("LỖI ĐỔI TÊN NHÓM:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Rời khỏi nhóm chat
 */
export async function leaveChatGroupService(
  groupId: number,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    const group = await prisma.chatGroup.findUnique({
      where: { id: groupId },
      include: { members: true },
    });

    if (!group) {
      return { success: false, error: "Không tìm thấy nhóm", statusCode: 404 };
    }

    const isMember = group.members.some((m) => m.userId === currentUserId);
    if (!isMember) {
      return { success: false, error: "Bạn không phải thành viên của nhóm này", statusCode: 403 };
    }

    // Nếu là trưởng nhóm và còn thành viên khác -> Phải chuyển quyền trước
    if (group.leaderId === currentUserId && group.members.length > 1) {
      return {
        success: false,
        error: "Trưởng nhóm cần chuyển quyền trước khi rời nhóm!",
        statusCode: 400,
      };
    }

    const leaveMessage = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: currentUserId },
        select: { name: true, fullName: true, username: true },
      });
      const displayName = user?.fullName?.trim() || user?.name?.trim() || user?.username || "Thành viên";
      const sysText = `[SYS:LEAVE:${currentUserId}] ${displayName} đã rời khỏi nhóm`;

      const createdMsg = await tx.chatMessage.create({
        data: {
          senderId: currentUserId,
          receiverId: null,
          groupId,
          content: sysText,
          messageType: "TEXT",
          isGiftCard: false,
          createdAt: new Date(),
        },
        include: {
          sender: {
            select: { id: true, name: true, image: true, avatar: true },
          },
        },
      });

      await tx.groupMember.delete({
        where: { groupId_userId: { groupId, userId: currentUserId } },
      });

      return createdMsg;
    });

    // Thu hồi quyền truy cập Socket.IO room tức thì
    if ((global as any).__socketIo) {
      (global as any).__socketIo.in(currentUserId).socketsLeave(`group_${groupId}`);
      (global as any).__socketIo.to(`group_${groupId}`).emit("receive_message", leaveMessage);
    }

    return {
      success: true,
      message: "Đã rời khỏi nhóm",
      data: { leaveMessage },
      leaveMessage,
    };
  } catch (error: any) {
    console.error("LỖI RỜI NHÓM:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}

/**
 * Giải tán nhóm chat (Chỉ trưởng nhóm)
 */
export async function deleteChatGroupService(
  groupId: number,
  currentUserId: string
): Promise<ServiceResult> {
  try {
    const group = await prisma.chatGroup.findUnique({ where: { id: groupId } });
    if (!group) {
      return { success: false, error: "Không tìm thấy nhóm", statusCode: 404 };
    }

    if (group.leaderId !== currentUserId) {
      return { success: false, error: "Chỉ trưởng nhóm mới có quyền giải tán nhóm!", statusCode: 403 };
    }

    await prisma.chatGroup.delete({ where: { id: groupId } });

    // Thông báo giải tán nhóm và giải phóng room
    if ((global as any).__socketIo) {
      (global as any).__socketIo.to(`group_${groupId}`).emit("receive_message", {
        content: `[SYS:DISSOLVE:${groupId}]`,
        groupId,
      });
      (global as any).__socketIo.socketsLeave(`group_${groupId}`);
    }

    return { success: true, message: "Đã giải tán nhóm chat thành công" };
  } catch (error: any) {
    console.error("LỖI GIẢI TÁN NHÓM:", error);
    return { success: false, error: error.message, statusCode: 500 };
  }
}
