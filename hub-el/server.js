import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectDir = fs.realpathSync.native(__dirname);

// Chuẩn hóa cwd về đường dẫn thực (khớp chữ hoa/thường ổ đĩa trên Windows) trước khi nạp env và khởi tạo Turbopack
if (process.cwd() !== projectDir) {
  process.chdir(projectDir);
}

dotenv.config({ path: path.join(projectDir, ".env") });
dotenv.config({ path: path.join(projectDir, ".env.local") });

import { createServer } from "http";
import crypto from "crypto";
import net from "net";
import tls from "tls";
import next from "next";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { getToken } from "next-auth/jwt";
import { PrismaClient } from "@prisma/client";
import { createPronunciadaSidecarManager } from "./scripts/pronunciada-sidecar/sidecar-manager.mjs";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOSTNAME || (dev ? "localhost" : "0.0.0.0");
const port = parseInt(process.env.PORT || "3000", 10);

function normalizeOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    return new URL(rawUrl.trim()).origin;
  } catch {
    return null;
  }
}

function buildAllowedCorsOrigins() {
  const allowed = new Set();
  const explicitCors = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((item) => normalizeOrigin(item))
    .filter(Boolean);

  for (const origin of explicitCors) {
    allowed.add(origin);
  }

  const appUrls = [
    process.env.APP_URL,
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.AUTH_URL,
    process.env.NEXTAUTH_URL,
  ]
    .map((item) => normalizeOrigin(item))
    .filter(Boolean);

  for (const origin of appUrls) {
    const isLocalOrigin =
      origin.includes("://localhost") || origin.includes("://127.0.0.1");
    if (dev || !isLocalOrigin) {
      allowed.add(origin);
    }
  }

  if (dev && explicitCors.length === 0) {
    allowed.add(`http://localhost:${port}`);
    allowed.add(`http://127.0.0.1:${port}`);
    allowed.add("http://localhost:3000");
    allowed.add("http://127.0.0.1:3000");
  }

  return allowed;
}

const allowedCorsOrigins = buildAllowedCorsOrigins();
if (!dev && allowedCorsOrigins.size === 0) {
  console.warn(
    "⚠️ [Socket.IO CORS] Không có origin hợp lệ nào trong CORS_ORIGINS / APP_URL / AUTH_URL; mọi browser cross-origin sẽ bị từ chối."
  );
}
const DEV_FALLBACK_SECRET = "hub-el-secret-key-mobile-jwt-2026";
const getJwtSecret = () => {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (secret && secret.trim().length > 0) {
    return secret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET or NEXTAUTH_SECRET is required in production");
  }
  return DEV_FALLBACK_SECRET;
};

// Fail-fast at startup in production when secret is missing
getJwtSecret();

const prisma = new PrismaClient();

async function verifyActiveSocketUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, role: true },
  });
  if (!user) {
    return { ok: false, code: "UNAUTHORIZED", message: "Tài khoản không tồn tại hoặc phiên đã hết hạn" };
  }
  const isBanned = typeof user.role === "string" && user.role.trim().toLowerCase() === "banned";
  if (user.isActive !== true || isBanned) {
    return { ok: false, code: "USER_BANNED", message: "Tài khoản của bạn đã bị khóa hoặc vô hiệu hóa" };
  }
  return { ok: true };
}

function buildSocketRedisKey(...segments) {
  const prefix = (process.env.REDIS_KEY_PREFIX || "hubel").trim() || "hubel";
  const rawEnv = (process.env.NODE_ENV || "development").toLowerCase();
  const envSeg = rawEnv === "production" ? "prod" : rawEnv === "test" ? "test" : "dev";
  return [prefix, envSeg, ...segments].join(":");
}

async function socketRedisGet(key) {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const redisUrl = process.env.REDIS_URL?.trim();
  const timeoutMs = Number(process.env.REDIS_TIMEOUT_MS || "2500") || 2500;

  if (redisUrl) {
    const parsed = new URL(redisUrl);
    const isTls = parsed.protocol === "rediss:";
    const host = parsed.hostname || "127.0.0.1";
    const port = parseInt(parsed.port || "6379", 10);
    const username = decodeURIComponent(parsed.username || "");
    const password = decodeURIComponent(parsed.password || "");
    const dbPath = parsed.pathname.replace(/^\//, "").trim();

    const encodeCmd = (args) => {
      const chunks = [`*${args.length}\r\n`];
      for (const arg of args) {
        const str = String(arg);
        chunks.push(`$${Buffer.byteLength(str, "utf8")}\r\n${str}\r\n`);
      }
      return chunks.join("");
    };

    const runCmd = (sock, args) =>
      new Promise((resolve, reject) => {
        let buf = Buffer.alloc(0);
        const cleanup = () => {
          sock.removeListener("data", onData);
          sock.removeListener("error", onErr);
          clearTimeout(timer);
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error("REDIS_TIMEOUT"));
        }, timeoutMs);
        const onErr = (err) => {
          cleanup();
          reject(err);
        };
        const onData = (chunk) => {
          buf = Buffer.concat([buf, chunk]);
          const str = buf.toString("utf8");
          if (str.startsWith("+") && str.includes("\r\n")) {
            cleanup();
            return resolve(str.slice(1, str.indexOf("\r\n")));
          }
          if (str.startsWith("-") && str.includes("\r\n")) {
            cleanup();
            return reject(new Error(str.slice(1, str.indexOf("\r\n"))));
          }
          if (str.startsWith("$-1\r\n")) {
            cleanup();
            return resolve(null);
          }
          if (str.startsWith("$") && str.includes("\r\n")) {
            const firstNl = str.indexOf("\r\n");
            const len = parseInt(str.slice(1, firstNl), 10);
            const payloadBuf = buf.subarray(firstNl + 2);
            if (payloadBuf.length >= len + 2) {
              cleanup();
              return resolve(payloadBuf.subarray(0, len).toString("utf8"));
            }
          }
        };
        sock.on("data", onData);
        sock.once("error", onErr);
        sock.write(encodeCmd(args));
      });

    const sock = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("REDIS_CONNECT_TIMEOUT")), timeoutMs);
      const onConnect = () => {
        clearTimeout(timer);
        resolve(s);
      };
      const s = isTls
        ? tls.connect({ host, port, servername: host }, onConnect)
        : net.connect({ host, port }, onConnect);
      s.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    try {
      if (password) {
        await runCmd(sock, username ? ["AUTH", username, password] : ["AUTH", password]);
      }
      if (dbPath && /^\d+$/.test(dbPath) && dbPath !== "0") {
        await runCmd(sock, ["SELECT", dbPath]);
      }
      return await runCmd(sock, ["GET", key]);
    } finally {
      sock.destroy();
    }
  }

  if (upstashUrl && upstashToken) {
    const res = await fetch(upstashUrl.replace(/\/+$/, ""), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${upstashToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["GET", key]),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`UPSTASH_HTTP_${res.status}`);
    const data = await res.json();
    return data?.result ?? null;
  }

  throw new Error("REDIS_UNCONFIGURED");
}

async function checkSocketJwtRevocation(token, decoded) {
  try {
    const tokenKey =
      typeof decoded?.jti === "string" && decoded.jti.trim()
        ? buildSocketRedisKey("revoked", "jti", decoded.jti.trim())
        : token
        ? buildSocketRedisKey(
            "revoked",
            "tok",
            crypto.createHash("sha256").update(token).digest("hex")
          )
        : null;
    const userKey = buildSocketRedisKey("revoked", "user", String(decoded.id).trim());

    const [tokenVal, userRevokedAtRaw] = await Promise.all([
      tokenKey ? socketRedisGet(tokenKey) : Promise.resolve(null),
      socketRedisGet(userKey),
    ]);

    if (tokenVal !== null) {
      return { ok: false, code: "TOKEN_REVOKED", message: "Phiên đăng nhập đã bị thu hồi" };
    }
    if (userRevokedAtRaw !== null) {
      const revokedAtMs = Number(userRevokedAtRaw);
      const tokenIatMs = typeof decoded?.iat === "number" ? decoded.iat * 1000 : 0;
      if (Number.isFinite(revokedAtMs) && tokenIatMs <= revokedAtMs) {
        return { ok: false, code: "SESSION_REVOKED", message: "Phiên đăng nhập đã bị thu hồi sau thay đổi bảo mật" };
      }
    }
    return { ok: true };
  } catch {
    if (
      process.env.NODE_ENV !== "production" &&
      process.env.ALLOW_INSECURE_LOCAL_NO_REDIS === "true"
    ) {
      return { ok: true };
    }
    return {
      ok: false,
      code: "AUTH_SERVICE_UNAVAILABLE",
      message: "Dịch vụ xác thực phân tán tạm thời không khả dụng",
    };
  }
}

// Khởi tạo Sidecar Manager & Next.js App
const pronunciadaSidecar = createPronunciadaSidecarManager({ projectDir, dev });
const app = next({ dev, hostname, port, dir: projectDir });
const handler = app.getRequestHandler();

async function bootstrap() {
  try {
    await pronunciadaSidecar.start();
  } catch (err) {
    console.error(
      `[Pronunciada] Startup failed: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  await app.prepare();
  // Tạo HTTP Server bọc Next.js (tăng maxHeaderSize tránh lỗi HTTP 431 khi cookie session chứa dữ liệu lớn)
  const httpServer = createServer({ maxHeaderSize: 131072 }, handler);

  // Khởi tạo Socket.io dùng chung cổng với Next.js
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        // Native Mobile clients (Flutter socket_io_client) không gửi header Origin
        if (!origin) {
          return callback(null, true);
        }
        if (allowedCorsOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new Error("CORS_ORIGIN_NOT_ALLOWED"), false);
      },
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  // Gán vào global để các services có thể tương tác khi cần (e.g. kick room member)
  global.__socketIo = io;

  // Socket Middleware: Xác thực bắt buộc qua JWT hoặc NextAuth Session Cookie
  io.use(async (socket, nextMiddleware) => {
    try {
      const secret = getJwtSecret();

      // 1. Kiểm tra Bearer Token trong handshake (Dành cho Flutter Mobile & API Clients)
      const rawToken =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization;

      if (rawToken) {
        const token = rawToken.startsWith("Bearer ")
          ? rawToken.substring(7).trim()
          : rawToken.trim();

        try {
          const decoded = jwt.verify(token, secret);
          if (
            decoded &&
            typeof decoded === "object" &&
            decoded.type === "access" &&
            typeof decoded.id === "string" &&
            decoded.id.trim().length > 0
          ) {
            const revocationCheck = await checkSocketJwtRevocation(token, decoded);
            if (!revocationCheck.ok) {
              return nextMiddleware(new Error(`${revocationCheck.code}: ${revocationCheck.message}`));
            }
            const activeCheck = await verifyActiveSocketUser(decoded.id);
            if (!activeCheck.ok) {
              return nextMiddleware(new Error(`${activeCheck.code}: ${activeCheck.message}`));
            }
            socket.authenticatedUserId = decoded.id;
            socket.userPayload = decoded;
            return nextMiddleware();
          } else {
            return nextMiddleware(new Error("INVALID_TOKEN: Token không hợp lệ hoặc sai loại token"));
          }
        } catch (jwtErr) {
          if (jwtErr.name === "TokenExpiredError") {
            return nextMiddleware(new Error("TOKEN_EXPIRED: Phiên đăng nhập đã hết hạn"));
          }
          return nextMiddleware(new Error("INVALID_TOKEN: Chữ ký token không hợp lệ"));
        }
      }

      // 2. Kiểm tra NextAuth Session Cookie (Dành cho Web Client trên cùng origin)
      if (socket.handshake.headers?.cookie) {
        try {
          const sessionToken = await getToken({
            req: { headers: socket.handshake.headers },
            secret: secret,
          });

          if (sessionToken && sessionToken.id) {
            const activeCheck = await verifyActiveSocketUser(sessionToken.id);
            if (!activeCheck.ok) {
              return nextMiddleware(new Error(`${activeCheck.code}: ${activeCheck.message}`));
            }
            socket.authenticatedUserId = sessionToken.id;
            socket.userPayload = sessionToken;
            return nextMiddleware();
          }
        } catch (cookieErr) {
          // Cookie verification failed
        }
      }

      // 3. Không có JWT và không có session cookie hợp lệ -> Từ chối kết nối
      return nextMiddleware(new Error("UNAUTHORIZED: Yêu cầu xác thực tài khoản"));
    } catch (err) {
      return nextMiddleware(new Error("AUTHENTICATION_ERROR: " + err.message));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.authenticatedUserId;
    if (!userId) {
      socket.disconnect(true);
      return;
    }

    console.log(`🟢 [Socket.IO] Kết nối thành công: ${socket.id} (User: ${userId})`);

    // Tự động gia nhập phòng cá nhân của chính user đã xác thực
    socket.join(userId);

    // Lưu các phòng đang gõ phím để dọn dẹp khi disconnect hoặc leave_room
    const activeTypingRooms = new Set();

    // 1. Gia nhập phòng (Personal Room hoặc Group Room)
    socket.on("join_room", async (roomName) => {
      if (!roomName) return;

      if (roomName.startsWith("group_")) {
        const groupId = parseInt(roomName.replace("group_", ""));
        if (isNaN(groupId)) {
          socket.emit("error", { code: "INVALID_GROUP", message: "ID nhóm không hợp lệ" });
          return;
        }

        try {
          const member = await prisma.groupMember.findUnique({
            where: { groupId_userId: { groupId, userId } },
          });

          if (!member) {
            console.warn(`🚫 [BẢO MẬT] User ${userId} KHÔNG phải thành viên nhóm ${groupId}. Từ chối join room!`);
            socket.emit("error", { code: "FORBIDDEN", message: "Bạn không phải thành viên của nhóm này" });
            return;
          }

          socket.join(roomName);
          console.log(`👥 [Socket.IO] User ${userId} đã tham gia nhóm: ${roomName}`);
        } catch (err) {
          console.error("Lỗi xác minh thành viên nhóm:", err);
        }
      } else {
        // Phòng cá nhân: Nghiêm cấm gia nhập phòng của người dùng khác
        if (roomName !== userId) {
          console.warn(`🚫 [BẢO MẬT] User ${userId} cố tình join phòng của ${roomName}. Bị từ chối!`);
          socket.emit("error", { code: "FORBIDDEN", message: "Bạn không thể tham gia phòng của người khác" });
          return;
        }
        socket.join(roomName);
      }
    });

    // 2. Rời phòng
    socket.on("leave_room", (roomName) => {
      if (roomName) {
        if (activeTypingRooms.has(roomName)) {
          activeTypingRooms.delete(roomName);
          socket.to(roomName).emit("user_stop_typing", {
            receiverId: roomName,
            senderId: userId,
          });
        }
        socket.leave(roomName);
        console.log(`🚪 [Socket.IO] User ${userId} đã rời phòng: ${roomName}`);
      }
    });

    // 3. Gửi tin nhắn và chuyển tiếp an toàn
    socket.on("send_message", async (data) => {
      if (!data || !data.receiverId) return;

      const receiverId = data.receiverId;

      try {
        if (receiverId.startsWith("group_")) {
          const groupId = parseInt(receiverId.replace("group_", ""));
          if (isNaN(groupId)) return;

          const member = await prisma.groupMember.findUnique({
            where: { groupId_userId: { groupId, userId } },
          });

          if (!member) {
            console.warn(`🚫 [BẢO MẬT] User ${userId} cố gửi tin nhắn vào nhóm ${groupId} khi không phải thành viên!`);
            socket.emit("error", { code: "FORBIDDEN", message: "Bạn không có quyền gửi tin nhắn vào nhóm này" });
            return;
          }
        } else {
          // Chat 1-1: Kiểm tra xem có bị chặn không
          const blocked = await prisma.friendship.findFirst({
            where: {
              status: "BLOCKED",
              OR: [
                { userId1: userId, userId2: receiverId },
                { userId1: receiverId, userId2: userId },
              ],
            },
          });

          if (blocked) {
            console.warn(`🚫 [BẢO MẬT] User ${userId} bị chặn chat với ${receiverId}`);
            socket.emit("error", { code: "FORBIDDEN", message: "Không thể gửi tin nhắn do quan hệ bị chặn" });
            return;
          }
        }

        // Bắt buộc senderId là userId đã xác thực từ JWT/Session (chống giả mạo người gửi)
        const sanitizedMessage = {
          ...(data.message || {}),
          senderId: userId,
        };

        io.to(receiverId).emit("receive_message", sanitizedMessage);
      } catch (err) {
        console.error("Lỗi khi xử lý send_message:", err);
      }
    });

    // 4. Typing indicator: Bắt đầu soạn tin
    socket.on("typing_start", async (data) => {
      if (!data || !data.receiverId) return;
      const receiverId = data.receiverId;

      try {
        if (receiverId.startsWith("group_")) {
          const groupId = parseInt(receiverId.replace("group_", ""));
          if (isNaN(groupId)) return;
          const member = await prisma.groupMember.findUnique({
            where: { groupId_userId: { groupId, userId } },
          });
          if (!member) return;
        }

        activeTypingRooms.add(receiverId);

        // Buộc senderId lấy từ danh tính xác thực
        socket.to(receiverId).emit("user_typing", {
          receiverId,
          senderId: userId,
          senderName: socket.userPayload?.name || undefined,
        });
      } catch (err) {
        console.error("Lỗi khi xử lý typing_start:", err);
      }
    });

    // 5. Typing indicator: Dừng soạn tin
    socket.on("typing_stop", (data) => {
      if (!data || !data.receiverId) return;
      const receiverId = data.receiverId;
      activeTypingRooms.delete(receiverId);

      socket.to(receiverId).emit("user_stop_typing", {
        receiverId,
        senderId: userId,
      });
    });

    // 6. Lời mời kết bạn (gán danh tính xác thực)
    socket.on("send_friend_request", (data) => {
      if (data && data.receiverId) {
        io.to(data.receiverId).emit("receive_friend_request", {
          ...data,
          senderId: userId,
        });
      }
    });

    socket.on("accept_friend_request", (data) => {
      if (data && data.receiverId) {
        io.to(data.receiverId).emit("friend_request_accepted", {
          ...data,
          senderId: userId,
        });
      }
    });

    // 7. Disconnect: Tự động dọn dẹp typing indicator trong tất cả các phòng
    socket.on("disconnect", () => {
      for (const room of activeTypingRooms) {
        socket.to(room).emit("user_stop_typing", {
          receiverId: room,
          senderId: userId,
        });
      }
      activeTypingRooms.clear();
      console.log(`🔴 [Socket.IO] Ngắt kết nối: ${socket.id} (User: ${userId})`);
    });
  });

  // Bắt đầu lắng nghe trên cổng 3000
  httpServer
    .once("error", async (err) => {
      console.error(err);
      await pronunciadaSidecar.stop();
      process.exit(1);
    })
    .listen(port, "0.0.0.0", () => {
      console.log(`> Sẵn sàng! Hub-EL đang chạy trên http://${hostname}:${port} (0.0.0.0:${port})`);
    });

  let isShuttingDown = false;
  const handleShutdown = async () => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    try {
      await pronunciadaSidecar.stop();
    } catch {
      // Ignore sidecar stop failure during shutdown
    }
    try {
      await new Promise((resolve) => io.close(() => resolve()));
    } catch {
      // Ignore Socket.IO close errors
    }
    try {
      await new Promise((resolve) => httpServer.close(() => resolve()));
    } catch {
      // Ignore HTTP server close errors
    }
    try {
      await prisma.$disconnect();
    } catch {
      // Ignore Prisma disconnect errors
    }
    process.exit(0);
  };

  process.once("SIGINT", () => {
    void handleShutdown();
  });
  process.once("SIGTERM", () => {
    void handleShutdown();
  });
}

bootstrap().catch(async (err) => {
  console.error("Server bootstrap failed:", err);
  await pronunciadaSidecar.stop();
  process.exit(1);
});
