import { NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify, errors as joseErrors } from "jose";
import { prisma } from "@/lib/prisma";
import { signAccessToken, signRefreshToken } from "@/lib/jwt";

const GOOGLE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs")
);
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];

interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
}

async function verifyGoogleIdToken(
  idToken: string,
  audience: string
): Promise<VerifiedGoogleProfile> {
  const { payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
    issuer: GOOGLE_ISSUERS,
    audience,
    algorithms: ["RS256"],
  });

  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const email =
    typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const emailVerified = payload.email_verified === true;

  if (!sub || !email || !emailVerified) {
    throw new Error("UNVERIFIED_GOOGLE_CLAIMS");
  }

  const name =
    typeof payload.name === "string" && payload.name.trim()
      ? payload.name.trim()
      : null;
  const picture =
    typeof payload.picture === "string" && payload.picture.trim()
      ? payload.picture.trim()
      : null;

  return { sub, email, name, picture };
}

export async function POST(req: Request) {
  try {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Dữ liệu yêu cầu không hợp lệ.",
          },
        },
        { status: 400 }
      );
    }

    const rawIdToken =
      body && typeof body === "object" && "idToken" in body
        ? (body as { idToken?: unknown }).idToken
        : undefined;
    const idToken = typeof rawIdToken === "string" ? rawIdToken.trim() : "";

    if (!idToken) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "Thiếu idToken xác thực Google!",
          },
        },
        { status: 400 }
      );
    }

    const googleClientId = (
      process.env.AUTH_GOOGLE_ID ||
      process.env.GOOGLE_CLIENT_ID ||
      ""
    ).trim();

    if (!googleClientId) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "SERVER_CONFIG_ERROR",
            message: "Máy chủ chưa cấu hình Google Client ID.",
          },
        },
        { status: 500 }
      );
    }

    let verifiedProfile: VerifiedGoogleProfile;
    try {
      verifiedProfile = await verifyGoogleIdToken(idToken, googleClientId);
    } catch (verifyError: unknown) {
      if (
        verifyError instanceof Error &&
        verifyError.message === "UNVERIFIED_GOOGLE_CLAIMS"
      ) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "UNVERIFIED_GOOGLE_EMAIL",
              message:
                "Tài khoản Google chưa xác minh email hoặc thiếu thông tin định danh.",
            },
          },
          { status: 401 }
        );
      }

      if (verifyError instanceof joseErrors.JOSEError) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "INVALID_GOOGLE_TOKEN",
              message: "Google ID token không hợp lệ hoặc đã hết hạn.",
            },
          },
          { status: 401 }
        );
      }

      throw verifyError;
    }

    const normalizedEmail = verifiedProfile.email;

    let user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (user) {
      if (
        user.role === "BANNED" ||
        user.role === "banned" ||
        user.isActive === false
      ) {
        return NextResponse.json(
          {
            success: false,
            error: {
              code: "USER_BANNED",
              message: "Tài khoản của bạn đã bị khóa bởi quản trị viên!",
            },
          },
          { status: 403 }
        );
      }
    } else {
      // Tạo tài khoản mới cho Google User từ payload đã xác minh
      const safePrefix = normalizedEmail
        .split("@")[0]
        .replace(/[^a-zA-Z0-9]/g, "");
      const bulletproofUsername = `${safePrefix}_${Date.now()}`;

      user = await prisma.user.create({
        data: {
          email: normalizedEmail,
          name: verifiedProfile.name || safePrefix,
          fullName: verifiedProfile.name,
          image: verifiedProfile.picture,
          username: bulletproofUsername,
          emailVerified: new Date(),
          freeCoins: 100,
          aiTokens: 20,
        },
      });
    }

    const payload = {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name || user.fullName,
    };

    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);

    const { password: removedPassword, ...safeUser } = user;
    void removedPassword;

    const socketIo = (
      globalThis as unknown as {
        __socketIo?: {
          to: (room: string) => { emit: (event: string, data: unknown) => void };
        };
      }
    ).__socketIo;
    if (socketIo) {
      socketIo.to(user.id).emit("session_kicked", {
        source: "mobile",
        message:
          "Tài khoản của bạn vừa được đăng nhập trên ứng dụng Mobile. Vui lòng xác nhận để đăng xuất.",
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        user: safeUser,
        accessToken,
        refreshToken,
      },
    });
  } catch (error: unknown) {
    console.error("API /api/v1/auth/google Error:", error);
    return NextResponse.json(
      {
        success: false,
        error: {
          code: "SERVER_ERROR",
          message: "Lỗi máy chủ khi xác thực Google.",
        },
      },
      { status: 500 }
    );
  }
}
