"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { checkProvidedUserIdMatch, requireActiveUserAction } from "@/lib/auth-guard";
import {
  searchUsersService,
  addFriendService,
  getPendingRequestsService,
  respondFriendRequestService,
  getFriendsListService,
  removeFriendService,
  getOtherUserProfileService,
  blockUserService,
  getBlockedUsersService,
  unblockUserService,
} from "@/services/friends.service";
import {
  sendMessageService,
  leaveChatGroupService,
} from "@/services/chat.service";

function errMsg(error: unknown, fallback = "Lỗi máy chủ"): string {
  return error instanceof Error ? error.message : fallback;
}

function safeRevalidatePath(path: string, type?: "layout" | "page") {
  try {
    if (type) {
      revalidatePath(path, type);
    } else {
      revalidatePath(path);
    }
  } catch {
    // Ignore error when called outside Next.js request context (e.g. CLI tests)
  }
}

async function canReadGroup(groupId: number, userId: string): Promise<boolean> {
  const group = await prisma.chatGroup.findFirst({
    where: {
      id: groupId,
      OR: [
        { leaderId: userId },
        { members: { some: { userId } } },
        { messages: { some: { senderId: userId } } },
      ],
    },
    select: { id: true },
  });
  return Boolean(group);
}

async function isActiveGroupMember(groupId: number, userId: string): Promise<boolean> {
  const membership = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId } },
    select: { id: true },
  });
  if (membership) return true;
  const group = await prisma.chatGroup.findUnique({
    where: { id: groupId },
    select: { leaderId: true },
  });
  return group?.leaderId === userId;
}

// 1. TÌM KIẾM NGƯỜI DÙNG (BẰNG TÊN HOẶC ID)
export async function searchUsersAction(query: string, currentUserId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, error: guard.error, data: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
  if (!match.ok) {
    return { success: false, error: match.error, data: undefined };
  }

  return await searchUsersService(query, guard.userId);
}

// 2. GỬI LỜI MỜI KẾT BẠN
export async function addFriendAction(currentUserId: string, targetUserId: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error };
  }

  const result = await addFriendService(guard.userId, targetUserId);
  if (result.success) {
    safeRevalidatePath("/social");
  }
  return result;
}

// 3. LẤY DANH SÁCH LỜI MỜI
export async function getPendingRequestsAction(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, error: guard.error, data: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, error: match.error, data: undefined };
  }

  return await getPendingRequestsService(guard.userId);
}

// 4. ĐỒNG Ý / TỪ CHỐI KẾT BẠN (chỉ người nhận userId2 mới được phép phản hồi)
export async function respondFriendRequestAction(friendshipId: number, accept: boolean) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, error: guard.error, senderId: undefined };
  }

  const result = await respondFriendRequestService(friendshipId, accept, guard.userId);
  if (result.success) {
    safeRevalidatePath("/social");
  }
  return {
    ...result,
    senderId: result.data?.senderId,
  };
}

// 5. LẤY DANH SÁCH BẠN BÈ ĐÃ KẾT BẠN
export async function getFriendsListAction(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, error: guard.error, data: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, error: match.error, data: undefined };
  }

  return await getFriendsListService(guard.userId);
}

// 6 & 7. LỊCH SỬ CHAT VÀ GỬI TIN NHẮN
export async function getChatHistoryAction(
  currentUserId: string,
  targetId: string,
  isGroup: boolean = false
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false, code: match.code, error: match.error };
    }
    const authUserId = guard.userId;

    if (isGroup) {
      const groupId = Number(targetId);
      if (!Number.isInteger(groupId) || groupId <= 0) {
        return { success: false, error: "ID nhóm chat không hợp lệ." };
      }
      const allowed = await canReadGroup(groupId, authUserId);
      if (!allowed) {
        return { success: false, code: "FORBIDDEN", error: "Bạn không thuộc nhóm chat này!" };
      }

      const messages = await prisma.chatMessage.findMany({
        where: { groupId },
        orderBy: { createdAt: "asc" },
        include: {
          sender: { select: { id: true, name: true, image: true, avatar: true } },
        },
      });
      return { success: true, data: messages };
    }

    const messages = await prisma.chatMessage.findMany({
      where: {
        OR: [
          { senderId: authUserId, receiverId: targetId },
          { senderId: targetId, receiverId: authUserId },
        ],
      },
      orderBy: { createdAt: "asc" },
    });
    return { success: true, data: messages };
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

export async function sendMessageAction(
  senderId: string,
  receiverId: string | null,
  content: string,
  messageType: "TEXT" | "IMAGE" | "WIKI_CARD" | "SHARE_VIDEO" = "TEXT",
  fileUrl?: string,
  isGiftCard: boolean = false,
  groupId?: number
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, senderId);
    if (!match.ok) {
      return { success: false, code: match.code, error: match.error };
    }

    const res = await sendMessageService(
      guard.userId,
      receiverId,
      content,
      messageType,
      fileUrl,
      isGiftCard,
      groupId
    );
    if (!res.success) {
      return {
        success: false,
        code: res.code,
        error: res.error || "Không thể gửi tin nhắn",
      };
    }

    return { success: true, data: res.data };
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

// ==========================================
// THÊM MỚI: TÍNH NĂNG CHAT NHÓM
// ==========================================

export async function getChatGroupsAction(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, error: match.error };
    }
    const authUserId = guard.userId;

    const groups = await prisma.chatGroup.findMany({
      where: {
        OR: [
          { members: { some: { userId: authUserId } } },
          { messages: { some: { senderId: authUserId } } },
        ],
      },
      include: { members: true },
    });

    const patchedGroups = groups.map((g) => {
      const isStillMember = g.members.some((m) => m.userId === authUserId);
      return {
        ...g,
        leaderId: g.leaderId || (g.members.length > 0 ? g.members[0].userId : null),
        isKicked: !isStillMember,
      };
    });

    return { success: true, data: patchedGroups };
  } catch (error: unknown) {
    console.error("LỖI LẤY DANH SÁCH NHÓM:", error);
    return { success: false, error: errMsg(error) };
  }
}

export async function updateGroupAvatarAction(groupId: number, avatarUrl: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const isMember = await isActiveGroupMember(groupId, guard.userId);
    if (!isMember) {
      return {
        success: false,
        code: "FORBIDDEN",
        error: "Bạn không có quyền đổi ảnh nhóm này!",
      };
    }

    await prisma.chatGroup.update({
      where: { id: groupId },
      data: { avatar: avatarUrl },
    });
    safeRevalidatePath("/social");
    return { success: true, message: "Cập nhật ảnh nhóm thành công" };
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

export async function createChatGroupAction(
  creatorId: string,
  memberIds: string[],
  groupName: string
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, creatorId);
    if (!match.ok) {
      return { success: false, code: match.code, error: match.error };
    }
    const authUserId = guard.userId;

    const allMembers = Array.from(new Set([authUserId, ...memberIds.filter(Boolean)]));
    const group = await prisma.chatGroup.create({
      data: {
        name: groupName,
        leaderId: authUserId,
        members: { create: allMembers.map((id) => ({ userId: id })) },
      },
    });
    safeRevalidatePath("/social");
    return { success: true, data: group };
  } catch (error: unknown) {
    console.error("LỖI TẠO NHÓM CHAT:", error);
    return { success: false, error: errMsg(error) };
  }
}

export async function renameChatGroupAction(groupId: number, newName: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const isMember = await isActiveGroupMember(groupId, guard.userId);
    if (!isMember) {
      return {
        success: false,
        code: "FORBIDDEN",
        error: "Bạn không có quyền đổi tên nhóm này!",
      };
    }

    await prisma.chatGroup.update({ where: { id: groupId }, data: { name: newName } });
    safeRevalidatePath("/social");
    return { success: true };
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

export async function getGroupMembersAction(groupId: number) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const allowed = await canReadGroup(groupId, guard.userId);
    if (!allowed) {
      return {
        success: false,
        code: "FORBIDDEN",
        error: "Bạn không thuộc nhóm chat này!",
      };
    }

    const members = await prisma.groupMember.findMany({
      where: { groupId },
      include: { user: { select: { id: true, name: true, avatar: true, image: true } } },
    });
    return { success: true, data: members.map((m) => m.user) };
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

// 8. HỦY KẾT BẠN
export async function removeFriendAction(currentUserId: string, friendId: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error };
  }

  const result = await removeFriendService(guard.userId, friendId);
  if (result.success) {
    safeRevalidatePath("/social");
    safeRevalidatePath("/profile/[id]", "page");
  }
  return result;
}

// 9. LẤY THÔNG TIN PROFILE
export async function getOtherUserProfile(targetUserId: string, currentUserId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, error: guard.error, data: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
  if (!match.ok) {
    return { success: false, error: match.error, data: undefined };
  }

  return await getOtherUserProfileService(targetUserId, guard.userId);
}

// 10. CHẶN NGƯỜI DÙNG
export async function blockUserAction(currentUserId: string, targetUserId: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error };
  }

  const result = await blockUserService(guard.userId, targetUserId);
  if (result.success) {
    safeRevalidatePath("/social");
  }
  return result;
}

// 11. LẤY DANH SÁCH NGƯỜI ĐÃ CHẶN
export async function getBlockedUsersAction(userId?: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, error: guard.error, data: undefined };
  }
  const match = checkProvidedUserIdMatch(guard.userId, userId);
  if (!match.ok) {
    return { success: false, error: match.error, data: undefined };
  }

  return await getBlockedUsersService(guard.userId);
}

// 12. BỎ CHẶN NGƯỜI DÙNG
export async function unblockUserAction(currentUserId: string, targetUserId: string) {
  const guard = await requireActiveUserAction();
  if (!guard.ok) {
    return { success: false, code: guard.code, error: guard.error };
  }
  const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
  if (!match.ok) {
    return { success: false, code: match.code, error: match.error };
  }

  const result = await unblockUserService(guard.userId, targetUserId);
  if (result.success) {
    safeRevalidatePath("/social");
    safeRevalidatePath("/settings");
  }
  return result;
}

// 13. LẤY DANH SÁCH THẺ WIKI CỦA USER ĐỂ CHIA SẺ
export async function getOwnedWikiCardsAction(userId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, userId);
    if (!match.ok) {
      return { success: false, code: match.code, error: match.error };
    }

    const inventory = await prisma.userInventory.findMany({
      where: { userId: guard.userId },
      include: {
        card: { select: { id: true, title: true, rarity: true, imageUrl: true } },
      },
      orderBy: { acquiredAt: "desc" },
    });
    return { success: true, data: inventory.map((i) => i.card) };
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

// ==========================================
// 14. MỞ HỘP QUÀ WIKI VÀ CHUYỂN QUYỀN SỞ HỮU (chống replay & IDOR)
// ==========================================
export async function claimWikiGiftAction(messageId: number, currentUserId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false, code: match.code, error: match.error };
    }
    const authUserId = guard.userId;

    return await prisma.$transaction(async (tx) => {
      const msg = await tx.chatMessage.findUnique({ where: { id: messageId } });
      if (!msg) throw new Error("Không tìm thấy hộp quà.");
      if (msg.receiverId !== authUserId) throw new Error("Đây không phải quà của bạn.");
      if (!msg.isGiftCard) throw new Error("Tin nhắn này không phải hộp quà.");

      let cardData: { id?: number; rarity?: string; claimed?: boolean } = {};
      try {
        cardData = JSON.parse(msg.fileUrl || "{}");
      } catch {}
      if (cardData.claimed) throw new Error("Quà này đã được mở.");

      const cardId = cardData.id;
      if (!cardId) throw new Error("Dữ liệu thẻ bị lỗi.");

      const claimedFileUrl = JSON.stringify({ ...cardData, claimed: true });
      const claimGuard = await tx.chatMessage.updateMany({
        where: {
          id: messageId,
          receiverId: authUserId,
          isGiftCard: true,
          fileUrl: msg.fileUrl,
        },
        data: {
          fileUrl: claimedFileUrl,
          content: "Bạn đã nhận một thẻ Wiki!",
        },
      });

      if (claimGuard.count !== 1) {
        throw new Error("Quà này đã được xử lý trước đó.");
      }

      const senderInventory = await tx.userInventory.findFirst({
        where: { userId: msg.senderId, cardId },
      });

      if (!senderInventory) {
        await tx.chatMessage.update({
          where: { id: messageId },
          data: {
            content: "Hộp quà đã hỏng do người gửi không còn sở hữu thẻ này.",
          },
        });
        throw new Error("Người gửi không còn sở hữu thẻ này nữa.");
      }

      await tx.userInventory.delete({ where: { id: senderInventory.id } });

      const receiverInventory = await tx.userInventory.findUnique({
        where: { userId_cardId: { userId: authUserId, cardId } },
      });

      let stardustGained = 0;
      if (receiverInventory) {
        const STARDUST_MAP: Record<string, number> = {
          N: 1,
          R: 5,
          SR: 20,
          SSR: 100,
          UR: 500,
          LR: 1000,
          MR: 5000,
        };
        stardustGained = STARDUST_MAP[cardData.rarity || "N"] || 1;
        await tx.user.update({
          where: { id: authUserId },
          data: { stardust: { increment: stardustGained } },
        });
      } else {
        await tx.userInventory.create({
          data: { userId: authUserId, cardId, source: "SHARED" },
        });
      }

      const updatedMsg = await tx.chatMessage.findUnique({ where: { id: messageId } });
      return { success: true, data: updatedMsg, stardust: stardustGained };
    });
  } catch (error: unknown) {
    return { success: false, error: errMsg(error) };
  }
}

export async function removeGroupMemberAction(
  groupId: number,
  memberId: string,
  currentUserId?: string
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false as const, code: match.code, error: match.error };
    }

    const group = await prisma.chatGroup.findUnique({ where: { id: groupId } });
    if (!group || group.leaderId !== guard.userId) {
      return { success: false as const, error: "Bạn không phải trưởng nhóm!" };
    }
    await prisma.groupMember.delete({
      where: { groupId_userId: { groupId, userId: memberId } },
    });
    safeRevalidatePath("/social");
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function transferLeadershipAction(
  groupId: number,
  newLeaderId: string,
  currentUserId?: string
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false as const, code: match.code, error: match.error };
    }

    const group = await prisma.chatGroup.findUnique({ where: { id: groupId } });
    if (!group || group.leaderId !== guard.userId) {
      return { success: false as const, error: "Bạn không phải trưởng nhóm!" };
    }
    const targetMember = await prisma.groupMember.findUnique({
      where: { groupId_userId: { groupId, userId: newLeaderId } },
      select: { id: true },
    });
    if (!targetMember) {
      return { success: false as const, error: "Người nhận quyền không phải thành viên của nhóm!" };
    }

    await prisma.chatGroup.update({ where: { id: groupId }, data: { leaderId: newLeaderId } });
    safeRevalidatePath("/social");
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function deleteChatGroupAction(groupId: number, currentUserId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false as const, code: match.code, error: match.error };
    }

    const group = await prisma.chatGroup.findUnique({ where: { id: groupId } });
    if (!group || group.leaderId !== guard.userId) {
      return { success: false as const, error: "Bạn không phải trưởng nhóm!" };
    }
    await prisma.chatGroup.delete({ where: { id: groupId } });
    safeRevalidatePath("/social");
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function leaveChatGroupAction(groupId: number, currentUserId?: string) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false as const, code: match.code, error: match.error };
    }

    const res = await leaveChatGroupService(groupId, guard.userId);
    if (!res.success) {
      return {
        success: false as const,
        error: res.error || "Không thể rời nhóm chat!",
      };
    }

    safeRevalidatePath("/social");
    return { success: true as const, leaveMessage: res.leaveMessage };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}

export async function addMemberToGroupAction(
  groupId: number,
  memberId: string,
  currentUserId?: string
) {
  try {
    const guard = await requireActiveUserAction();
    if (!guard.ok) {
      return { success: false as const, code: guard.code, error: guard.error };
    }
    const match = checkProvidedUserIdMatch(guard.userId, currentUserId);
    if (!match.ok) {
      return { success: false as const, code: match.code, error: match.error };
    }

    const group = await prisma.chatGroup.findUnique({ where: { id: groupId } });
    if (!group || group.leaderId !== guard.userId) {
      return { success: false as const, error: "Chỉ trưởng nhóm mới được thêm người!" };
    }

    await prisma.groupMember.create({ data: { groupId, userId: memberId } });
    safeRevalidatePath("/social");
    return { success: true as const };
  } catch (error: unknown) {
    return { success: false as const, error: errMsg(error) };
  }
}
