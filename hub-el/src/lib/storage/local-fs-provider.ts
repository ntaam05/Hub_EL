import fs from "fs/promises";
import path from "path";
import {
  IObjectStorageProvider,
  StorageGetResult,
  StorageOperationError,
  StoragePutInput,
} from "@/lib/storage/types";
import {
  assertValidStorageKey,
  mimeTypeFromStorageKey,
} from "@/lib/storage/file-validation";

/**
 * Local filesystem adapter storing attachments outside `public/` so direct HTTP
 * access without authorization checks is impossible.
 */
export class LocalFsStorageProvider implements IObjectStorageProvider {
  readonly name = "local" as const;
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    const configured =
      rootDir ||
      process.env.CHAT_STORAGE_LOCAL_DIR?.trim() ||
      path.join(process.cwd(), ".hubel-storage");
    this.rootDir = path.resolve(configured);
  }

  private resolveSafePath(rawKey: string): string {
    const cleanKey = assertValidStorageKey(rawKey);
    if (!cleanKey) {
      throw new StorageOperationError("Invalid storage key");
    }
    const targetPath = path.resolve(this.rootDir, cleanKey);
    const rootWithSep = this.rootDir.endsWith(path.sep)
      ? this.rootDir
      : `${this.rootDir}${path.sep}`;
    if (!targetPath.startsWith(rootWithSep)) {
      throw new StorageOperationError("Path traversal detected");
    }
    return targetPath;
  }

  async putObject(input: StoragePutInput): Promise<void> {
    const targetPath = this.resolveSafePath(input.key);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, input.body);
  }

  async getObject(key: string): Promise<StorageGetResult | null> {
    const targetPath = this.resolveSafePath(key);
    try {
      const body = await fs.readFile(targetPath);
      return {
        key,
        body,
        contentType: mimeTypeFromStorageKey(key),
        contentLength: body.length,
      };
    } catch (err: unknown) {
      if (
        err &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code?: string }).code === "ENOENT"
      ) {
        return null;
      }
      throw err;
    }
  }

  async deleteObject(key: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(key);
    try {
      await fs.unlink(targetPath);
      return true;
    } catch (err: unknown) {
      if (
        err &&
        typeof err === "object" &&
        "code" in err &&
        (err as { code?: string }).code === "ENOENT"
      ) {
        return false;
      }
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(key);
    try {
      await fs.access(targetPath);
      return true;
    } catch {
      return false;
    }
  }
}
