import net from "net";
import tls from "tls";

export class RedisUnavailableError extends Error {
  readonly code = "REDIS_UNAVAILABLE";

  constructor(message = "Redis service is unavailable") {
    super(message);
    this.name = "RedisUnavailableError";
  }
}

export interface RedisWindowResult {
  count: number;
  ttlMs: number;
}

export interface IRedisClient {
  readonly isConfigured: boolean;
  readonly mode: "tcp" | "upstash-rest" | "memory-test" | "unconfigured";
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(key: string): Promise<number>;
  incrWithWindow(key: string, windowMs: number): Promise<RedisWindowResult>;
  ping(): Promise<boolean>;
}

const INCR_WINDOW_LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local t = redis.call('PTTL', KEYS[1])
if t < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  t = tonumber(ARGV[1])
end
return {c, t}
`.trim();

function normalizeEnvSegment(env: string | undefined): string {
  switch ((env || "development").toLowerCase()) {
    case "production":
      return "prod";
    case "test":
      return "test";
    default:
      return "dev";
  }
}

export function buildRedisKey(namespace: string, ...parts: string[]): string {
  const prefix = (process.env.REDIS_KEY_PREFIX || "hubel").trim() || "hubel";
  const envSegment = normalizeEnvSegment(process.env.NODE_ENV);
  const cleanNamespace = namespace.replace(/[^a-zA-Z0-9:_-]/g, "_");
  const cleanParts = parts.map((p) => p.replace(/\s+/g, "_"));
  return [prefix, envSegment, cleanNamespace, ...cleanParts].join(":");
}

export function isInsecureLocalNoRedisBypassEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.ALLOW_INSECURE_LOCAL_NO_REDIS === "true"
  );
}

// ==========================================
// RESP2 Parser & Encoder for TCP/TLS Redis
// ==========================================

type RespValue = string | number | null | RespValue[];

function encodeRespCommand(args: Array<string | number>): Buffer {
  const chunks: Buffer[] = [Buffer.from(`*${args.length}\r\n`, "utf8")];
  for (const arg of args) {
    const buf = Buffer.from(String(arg), "utf8");
    chunks.push(Buffer.from(`$${buf.length}\r\n`, "utf8"), buf, Buffer.from("\r\n", "utf8"));
  }
  return Buffer.concat(chunks);
}

interface ParseResult {
  value: RespValue;
  bytesRead: number;
}

function findCrlf(buf: Buffer, offset: number): number {
  for (let i = offset; i < buf.length - 1; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10) {
      return i;
    }
  }
  return -1;
}

function parseRespValue(buf: Buffer, offset = 0): ParseResult | null {
  if (offset >= buf.length) return null;

  const prefix = String.fromCharCode(buf[offset]);
  const lineEnd = findCrlf(buf, offset + 1);
  if (lineEnd === -1) return null;

  const headerLine = buf.subarray(offset + 1, lineEnd).toString("utf8");

  if (prefix === "+" || prefix === ":") {
    return {
      value: prefix === ":" ? parseInt(headerLine, 10) : headerLine,
      bytesRead: lineEnd + 2 - offset,
    };
  }

  if (prefix === "-") {
    throw new Error(`REDIS_PROTOCOL_ERROR: ${headerLine}`);
  }

  if (prefix === "$") {
    const length = parseInt(headerLine, 10);
    if (Number.isNaN(length)) {
      throw new Error(`REDIS_INVALID_BULK_LENGTH: ${headerLine}`);
    }
    if (length === -1) {
      return { value: null, bytesRead: lineEnd + 2 - offset };
    }
    const payloadStart = lineEnd + 2;
    const payloadEnd = payloadStart + length;
    if (buf.length < payloadEnd + 2) {
      return null; // Wait for more bytes
    }
    return {
      value: buf.subarray(payloadStart, payloadEnd).toString("utf8"),
      bytesRead: payloadEnd + 2 - offset,
    };
  }

  if (prefix === "*") {
    const count = parseInt(headerLine, 10);
    if (Number.isNaN(count)) {
      throw new Error(`REDIS_INVALID_ARRAY_LENGTH: ${headerLine}`);
    }
    if (count === -1) {
      return { value: null, bytesRead: lineEnd + 2 - offset };
    }
    const items: RespValue[] = [];
    let cursor = lineEnd + 2;
    for (let i = 0; i < count; i++) {
      const parsedItem = parseRespValue(buf, cursor);
      if (!parsedItem) return null;
      items.push(parsedItem.value);
      cursor += parsedItem.bytesRead;
    }
    return {
      value: items,
      bytesRead: cursor - offset,
    };
  }

  throw new Error(`REDIS_UNEXPECTED_PREFIX: ${prefix}`);
}

interface PendingCommand {
  resolve: (value: RespValue) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class TcpRedisClient implements IRedisClient {
  readonly isConfigured = true;
  readonly mode = "tcp" as const;

  private readonly parsedUrl: URL;
  private readonly timeoutMs: number;
  private socket: net.Socket | tls.TLSSocket | null = null;
  private connectPromise: Promise<net.Socket | tls.TLSSocket> | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private readonly queue: PendingCommand[] = [];

  constructor(redisUrl: string, timeoutMs = 2500) {
    this.parsedUrl = new URL(redisUrl);
    this.timeoutMs = timeoutMs;
  }

  private cleanupSocket(err?: Error): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.destroy();
      this.socket = null;
    }
    this.connectPromise = null;
    this.buffer = Buffer.alloc(0);
    const reason = err || new RedisUnavailableError("Redis connection closed");
    while (this.queue.length > 0) {
      const item = this.queue.shift()!;
      clearTimeout(item.timer);
      item.reject(reason);
    }
  }

  private async ensureConnected(): Promise<net.Socket | tls.TLSSocket> {
    if (this.socket && !this.socket.destroyed && this.socket.writable) {
      return this.socket;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.connectPromise = (async () => {
      const isTls = this.parsedUrl.protocol === "rediss:";
      const host = this.parsedUrl.hostname || "127.0.0.1";
      const port = parseInt(this.parsedUrl.port || "6379", 10);

      const sock = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
        const onConnect = () => {
          clearTimeout(timer);
          sock.removeListener("error", onError);
          resolve(sock);
        };
        const onError = (err: Error) => {
          clearTimeout(timer);
          sock.destroy();
          reject(new RedisUnavailableError(`Redis connect failed: ${err.message}`));
        };
        const timer = setTimeout(() => {
          sock.destroy();
          reject(new RedisUnavailableError("Redis connection timeout"));
        }, this.timeoutMs);

        const sock = isTls
          ? tls.connect({ host, port, servername: host }, onConnect)
          : net.connect({ host, port }, onConnect);
        sock.once("error", onError);
      });

      this.socket = sock;
      this.buffer = Buffer.alloc(0);

      sock.on("data", (chunk: Buffer) => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        try {
          while (this.queue.length > 0) {
            const parsed = parseRespValue(this.buffer, 0);
            if (!parsed) break;
            this.buffer = this.buffer.subarray(parsed.bytesRead);
            const pending = this.queue.shift()!;
            clearTimeout(pending.timer);
            pending.resolve(parsed.value);
          }
        } catch (parseErr: unknown) {
          const pending = this.queue.shift();
          if (pending) {
            clearTimeout(pending.timer);
            pending.reject(
              parseErr instanceof Error ? parseErr : new Error(String(parseErr))
            );
          } else {
            this.cleanupSocket(
              parseErr instanceof Error
                ? new RedisUnavailableError(parseErr.message)
                : new RedisUnavailableError("Redis RESP parse error")
            );
          }
        }
      });

      sock.on("error", (err) => {
        this.cleanupSocket(new RedisUnavailableError(`Redis socket error: ${err.message}`));
      });

      sock.on("close", () => {
        this.cleanupSocket(new RedisUnavailableError("Redis socket closed"));
      });

      const username = decodeURIComponent(this.parsedUrl.username || "");
      const password = decodeURIComponent(this.parsedUrl.password || "");
      if (password) {
        if (username) {
          await this.sendRaw(sock, ["AUTH", username, password]);
        } else {
          await this.sendRaw(sock, ["AUTH", password]);
        }
      }

      const dbPath = this.parsedUrl.pathname.replace(/^\//, "").trim();
      if (dbPath && /^\d+$/.test(dbPath) && dbPath !== "0") {
        await this.sendRaw(sock, ["SELECT", dbPath]);
      }

      return sock;
    })().catch((err) => {
      this.connectPromise = null;
      throw err instanceof RedisUnavailableError
        ? err
        : new RedisUnavailableError(err instanceof Error ? err.message : String(err));
    });

    return this.connectPromise;
  }

  private sendRaw(
    sock: net.Socket | tls.TLSSocket,
    args: Array<string | number>
  ): Promise<RespValue> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.queue.findIndex((q) => q.timer === timer);
        if (idx !== -1) this.queue.splice(idx, 1);
        this.cleanupSocket(new RedisUnavailableError("Redis command timeout"));
        reject(new RedisUnavailableError("Redis command timeout"));
      }, this.timeoutMs);

      this.queue.push({ resolve, reject, timer });
      try {
        sock.write(encodeRespCommand(args));
      } catch (writeErr: unknown) {
        clearTimeout(timer);
        const idx = this.queue.findIndex((q) => q.timer === timer);
        if (idx !== -1) this.queue.splice(idx, 1);
        reject(
          new RedisUnavailableError(
            writeErr instanceof Error ? writeErr.message : "Redis write failed"
          )
        );
      }
    });
  }

  private async exec(args: Array<string | number>): Promise<RespValue> {
    const sock = await this.ensureConnected();
    return this.sendRaw(sock, args);
  }

  async get(key: string): Promise<string | null> {
    const res = await this.exec(["GET", key]);
    return res === null ? null : String(res);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (typeof ttlSeconds === "number" && ttlSeconds > 0) {
      await this.exec(["SET", key, value, "EX", Math.ceil(ttlSeconds)]);
    } else {
      await this.exec(["SET", key, value]);
    }
  }

  async del(key: string): Promise<number> {
    const res = await this.exec(["DEL", key]);
    return typeof res === "number" ? res : Number(res ?? 0);
  }

  async incrWithWindow(key: string, windowMs: number): Promise<RedisWindowResult> {
    const ttlArg = Math.max(1000, Math.ceil(windowMs));
    const res = await this.exec(["EVAL", INCR_WINDOW_LUA, 1, key, ttlArg]);
    if (Array.isArray(res) && res.length >= 2) {
      return {
        count: Number(res[0] ?? 1),
        ttlMs: Math.max(0, Number(res[1] ?? ttlArg)),
      };
    }
    throw new RedisUnavailableError("Unexpected EVAL response from Redis");
  }

  async ping(): Promise<boolean> {
    const res = await this.exec(["PING"]);
    return String(res).toUpperCase() === "PONG";
  }
}

// ==========================================
// Upstash REST Client (Free-Tier Serverless)
// ==========================================

export class UpstashRestRedisClient implements IRedisClient {
  readonly isConfigured = true;
  readonly mode = "upstash-rest" as const;

  private readonly baseUrl: string;
  private readonly token: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, token: string, timeoutMs = 2500) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
    this.timeoutMs = timeoutMs;
  }

  private async exec(args: Array<string | number>): Promise<RespValue> {
    try {
      const response = await fetch(this.baseUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(this.timeoutMs),
        cache: "no-store",
      });

      if (!response.ok) {
        throw new RedisUnavailableError(`Upstash HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        result?: RespValue;
        error?: string;
      };
      if (payload.error) {
        throw new Error(`UPSTASH_ERROR: ${payload.error}`);
      }
      return payload.result ?? null;
    } catch (err: unknown) {
      if (err instanceof RedisUnavailableError) throw err;
      throw new RedisUnavailableError(
        err instanceof Error ? err.message : "Upstash request failed"
      );
    }
  }

  async get(key: string): Promise<string | null> {
    const res = await this.exec(["GET", key]);
    return res === null ? null : String(res);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (typeof ttlSeconds === "number" && ttlSeconds > 0) {
      await this.exec(["SET", key, value, "EX", Math.ceil(ttlSeconds)]);
    } else {
      await this.exec(["SET", key, value]);
    }
  }

  async del(key: string): Promise<number> {
    const res = await this.exec(["DEL", key]);
    return typeof res === "number" ? res : Number(res ?? 0);
  }

  async incrWithWindow(key: string, windowMs: number): Promise<RedisWindowResult> {
    const ttlArg = Math.max(1000, Math.ceil(windowMs));
    const res = await this.exec(["EVAL", INCR_WINDOW_LUA, 1, key, ttlArg]);
    if (Array.isArray(res) && res.length >= 2) {
      return {
        count: Number(res[0] ?? 1),
        ttlMs: Math.max(0, Number(res[1] ?? ttlArg)),
      };
    }
    throw new RedisUnavailableError("Unexpected EVAL response from Upstash");
  }

  async ping(): Promise<boolean> {
    const res = await this.exec(["PING"]);
    return String(res).toUpperCase() === "PONG";
  }
}

// ==========================================
// Unconfigured Fail-Closed Client & Test Doubles
// ==========================================

export class UnconfiguredRedisClient implements IRedisClient {
  readonly isConfigured = false;
  readonly mode = "unconfigured" as const;

  private fail(): never {
    throw new RedisUnavailableError(
      "Redis is not configured (set REDIS_URL or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)"
    );
  }

  async get(): Promise<string | null> {
    return this.fail();
  }
  async set(): Promise<void> {
    return this.fail();
  }
  async del(): Promise<number> {
    return this.fail();
  }
  async incrWithWindow(): Promise<RedisWindowResult> {
    return this.fail();
  }
  async ping(): Promise<boolean> {
    return false;
  }
}

/**
 * Shared in-memory Redis store STRICTLY for unit/integration tests to simulate
 * multi-node synchronization without requiring a live Redis daemon in CI.
 */
export class InMemoryTestRedisClient implements IRedisClient {
  readonly isConfigured = true;
  readonly mode = "memory-test" as const;

  private readonly store = new Map<string, { value: string; expiresAt: number | null }>();

  private pruneIfExpired(key: string): { value: string; expiresAt: number | null } | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  keys(): string[] {
    for (const key of Array.from(this.store.keys())) {
      this.pruneIfExpired(key);
    }
    return Array.from(this.store.keys());
  }

  entries(): Array<[string, string]> {
    return this.keys().map((k) => [k, this.store.get(k)!.value]);
  }

  clear(): void {
    this.store.clear();
  }

  async get(key: string): Promise<string | null> {
    const entry = this.pruneIfExpired(key);
    return entry ? entry.value : null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const expiresAt =
      typeof ttlSeconds === "number" && ttlSeconds > 0
        ? Date.now() + ttlSeconds * 1000
        : null;
    this.store.set(key, { value, expiresAt });
  }

  async del(key: string): Promise<number> {
    return this.store.delete(key) ? 1 : 0;
  }

  async incrWithWindow(key: string, windowMs: number): Promise<RedisWindowResult> {
    const now = Date.now();
    const existing = this.pruneIfExpired(key);
    if (!existing) {
      const expiresAt = now + Math.max(1000, windowMs);
      this.store.set(key, { value: "1", expiresAt });
      return { count: 1, ttlMs: Math.max(1000, windowMs) };
    }
    const nextCount = parseInt(existing.value, 10) + 1;
    const expiresAt = existing.expiresAt ?? now + Math.max(1000, windowMs);
    this.store.set(key, { value: String(nextCount), expiresAt });
    return { count: nextCount, ttlMs: Math.max(0, expiresAt - now) };
  }

  async ping(): Promise<boolean> {
    return true;
  }
}

export class FailingTestRedisClient implements IRedisClient {
  readonly isConfigured = true;
  readonly mode = "unconfigured" as const;

  async get(): Promise<string | null> {
    throw new RedisUnavailableError("Simulated Redis outage");
  }
  async set(): Promise<void> {
    throw new RedisUnavailableError("Simulated Redis outage");
  }
  async del(): Promise<number> {
    throw new RedisUnavailableError("Simulated Redis outage");
  }
  async incrWithWindow(): Promise<RedisWindowResult> {
    throw new RedisUnavailableError("Simulated Redis outage");
  }
  async ping(): Promise<boolean> {
    return false;
  }
}

// ==========================================
// Singleton Resolution
// ==========================================

const globalForRedis = globalThis as unknown as {
  __hubelRedisClient?: IRedisClient;
  __hubelRedisTestOverride?: IRedisClient | null;
};

export function setRedisClientForTesting(client: IRedisClient | null): void {
  globalForRedis.__hubelRedisTestOverride = client;
  if (client === null) {
    delete globalForRedis.__hubelRedisTestOverride;
    delete globalForRedis.__hubelRedisClient;
  }
}

export function createRedisClientFromEnv(): IRedisClient {
  const timeoutMs = Number(process.env.REDIS_TIMEOUT_MS || "2500");
  const validTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : 2500;

  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl) {
    return new TcpRedisClient(redisUrl, validTimeout);
  }

  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (upstashUrl && upstashToken) {
    return new UpstashRestRedisClient(upstashUrl, upstashToken, validTimeout);
  }

  return new UnconfiguredRedisClient();
}

export function getRedisClient(): IRedisClient {
  if (globalForRedis.__hubelRedisTestOverride) {
    return globalForRedis.__hubelRedisTestOverride;
  }
  if (!globalForRedis.__hubelRedisClient) {
    globalForRedis.__hubelRedisClient = createRedisClientFromEnv();
  }
  return globalForRedis.__hubelRedisClient;
}
