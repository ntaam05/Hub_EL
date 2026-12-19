import crypto from "crypto";
import { getJwtSecret } from "@/lib/jwt";
import {
  assertValidStorageKey,
} from "@/lib/storage/file-validation";
import { LocalFsStorageProvider } from "@/lib/storage/local-fs-provider";
import { S3CompatibleStorageProvider } from "@/lib/storage/s3-provider";
import {
  IObjectStorageProvider,
  StorageConfigurationError,
} from "@/lib/storage/types";

export * from "@/lib/storage/types";
export * from "@/lib/storage/file-validation";
export { S3CompatibleStorageProvider } from "@/lib/storage/s3-provider";
export { LocalFsStorageProvider } from "@/lib/storage/local-fs-provider";
export { MemoryObjectStorageProvider } from "@/lib/storage/memory-provider";

export const CHAT_ATTACHMENT_ROUTE_PREFIX = "/api/v1/chat/attachments/";

const globalForStorage = globalThis as unknown as {
  __hubelObjectStorage?: IObjectStorageProvider;
  __hubelObjectStorageTestOverride?: IObjectStorageProvider | null;
};

export function setObjectStorageProviderForTesting(
  provider: IObjectStorageProvider | null
): void {
  globalForStorage.__hubelObjectStorageTestOverride = provider;
  if (provider === null) {
    delete globalForStorage.__hubelObjectStorageTestOverride;
    delete globalForStorage.__hubelObjectStorage;
  }
}

export function createObjectStorageProviderFromEnv(): IObjectStorageProvider {
  const providerName = (process.env.OBJECT_STORAGE_PROVIDER || "").trim().toLowerCase();

  if (providerName === "s3" || providerName === "r2" || providerName === "minio") {
    return new S3CompatibleStorageProvider({
      endpoint: process.env.OBJECT_STORAGE_ENDPOINT?.trim() || "",
      region: process.env.OBJECT_STORAGE_REGION?.trim() || "auto",
      bucket: process.env.OBJECT_STORAGE_BUCKET?.trim() || "",
      accessKeyId: process.env.OBJECT_STORAGE_ACCESS_KEY_ID?.trim() || "",
      secretAccessKey: process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY?.trim() || "",
      forcePathStyle: process.env.OBJECT_STORAGE_FORCE_PATH_STYLE !== "false",
    });
  }

  if (
    process.env.NODE_ENV === "production" &&
    providerName !== "local" &&
    process.env.ALLOW_LOCAL_CHAT_STORAGE !== "true"
  ) {
    throw new StorageConfigurationError(
      "Production requires OBJECT_STORAGE_PROVIDER=s3 (or r2/minio) with bucket credentials, or explicit ALLOW_LOCAL_CHAT_STORAGE=true"
    );
  }

  return new LocalFsStorageProvider();
}

export function getObjectStorageProvider(): IObjectStorageProvider {
  if (globalForStorage.__hubelObjectStorageTestOverride) {
    return globalForStorage.__hubelObjectStorageTestOverride;
  }
  if (!globalForStorage.__hubelObjectStorage) {
    globalForStorage.__hubelObjectStorage = createObjectStorageProviderFromEnv();
  }
  return globalForStorage.__hubelObjectStorage;
}

export function buildChatAttachmentPath(storageKey: string): string {
  return `${CHAT_ATTACHMENT_ROUTE_PREFIX}${storageKey.replace(/^\/+/, "")}`;
}

export function extractStorageKeyFromAttachmentUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  let pathname = trimmed;

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split("?")[0] || trimmed;
  }

  if (!pathname.startsWith(CHAT_ATTACHMENT_ROUTE_PREFIX)) {
    return null;
  }
  const candidateKey = pathname.slice(CHAT_ATTACHMENT_ROUTE_PREFIX.length);
  return assertValidStorageKey(candidateKey);
}

function computeAttachmentHmac(storageKey: string, userId: string, exp: number): string {
  const secret = `${getJwtSecret()}:chat-attachment-v1`;
  return crypto
    .createHmac("sha256", secret)
    .update(`${storageKey}:${userId}:${exp}`)
    .digest("hex");
}

/**
 * Generates a short-lived signed attachment URL bound to a specific userId and key,
 * enabling `<img src>` and Flutter `Image.network(...)` to load protected files
 * while server authorization is still re-checked on download.
 */
export function signChatAttachmentPath(
  storageKey: string,
  userId: string,
  ttlSeconds = 900
): string {
  const cleanKey = assertValidStorageKey(storageKey);
  if (!cleanKey) {
    throw new Error("Invalid storage key");
  }
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, ttlSeconds);
  const sig = computeAttachmentHmac(cleanKey, userId, exp);
  const params = new URLSearchParams({
    uid: userId,
    exp: String(exp),
    sig,
  });
  return `${buildChatAttachmentPath(cleanKey)}?${params.toString()}`;
}

export function verifyChatAttachmentSignature(
  storageKey: string,
  userId: string,
  expRaw: string,
  sigRaw: string
): boolean {
  const cleanKey = assertValidStorageKey(storageKey);
  if (!cleanKey || !userId || !expRaw || !sigRaw) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedSig = computeAttachmentHmac(cleanKey, userId, exp);
  const sigBuf = Buffer.from(sigRaw);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function decorateAttachmentUrlForUser(
  rawUrl: string | null | undefined,
  userId: string
): string | null {
  if (!rawUrl) return null;
  const storageKey = extractStorageKeyFromAttachmentUrl(rawUrl);
  if (!storageKey) return rawUrl;
  return signChatAttachmentPath(storageKey, userId);
}
