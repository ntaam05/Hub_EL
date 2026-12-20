// src/services/settings.service.ts
import { prisma } from "@/lib/prisma";
import { createNotificationSafely, NOTIFICATION_CATEGORY } from "@/services/notification.service";
import { resolveDisplayAvatar } from "@/lib/avatar";
import { revokeAllUserJwtTokens } from "@/lib/jwt-revocation";
import bcrypt from "bcryptjs";
import {
  clearOtpFailedAttempts,
  consumeVerifiedOtpInTx,
  getOtpStorageConfig,
  issueOtpService,
  normalizeEmail,
  SECURITY_MIN_PASSWORD_LENGTH,
  verifyOtpService,
  type OtpStorageRecord,
} from "@/services/otp.service";

export async function getUserSettingsProfileService(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        fullName: true,
        username: true,
        email: true,
        image: true,
        avatar: true,
        bio: true,
        interests: true,
        socialLinks: true,
        privacySettings: true,
        notificationSettings: true,
        level: true,
        xp: true,
        isPro: true,
        role: true,
        createdAt: true,
      },
    });

    if (!user) {
      return { success: false, error: "Người dùng không tồn tại." };
    }

    let parsedInterests: string[] = [];
    try {
      if (user.interests) parsedInterests = JSON.parse(user.interests);
    } catch (_) {}

    let parsedSocialLinks: any[] = [];
    try {
      if (user.socialLinks) parsedSocialLinks = JSON.parse(user.socialLinks);
    } catch (_) {}

    let parsedPrivacy = {
      showOnline: true,
      onlineScope: "everyone",
      publicProfile: true,
      profileScope: "everyone",
    };
    try {
      if (user.privacySettings) {
        parsedPrivacy = { ...parsedPrivacy, ...JSON.parse(user.privacySettings) };
      }
    } catch (_) {}

    let parsedNotifs = {
      allowEmail: true,
      energy: true,
      friendReq: true,
      streak: true,
      wikiShare: true,
    };
    try {
      if (user.notificationSettings) {
        const parsed = parseJsonObjectSafe(user.notificationSettings);
        if (typeof parsed.streak !== "boolean" && typeof parsed.tasks === "boolean") {
          parsed.streak = parsed.tasks;
        }
        parsedNotifs = { ...parsedNotifs, ...parsed };
      }
    } catch (_) {}

    return {
      success: true,
      data: {
        id: user.id,
        name: user.name,
        fullName: user.fullName || user.name || "",
        username: user.username || "",
        email: user.email,
        displayAvatar: resolveDisplayAvatar(user),
        bio: user.bio || "",
        interests: Array.from(new Set(parsedInterests)),
        socialLinks: parsedSocialLinks,
        privacySettings: parsedPrivacy,
        notificationSettings: parsedNotifs,
        level: user.level,
        xp: user.xp,
        isPro: user.isPro,
        role: user.role,
        createdAt: user.createdAt,
      },
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi tải thông tin cài đặt hồ sơ.",
    };
  }
}

export async function updatePersonalProfileService(
  userId: string,
  data: {
    fullName?: string;
    username?: string;
    bio?: string;
    interests?: string[];
    socialLinks?: { platform: string; url: string }[];
  }
) {
  try {
    if (!userId) {
      return { success: false, error: "Chưa xác thực người dùng." };
    }

    const { fullName, username, bio, interests, socialLinks } = data;

    // Kiểm tra trùng username nếu username thay đổi
    if (username && username.trim()) {
      const cleanUsername = username.trim();
      const existingUser = await prisma.user.findFirst({
        where: {
          username: cleanUsername,
          id: { not: userId },
        },
      });
      if (existingUser) {
        return { success: false, error: "Biệt danh này đã có người sử dụng." };
      }
    }

    const updateData: any = {};
    if (fullName !== undefined) {
      updateData.fullName = fullName.trim();
      updateData.name = fullName.trim();
    }
    if (username !== undefined) {
      updateData.username = username.trim() || null;
    }
    if (bio !== undefined) {
      updateData.bio = bio.trim();
    }
    if (interests !== undefined) {
      updateData.interests = JSON.stringify(interests);
    }
    if (socialLinks !== undefined) {
      updateData.socialLinks = JSON.stringify(socialLinks);
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: updateData,
      select: {
        id: true,
        name: true,
        fullName: true,
        username: true,
        bio: true,
        interests: true,
        socialLinks: true,
      },
    });

    if ((global as any).__socketIo) {
      (global as any).__socketIo.to(userId).emit("profile_updated", {
        userId,
        name: updated.name,
        fullName: updated.fullName,
        username: updated.username,
      });
    }

    return {
      success: true,
      message: "Cập nhật hồ sơ thành công!",
      data: updated,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi cập nhật hồ sơ cá nhân.",
    };
  }
}

export async function updateAvatarService(userId: string, imageString: string) {
  try {
    if (!userId) return { success: false, error: "Chưa xác thực người dùng." };
    if (!imageString || typeof imageString !== "string" || !imageString.trim()) {
      return { success: false, error: "Dữ liệu ảnh đại diện không hợp lệ." };
    }

    const trimmed = imageString.trim();

    // 1. Kiểm tra kích thước payload (giới hạn tối đa 5MB)
    const MAX_BASE64_SIZE = 5 * 1024 * 1024; // 5MB
    if (trimmed.length > MAX_BASE64_SIZE) {
      return {
        success: false,
        error: "Kích thước ảnh đại diện vượt quá giới hạn cho phép (tối đa 5MB).",
      };
    }

    // 2. Kiểm tra định dạng: Bắt buộc là Base64 Data URI hợp lệ (jpeg, png, webp, gif) hoặc URL http/https hợp lệ
    const isDataUri = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
    const isHttpUrl = /^https?:\/\/[^\s$.?#].[^\s]*$/.test(trimmed);

    if (!isDataUri && !isHttpUrl) {
      return {
        success: false,
        error: "Định dạng ảnh đại diện không hợp lệ. Chỉ chấp nhận Base64 Data URI (JPEG, PNG, WebP, GIF) hoặc liên kết URL hợp lệ.",
      };
    }

    await prisma.user.update({
      where: { id: userId },
      data: { image: trimmed },
    });

    if ((global as any).__socketIo) {
      (global as any).__socketIo.to(userId).emit("profile_updated", {
        userId,
        image: trimmed,
        avatar: trimmed,
      });
    }

    return {
      success: true,
      message: "Cập nhật ảnh đại diện thành công!",
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi cập nhật ảnh đại diện.",
    };
  }
}

export async function getSecurityInfoService(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { accounts: true },
    });

    if (!user) {
      return { success: false, error: "Người dùng không tồn tại." };
    }

    const isOAuth = user.accounts.length > 0 || !user.password;
    return {
      success: true,
      data: {
        isOAuth,
        email: user.email,
        hasPassword: !!user.password,
      },
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi tải thông tin bảo mật.",
    };
  }
}

export type SecurityOtpPurpose = "security" | "delete_account";

export async function sendSecurityOtpService(
  email: string,
  purpose: SecurityOtpPurpose = "security"
) {
  try {
    if (!email || !email.trim()) {
      return { success: false, error: "Email không được để trống." };
    }

    const cleanEmail = normalizeEmail(email);
    const user = await prisma.user.findUnique({
      where: { email: cleanEmail },
    });

    if (!user) {
      return { success: false, error: "Không tìm thấy tài khoản với email này." };
    }

    const otpRes = await issueOtpService({
      email: cleanEmail,
      purpose,
      ttlMs: 5 * 60 * 1000,
      recipientEmail: user.email,
      existingEmail: user.email,
      subject: "Mã Xác Thực Tài Khoản Hub-EL",
      htmlBuilder: (code) => `
        <div style="font-family: Arial, sans-serif; padding: 20px; max-width: 500px; margin: auto; border: 1px solid #e2e8f0; borderRadius: 12px;">
          <h2 style="color: #2563eb; text-align: center;">Yêu cầu xác thực tài khoản Hub-EL</h2>
          <p>Mã xác thực (OTP) của bạn là:</p>
          <div style="font-size: 32px; font-weight: bold; letter-spacing: 6px; text-align: center; color: #1e40af; background: #eff6ff; padding: 14px; border-radius: 8px;">
            ${code}
          </div>
          <p style="color: #64748b; font-size: 13px; margin-top: 15px;">Mã này sẽ hết hạn sau <strong>5 phút</strong>. Vui lòng tuyệt đối không chia sẻ mã này cho bất kỳ ai.</p>
        </div>
      `,
    });

    if (!otpRes.success) {
      return { success: false, error: otpRes.error };
    }

    return {
      success: true,
      message: "Đã gửi mã xác thực 6 số vào hộp thư Email của bạn!",
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi gửi mã xác thực qua Email.",
    };
  }
}

export async function verifySecurityOtpService(email: string, code: string) {
  try {
    if (!email || !code) {
      return { success: false, error: "Vui lòng nhập đầy đủ email và mã OTP." };
    }

    const verifyRes = await verifyOtpService({
      email,
      code,
      purpose: "security",
      consume: false,
    });

    if (!verifyRes.success) {
      return { success: false, error: verifyRes.error };
    }

    return {
      success: true,
      message: "Xác thực mã OTP thành công!",
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi kiểm tra mã xác thực.",
    };
  }
}

export async function changePasswordService(
  userId: string,
  oldPass: string,
  newPass: string
) {
  try {
    if (!userId) return { success: false, error: "Chưa xác thực người dùng." };
    if (!newPass || newPass.length < 8) {
      return { success: false, error: "Mật khẩu mới phải dài ít nhất 8 ký tự." };
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.password) {
      return {
        success: false,
        error: "Tài khoản đăng nhập bằng Google không có mật khẩu trực tiếp.",
      };
    }

    const isValid = await bcrypt.compare(oldPass, user.password);
    if (!isValid) {
      return { success: false, error: "Mật khẩu hiện tại không chính xác." };
    }

    const hashed = await bcrypt.hash(newPass, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashed },
    });

    await revokeAllUserJwtTokens(userId);

    await createNotificationSafely({
      userId,
      category: NOTIFICATION_CATEGORY.SYSTEM,
      type: "PASSWORD_CHANGED",
      title: "Đổi mật khẩu thành công",
      message: "Mật khẩu tài khoản Hub-EL của bạn vừa được cập nhật. Nếu không phải bạn thực hiện, hãy khôi phục ngay.",
      actionUrl: "/settings",
    });

    return {
      success: true,
      message: "Đổi mật khẩu thành công!",
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi cập nhật mật khẩu mới.",
    };
  }
}

export async function resetPasswordWithOtpService(
  email: string,
  code: string,
  newPass: string
) {
  try {
    if (!email || !code || !newPass) {
      return { success: false, error: "Thiếu thông tin đặt lại mật khẩu." };
    }
    if (newPass.length < SECURITY_MIN_PASSWORD_LENGTH) {
      return {
        success: false,
        error: `Mật khẩu mới phải dài ít nhất ${SECURITY_MIN_PASSWORD_LENGTH} ký tự.`,
      };
    }

    const cleanEmail = normalizeEmail(email);
    const verifyRes = await verifyOtpService({
      email: cleanEmail,
      code,
      purpose: "security",
      consume: false,
    });

    if (!verifyRes.success) {
      return { success: false, error: verifyRes.error };
    }

    const user = await prisma.user.findUnique({ where: { email: cleanEmail } });
    if (!user) {
      return { success: false, error: "Tài khoản không tồn tại." };
    }

    const hashed = await bcrypt.hash(newPass, 12);
    await prisma.$transaction(async (tx) => {
      const consumed = await consumeVerifiedOtpInTx(tx, verifyRes.record);
      if (!consumed) {
        throw new Error("OTP_ALREADY_CONSUMED");
      }
      await tx.user.update({
        where: { id: user.id },
        data: { password: hashed },
      });
    });

    clearOtpFailedAttempts(cleanEmail, "security");
    await revokeAllUserJwtTokens(user.id);

    return {
      success: true,
      message: "Đặt lại mật khẩu thành công! Vui lòng đăng nhập lại.",
    };
  } catch (error: any) {
    if (error instanceof Error && error.message === "OTP_ALREADY_CONSUMED") {
      return { success: false, error: "Mã xác thực không đúng hoặc đã hết hạn." };
    }
    return {
      success: false,
      error: error.message || "Lỗi đặt lại mật khẩu bằng mã OTP.",
    };
  }
}

export async function getPrivacySettingsService(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { privacySettings: true },
    });

    let privacy = {
      showOnline: true,
      onlineScope: "everyone",
      publicProfile: true,
      profileScope: "everyone",
    };

    if (user?.privacySettings) {
      try {
        privacy = { ...privacy, ...JSON.parse(user.privacySettings) };
      } catch (_) {}
    }

    return { success: true, data: privacy };
  } catch (error: any) {
    return { success: false, error: error.message || "Lỗi tải quyền riêng tư." };
  }
}

const ALLOWED_PRIVACY_SCOPES = new Set(["everyone", "friends"]);
const ALLOWED_FEEDBACK_CATEGORIES = new Set([
  "Góp ý tính năng",
  "Báo lỗi hệ thống",
  "Yêu cầu hỗ trợ",
  "Khác",
]);

function parseJsonObjectSafe(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
}

export async function updatePrivacySettingsService(
  userId: string,
  privacyData: any
) {
  try {
    if (!privacyData || typeof privacyData !== "object" || Array.isArray(privacyData)) {
      return { success: false, error: "Dữ liệu quyền riêng tư không hợp lệ." };
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { privacySettings: true },
    });
    if (!user) {
      return { success: false, error: "Người dùng không tồn tại." };
    }

    const merged: Record<string, unknown> = parseJsonObjectSafe(user.privacySettings);
    const input = privacyData as Record<string, unknown>;

    if (typeof input.showOnline === "boolean") merged.showOnline = input.showOnline;
    if (typeof input.publicProfile === "boolean") merged.publicProfile = input.publicProfile;
    if (typeof input.onlineScope === "string" && ALLOWED_PRIVACY_SCOPES.has(input.onlineScope)) {
      merged.onlineScope = input.onlineScope;
    }
    if (typeof input.profileScope === "string" && ALLOWED_PRIVACY_SCOPES.has(input.profileScope)) {
      merged.profileScope = input.profileScope;
    }

    await prisma.user.update({
      where: { id: userId },
      data: { privacySettings: JSON.stringify(merged) },
    });

    return {
      success: true,
      message: "Đã lưu cài đặt quyền riêng tư!",
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Lỗi lưu quyền riêng tư." };
  }
}

export async function getNotificationSettingsService(userId: string) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationSettings: true },
    });

    let notifs = {
      allowEmail: true,
      energy: true,
      friendReq: true,
      streak: true,
      wikiShare: true,
    };

    if (user?.notificationSettings) {
      try {
        const parsed = parseJsonObjectSafe(user.notificationSettings);
        // Tương thích khóa cũ `tasks` nếu `streak` chưa từng được lưu
        if (typeof parsed.streak !== "boolean" && typeof parsed.tasks === "boolean") {
          parsed.streak = parsed.tasks;
        }
        notifs = { ...notifs, ...parsed };
      } catch (_) {}
    }

    return { success: true, data: notifs };
  } catch (error: any) {
    return { success: false, error: error.message || "Lỗi tải cài đặt thông báo." };
  }
}

export async function updateNotificationSettingsService(
  userId: string,
  notifData: any
) {
  try {
    if (!notifData || typeof notifData !== "object" || Array.isArray(notifData)) {
      return { success: false, error: "Dữ liệu cài đặt thông báo không hợp lệ." };
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { notificationSettings: true },
    });
    if (!user) {
      return { success: false, error: "Người dùng không tồn tại." };
    }

    const merged: Record<string, unknown> = parseJsonObjectSafe(user.notificationSettings);
    const input = notifData as Record<string, unknown>;

    for (const key of ["allowEmail", "energy", "friendReq", "streak", "wikiShare"] as const) {
      if (typeof input[key] === "boolean") {
        merged[key] = input[key];
      }
    }

    await prisma.user.update({
      where: { id: userId },
      data: { notificationSettings: JSON.stringify(merged) },
    });

    return {
      success: true,
      message: "Đã lưu cài đặt thông báo Email!",
    };
  } catch (error: any) {
    return { success: false, error: error.message || "Lỗi lưu cài đặt thông báo." };
  }
}

export async function submitFeedbackService(
  userId: string | null,
  userName: string | null,
  content: string,
  category?: string
) {
  try {
    if (typeof content !== "string" || !content.trim()) {
      return { success: false, error: "Nội dung góp ý không được để trống." };
    }

    const trimmedContent = content.trim();
    if (trimmedContent.length > 2000) {
      return {
        success: false,
        error: "Nội dung góp ý không được vượt quá 2000 ký tự.",
      };
    }

    let formattedContent = trimmedContent;
    if (category !== undefined && category !== null) {
      if (typeof category !== "string") {
        return { success: false, error: "Danh mục góp ý không hợp lệ." };
      }
      const trimmedCategory = category.trim();
      if (trimmedCategory.length > 0) {
        if (!ALLOWED_FEEDBACK_CATEGORIES.has(trimmedCategory)) {
          return { success: false, error: "Danh mục góp ý không hợp lệ." };
        }
        formattedContent = `[${trimmedCategory}] ${trimmedContent}`;
      }
    }

    await prisma.feedback.create({
      data: {
        userId,
        userName,
        content: formattedContent,
      },
    });

    return {
      success: true,
      message: "Cảm ơn bạn đã đóng góp ý kiến để hoàn thiện Hub-EL!",
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi gửi đóng góp ý kiến.",
    };
  }
}

export async function getInterestTagsService() {
  try {
    const tags = await prisma.interestTag.findMany({
      orderBy: { name: "asc" },
    });
    return {
      success: true,
      data: tags.map((t) => t.name),
    };
  } catch (error: any) {
    return {
      success: false,
      error: error.message || "Lỗi tải danh mục sở thích.",
    };
  }
}

export interface DeleteAccountVerificationOptions {
  password?: string;
  otpCode?: string;
  requireReauth?: boolean;
}

export async function deleteAccountService(
  userId: string,
  options: DeleteAccountVerificationOptions = {}
) {
  try {
    if (!userId) {
      return {
        success: false,
        code: "UNAUTHORIZED",
        statusCode: 401,
        error: "Chưa xác thực người dùng.",
      };
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, password: true },
    });

    if (!user) {
      return {
        success: false,
        code: "USER_NOT_FOUND",
        statusCode: 404,
        error: "Không tìm thấy người dùng.",
      };
    }

    const requireReauth = options.requireReauth ?? true;
    const providedPassword =
      typeof options.password === "string" && options.password.length > 0
        ? options.password
        : null;
    const providedOtp =
      typeof options.otpCode === "string" && options.otpCode.trim().length > 0
        ? options.otpCode.trim()
        : null;

    let consumedOtpRecord: OtpStorageRecord | null = null;
    const cleanEmail = normalizeEmail(user.email);

    if (requireReauth) {
      if (user.password && providedPassword) {
        const isPasswordValid = await bcrypt.compare(providedPassword, user.password);
        if (!isPasswordValid) {
          return {
            success: false,
            code: "INVALID_PASSWORD",
            statusCode: 401,
            error: "Mật khẩu xác nhận không chính xác.",
          };
        }
      } else if (providedOtp) {
        const otpRes = await verifyOtpService({
          email: cleanEmail,
          code: providedOtp,
          purpose: "delete_account",
          consume: false,
        });
        if (!otpRes.success) {
          return {
            success: false,
            code: otpRes.code,
            statusCode: otpRes.statusCode,
            error: otpRes.error,
          };
        }
        consumedOtpRecord = otpRes.record;
      } else {
        return {
          success: false,
          code: "REAUTH_REQUIRED",
          statusCode: 400,
          error: user.password
            ? "Vui lòng nhập mật khẩu hoặc mã OTP để xác nhận xóa tài khoản."
            : "Vui lòng xác nhận bằng mã OTP gửi qua Email trước khi xóa tài khoản.",
        };
      }
    }

    await prisma.$transaction(async (tx) => {
      if (consumedOtpRecord) {
        const consumed = await consumeVerifiedOtpInTx(tx, consumedOtpRecord);
        if (!consumed) {
          throw new Error("OTP_ALREADY_CONSUMED");
        }
      }

      await tx.userStats.deleteMany({ where: { userId } });
      await tx.account.deleteMany({ where: { userId } });
      await tx.session.deleteMany({ where: { userId } });
      await tx.userInventory.deleteMany({ where: { userId } });
      await tx.userTaskProgress.deleteMany({ where: { userId } });
      await tx.userProgress.deleteMany({ where: { userId } });
      await tx.quizAttempt.deleteMany({ where: { userId } });
      await tx.quizSession.deleteMany({ where: { userId } });
      await tx.dailyGacha.deleteMany({ where: { userId } });
      await tx.userAchievement.deleteMany({ where: { userId } });
      await tx.streakFreezeUsage.deleteMany({ where: { userId } });
      await tx.friendship.deleteMany({
        where: { OR: [{ userId1: userId }, { userId2: userId }] },
      });
      await tx.favoriteVideo.deleteMany({ where: { userId } });
      await tx.favoritePlaylist.deleteMany({ where: { userId } });
      await tx.wikiQuizAttempt.deleteMany({ where: { userId } });
      await tx.dailyStat.deleteMany({ where: { userId } });
      await tx.coinTransaction.deleteMany({ where: { userId } });
      await tx.chatMessage.deleteMany({
        where: { OR: [{ senderId: userId }, { receiverId: userId }] },
      });
      await tx.groupMember.deleteMany({ where: { userId } });

      const ledGroups = await tx.chatGroup.findMany({
        where: { leaderId: userId },
        include: {
          members: {
            orderBy: { joinedAt: "asc" },
            take: 1,
            select: { userId: true },
          },
        },
      });
      for (const group of ledGroups) {
        if (group.members.length > 0) {
          await tx.chatGroup.update({
            where: { id: group.id },
            data: { leaderId: group.members[0].userId },
          });
        } else {
          await tx.chatMessage.deleteMany({ where: { groupId: group.id } });
          await tx.chatGroup.delete({ where: { id: group.id } });
        }
      }

      await tx.order.deleteMany({ where: { userId } });
      await tx.feedback.deleteMany({ where: { userId } });
      await tx.reportedVideo.deleteMany({ where: { reportedBy: userId } });
      await tx.verificationCode.deleteMany({
        where: {
          OR: [
            { email: user.email },
            { email: cleanEmail },
            { email: getOtpStorageConfig(cleanEmail, "delete_account").primaryKey },
            { email: getOtpStorageConfig(cleanEmail, "register").primaryKey },
            { email: getOtpStorageConfig(cleanEmail, "reset_password").primaryKey },
          ],
        },
      });

      await tx.user.delete({ where: { id: userId } });
    });

    await revokeAllUserJwtTokens(userId);

    return {
      success: true,
      message: "Tài khoản của bạn đã được xóa vĩnh viễn.",
    };
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "OTP_ALREADY_CONSUMED") {
      return {
        success: false,
        code: "INVALID_OTP",
        statusCode: 400,
        error: "Mã xác thực OTP đã được sử dụng hoặc hết hạn.",
      };
    }
    return {
      success: false,
      code: "DELETE_ACCOUNT_FAILED",
      statusCode: 500,
      error: error instanceof Error ? error.message : "Lỗi xóa tài khoản vĩnh viễn.",
    };
  }
}

