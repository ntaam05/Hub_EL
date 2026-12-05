import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/mail/mail";
import { verifyCronBearerAuth } from "@/lib/cron-auth";

function getVnDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getAppBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    process.env.NEXTAUTH_URL ||
    (process.env.NODE_ENV !== "production" ? "http://localhost:3000" : "");
  return configured.replace(/\/$/, "");
}

export async function GET(request: Request) {
  try {
    const cronAuth = verifyCronBearerAuth(request);
    if (!cronAuth.ok) {
      return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
    }

    const users = await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        currentStreak: true,
        lastStudyDate: true,
        aiTokens: true,
        level: true,
        isPro: true,
        notificationSettings: true,
      },
    });

    const todayVnKey = getVnDateKey(new Date());
    const appBaseUrl = getAppBaseUrl();
    let sentCount = 0;

    for (const user of users) {
      if (!user.email || !user.notificationSettings) continue;

      let settings: {
        allowEmail?: boolean;
        streak?: boolean;
        tasks?: boolean;
        energy?: boolean;
      } = {};
      try {
        settings = JSON.parse(user.notificationSettings) as {
          allowEmail?: boolean;
          streak?: boolean;
          tasks?: boolean;
          energy?: boolean;
        };
      } catch {
        continue;
      }

      if (settings.allowEmail === false) continue;

      const safeName = escapeHtml(user.name || "bạn");
      const isStreakReminderEnabled =
        typeof settings.streak === "boolean"
          ? settings.streak === true
          : settings.tasks === true;

      // -------- A. NHẮC NHỞ CHUỖI (ƯU TIÊN KHÓA STREAK, TƯƠNG THÍCH NGƯỢC TASKS CŨ) --------
      if (isStreakReminderEnabled && user.currentStreak && user.currentStreak > 0) {
        let hasStudiedToday = false;
        if (user.lastStudyDate) {
          const lastStudyVnKey = getVnDateKey(new Date(user.lastStudyDate));
          if (todayVnKey === lastStudyVnKey) hasStudiedToday = true;
        }

        if (!hasStudiedToday) {
          const quizzesUrl = appBaseUrl ? `${appBaseUrl}/quizzes` : "/quizzes";
          const content = `
            <div style="font-family: Arial; padding: 20px; text-align: center;">
              <h2>Đừng để mất chuỗi ${user.currentStreak} ngày 🔥 của bạn!</h2>
              <p>Chào ${safeName}, bạn chưa học bài hôm nay. Hãy vào Hub-EL ngay để giữ chuỗi và nhận phần thưởng nhé!</p>
              <a href="${quizzesUrl}" style="display: inline-block; padding: 10px 20px; background: #ea580c; color: white; text-decoration: none; border-radius: 8px; margin-top: 15px;">Vào học ngay</a>
            </div>
          `;
          await sendEmail(
            user.email,
            `🔥 Cảnh báo mất chuỗi ${user.currentStreak} ngày!`,
            content
          );
          sentCount++;
          continue;
        }
      }

      // -------- B. NHẮC NHỞ NĂNG LƯỢNG ĐẦY (NẾU BẬT ENERGY: TRUE) --------
      if (settings.energy === true) {
        const baseCap = 50 + ((user.level || 1) - 1) * 5;
        const maxEnergy = user.isPro ? baseCap + 50 : baseCap;

        if (user.aiTokens && user.aiTokens >= maxEnergy) {
          const dashboardUrl = appBaseUrl ? `${appBaseUrl}/dashboard` : "/dashboard";
          const content = `
            <div style="font-family: Arial; padding: 20px; text-align: center;">
              <h2 style="color: #3b82f6;">⚡ Năng lượng AI của bạn đã đầy!</h2>
              <p>Chào ${safeName}, thanh năng lượng AI của bạn đang ở mức tối đa (${maxEnergy}/${maxEnergy}).</p>
              <p>Đừng để phí, hãy vào làm bài tập hoặc chat với AI ngay nhé!</p>
              <a href="${dashboardUrl}" style="display: inline-block; padding: 10px 20px; background: #3b82f6; color: white; text-decoration: none; border-radius: 8px; margin-top: 15px;">Vào ứng dụng</a>
            </div>
          `;
          await sendEmail(user.email, "⚡ Năng lượng AI đã đầy!", content);
          sentCount++;
        }
      }
    }

    return NextResponse.json({ success: true, emailsSent: sentCount });
  } catch (error: unknown) {
    console.error("Cron Error:", error);
    return NextResponse.json(
      { success: false, error: "Lỗi hệ thống khi chạy cron nhắc nhở" },
      { status: 500 }
    );
  }
}
