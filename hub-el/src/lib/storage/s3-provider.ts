import crypto from "crypto";
import {
  IObjectStorageProvider,
  StorageConfigurationError,
  StorageGetResult,
  StorageOperationError,
  StoragePutInput,
} from "@/lib/storage/types";
import { mimeTypeFromStorageKey } from "@/lib/storage/file-validation";

export interface S3ProviderConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  timeoutMs?: number;
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3ObjectPath(segments: string[]): string {
  return `/${segments.map((s) => encodeRfc3986(s)).join("/")}`;
}

/**
 * Zero-dependency S3 / Cloudflare R2 / MinIO / Backblaze B2 compatible
 * Object Storage adapter authenticated via AWS Signature Version 4.
 */
export class S3CompatibleStorageProvider implements IObjectStorageProvider {
  readonly name = "s3" as const;
  private readonly config: S3ProviderConfig;
  private readonly baseEndpointUrl: URL;
  private readonly timeoutMs: number;

  constructor(config: S3ProviderConfig) {
    if (
      !config.endpoint ||
      !config.bucket ||
      !config.accessKeyId ||
      !config.secretAccessKey
    ) {
      throw new StorageConfigurationError(
        "Missing OBJECT_STORAGE_ENDPOINT, OBJECT_STORAGE_BUCKET, OBJECT_STORAGE_ACCESS_KEY_ID, or OBJECT_STORAGE_SECRET_ACCESS_KEY"
      );
    }
    this.config = config;
    this.baseEndpointUrl = new URL(config.endpoint);
    this.timeoutMs = config.timeoutMs ?? 10000;
  }

  private buildTargetUrl(key: string): { url: URL; host: string; canonicalUri: string } {
    const cleanKeySegments = key.replace(/^\/+/, "").split("/").filter(Boolean);
    const basePathSegments = this.baseEndpointUrl.pathname
      .replace(/^\/+|\/+$/g, "")
      .split("/")
      .filter(Boolean);

    const url = new URL(this.baseEndpointUrl.toString());
    if (this.config.forcePathStyle) {
      const canonicalUri = encodeS3ObjectPath([
        ...basePathSegments,
        this.config.bucket,
        ...cleanKeySegments,
      ]);
      url.pathname = canonicalUri;
      return { url, host: url.host, canonicalUri };
    }

    url.hostname = `${this.config.bucket}.${this.baseEndpointUrl.hostname}`;
    const canonicalUri = encodeS3ObjectPath([...basePathSegments, ...cleanKeySegments]);
    url.pathname = canonicalUri;
    return { url, host: url.host, canonicalUri };
  }

  private signRequest(params: {
    method: "PUT" | "GET" | "DELETE" | "HEAD";
    key: string;
    payload?: Buffer;
    contentType?: string;
  }): { url: string; headers: Record<string, string> } {
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const dateStamp = amzDate.slice(0, 8);
    const region = this.config.region || "auto";
    const service = "s3";

    const { url, host, canonicalUri } = this.buildTargetUrl(params.key);
    const payloadHash = sha256Hex(params.payload ?? Buffer.alloc(0));

    const headerMap: Record<string, string> = {
      host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (params.contentType) {
      headerMap["content-type"] = params.contentType;
    }

    const sortedHeaderKeys = Object.keys(headerMap).sort();
    const canonicalHeaders = sortedHeaderKeys
      .map((k) => `${k}:${headerMap[k].trim()}\n`)
      .join("");
    const signedHeaders = sortedHeaderKeys.join(";");

    const canonicalRequest = [
      params.method,
      canonicalUri,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join("\n");

    const kDate = hmacSha256(`AWS4${this.config.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, region);
    const kService = hmacSha256(kRegion, service);
    const kSigning = hmacSha256(kService, "aws4_request");
    const signature = crypto
      .createHmac("sha256", kSigning)
      .update(stringToSign)
      .digest("hex");

    const authorization = `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const requestHeaders: Record<string, string> = {
      Authorization: authorization,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
    };
    if (params.contentType) {
      requestHeaders["Content-Type"] = params.contentType;
    }

    return { url: url.toString(), headers: requestHeaders };
  }

  async putObject(input: StoragePutInput): Promise<void> {
    const signed = this.signRequest({
      method: "PUT",
      key: input.key,
      payload: input.body,
      contentType: input.contentType,
    });

    const response = await fetch(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: new Uint8Array(input.body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new StorageOperationError(
        `S3 putObject failed with HTTP ${response.status}`
      );
    }
  }

  async getObject(key: string): Promise<StorageGetResult | null> {
    const signed = this.signRequest({ method: "GET", key });
    const response = await fetch(signed.url, {
      method: "GET",
      headers: signed.headers,
      signal: AbortSignal.timeout(this.timeoutMs),
      cache: "no-store",
    });

    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw new StorageOperationError(
        `S3 getObject failed with HTTP ${response.status}`
      );
    }

    const arrayBuf = await response.arrayBuffer();
    const body = Buffer.from(arrayBuf);
    const contentType =
      response.headers.get("content-type") || mimeTypeFromStorageKey(key);

    return {
      key,
      body,
      contentType,
      contentLength: body.length,
    };
  }

  async deleteObject(key: string): Promise<boolean> {
    const signed = this.signRequest({ method: "DELETE", key });
    const response = await fetch(signed.url, {
      method: "DELETE",
      headers: signed.headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (response.status === 404) {
      return false;
    }
    if (!response.ok) {
      throw new StorageOperationError(
        `S3 deleteObject failed with HTTP ${response.status}`
      );
    }
    return true;
  }

  async exists(key: string): Promise<boolean> {
    const signed = this.signRequest({ method: "HEAD", key });
    const response = await fetch(signed.url, {
      method: "HEAD",
      headers: signed.headers,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (response.status === 404) return false;
    if (!response.ok) {
      throw new StorageOperationError(
        `S3 headObject failed with HTTP ${response.status}`
      );
    }
    return true;
  }
}
