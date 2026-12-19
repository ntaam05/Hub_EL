import NextAuth, { CredentialsSignin, type Session, type User } from "next-auth";
import type { JWT } from "next-auth/jwt";
import Google from "next-auth/providers/google";
import GitHub from "next-auth/providers/github";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";

// 🚨 BƯỚC QUAN TRỌNG: Tạo class Lỗi tùy chỉnh qua mặt NextAuth v5
class CustomAuthError extends CredentialsSignin {
  constructor(msg: string) {
    super();
    this.code = msg; // Thuộc tính code này sẽ được NextAuth truyền thẳng ra Frontend
  }
}

const TOKEN_DB_USER_SELECT = {
  id: true,
  name: true,
  image: true,
  role: true,
  isActive: true,
  isPro: true,
  premiumExpiresAt: true,
  freeCoins: true,
  aiTokens: true,
  currentStreak: true,
  lastStudyDate: true,
  lastDailyCoinGrant: true,
  level: true,
  xp: true,
  streakFreezes: true,
} as const;

interface DbTokenUser {
  id: string;
  name?: string | null;
  image?: string | null;
  role?: string | null;
  isActive?: boolean | null;
  isPro?: boolean | null;
  premiumExpiresAt?: Date | string | null;
  freeCoins?: number | null;
  aiTokens?: number | null;
  currentStreak?: number | null;
  lastStudyDate?: Date | string | null;
  lastDailyCoinGrant?: Date | string | null;
  level?: number | null;
  xp?: number | null;
  streakFreezes?: number | null;
}

export function isUserBlockedOrInactive(user: {
  isActive?: boolean | null;
  role?: string | null;
}): boolean {
  return (
    user.isActive === false ||
    (typeof user.role === "string" && user.role.trim().toLowerCase() === "banned")
  );
}

function applyDbUserToToken(token: JWT, dbUser: DbTokenUser): JWT {
  const isBannedOrInactive = isUserBlockedOrInactive(dbUser);
  const hasExpiredPro =
    dbUser.premiumExpiresAt !== null &&
    dbUser.premiumExpiresAt !== undefined &&
    new Date(dbUser.premiumExpiresAt).getTime() <= Date.now();
  const effectiveIsPro = !isBannedOrInactive && Boolean(dbUser.isPro) && !hasExpiredPro;

  token.id = dbUser.id;
  token.name = dbUser.name ?? null;
  // Không lưu base64 data URI vào JWT cookie để tránh lỗi HTTP 431 (Request Header Fields Too Large)
  token.image =
    dbUser.image && typeof dbUser.image === "string" && !dbUser.image.startsWith("data:")
      ? dbUser.image
      : null;
  token.freeCoins = dbUser.freeCoins ?? 0;
  token.aiTokens = dbUser.aiTokens ?? 0;
  token.currentStreak = dbUser.currentStreak ?? 0;
  token.lastStudyDate = dbUser.lastStudyDate
    ? new Date(dbUser.lastStudyDate).toISOString()
    : null;
  token.lastDailyCoinGrant = dbUser.lastDailyCoinGrant
    ? new Date(dbUser.lastDailyCoinGrant).toISOString()
    : null;
  token.level = dbUser.level ?? 1;
  token.xp = dbUser.xp ?? 0;
  token.streakFreezes = dbUser.streakFreezes ?? 0;
  token.isPro = effectiveIsPro;
  token.role = isBannedOrInactive ? "BANNED" : (dbUser.role ?? "student");
  token.isActive = !isBannedOrInactive;
  token.status = isBannedOrInactive ? "BANNED" : "ACTIVE";
  return token;
}

export async function authorizeCredentials(
  credentials: Partial<Record<"email" | "password", unknown>> | undefined
) {
  const rawEmail = typeof credentials?.email === "string" ? credentials.email.trim() : "";
  const rawPassword = typeof credentials?.password === "string" ? credentials.password : "";

  if (!rawEmail || !rawPassword) {
    throw new CustomAuthError("Vui lòng nhập đầy đủ thông tin!");
  }

  const user = await prisma.user.findUnique({
    where: { email: rawEmail.toLowerCase() },
  });

  if (!user || !user.password) {
    throw new CustomAuthError("Sai tài khoản hoặc mật khẩu!");
  }

  const isPasswordValid = await bcrypt.compare(rawPassword, user.password);
  if (!isPasswordValid) {
    throw new CustomAuthError("Sai tài khoản hoặc mật khẩu!");
  }

  if (isUserBlockedOrInactive(user)) {
    throw new CustomAuthError("Tài khoản của bạn đã bị khóa!");
  }

  return user;
}

export async function handleSignIn({ user }: { user: User }): Promise<boolean | string> {
  try {
    if (!user?.email) return false;

    const dbUser = await prisma.user.findUnique({
      where: { email: user.email },
      select: { id: true, role: true, isActive: true },
    });

    if (dbUser && isUserBlockedOrInactive(dbUser)) {
      console.log(`⛔ CHẶN ĐĂNG NHẬP: Tài khoản ${user.email} đã bị khóa!`);
      return "/?error=banned";
    }

    const globalSocket = (
      globalThis as {
        __socketIo?: {
          to: (room: string) => { emit: (event: string, payload: unknown) => void };
        };
      }
    ).__socketIo;

    if (dbUser?.id && globalSocket) {
      globalSocket.to(dbUser.id).emit("session_kicked", {
        source: "web",
        message: "Tài khoản của bạn vừa được đăng nhập trên Web. Vui lòng xác nhận để đăng xuất.",
      });
    }

    return true;
  } catch (error) {
    console.error("Lỗi khi check ban user:", error);
    return false;
  }
}

export async function handleJwt({
  token,
  user,
  trigger,
  session,
}: {
  token: JWT;
  user?: User;
  trigger?: "signIn" | "signUp" | "update";
  session?: unknown;
}): Promise<JWT | null> {
  // Tuyệt đối không spread claims từ client session payload (chống mass-assignment qua session.update())
  void session;

  if (user) {
    const initialUserId = typeof user.id === "string" ? user.id.trim() : "";
    let dbUser: DbTokenUser | null = null;
    if (initialUserId) {
      try {
        dbUser = await prisma.user.findUnique({
          where: { id: initialUserId },
          select: TOKEN_DB_USER_SELECT,
        });
      } catch {
        dbUser = null;
      }
    }

    const sourceUser = dbUser ?? (user as unknown as DbTokenUser);
    if (!sourceUser?.id || isUserBlockedOrInactive(sourceUser)) {
      return null;
    }

    return applyDbUserToToken(token, sourceUser);
  }

  const userId = typeof token?.id === "string" ? token.id.trim() : "";
  if (!userId) {
    return null;
  }

  if (token.status === "BANNED" || token.isActive === false) {
    return null;
  }

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: userId },
      select: TOKEN_DB_USER_SELECT,
    });

    if (!dbUser || isUserBlockedOrInactive(dbUser)) {
      return null;
    }

    return applyDbUserToToken(token, dbUser);
  } catch {
    // Nếu DB tạm lỗi khi refresh/update, giữ nguyên token đã ký trước đó; tuyệt đối không nhận claims từ client
    void trigger;
    return token;
  }
}

export async function handleSession({
  session,
  token,
}: {
  session: Session;
  token: JWT | null;
}): Promise<Session> {
  if (!token || token.status === "BANNED" || token.isActive === false || !token.id) {
    return { ...session, user: undefined } as unknown as Session;
  }

  if (session.user) {
    session.user.id = token.id as string;
    if (token.name) session.user.name = token.name as string;
    if (token.image) session.user.image = token.image as string;

    const u = session.user as unknown as Record<string, unknown>;
    u.freeCoins = token.freeCoins;
    u.aiTokens = token.aiTokens;
    u.currentStreak = token.currentStreak;
    u.lastStudyDate = token.lastStudyDate ?? null;
    u.lastDailyCoinGrant = token.lastDailyCoinGrant ?? null;
    u.level = token.level;
    u.xp = token.xp;
    u.streakFreezes = token.streakFreezes;
    u.isPro = token.isPro;
    u.role = token.role;
    u.isActive = token.isActive;
    u.status = token.status;
  }

  return session;
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  trustHost: true,
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      authorization: {
        params: {
          prompt: "consent",
          access_type: "offline",
          response_type: "code",
        },
      },
    }),
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
      issuer: "https://github.com/login/oauth",
    }),
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        password: { label: "Password", type: "password" },
      },
      authorize: authorizeCredentials,
    }),
  ],
  callbacks: {
    signIn: ({ user }) => handleSignIn({ user }),
    jwt: (params) => handleJwt(params),
    session: ({ session, token }) => handleSession({ session, token }),
  },
});
