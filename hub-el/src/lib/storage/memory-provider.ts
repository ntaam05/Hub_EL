import {
  IObjectStorageProvider,
  StorageGetResult,
  StoragePutInput,
} from "@/lib/storage/types";

export class MemoryObjectStorageProvider implements IObjectStorageProvider {
  readonly name = "memory" as const;
  private readonly store = new Map<string, { body: Buffer; contentType: string }>();

  clear(): void {
    this.store.clear();
  }

  size(): number {
    return this.store.size;
  }

  keys(): string[] {
    return Array.from(this.store.keys());
  }

  async putObject(input: StoragePutInput): Promise<void> {
    this.store.set(input.key, {
      body: Buffer.from(input.body),
      contentType: input.contentType,
    });
  }

  async getObject(key: string): Promise<StorageGetResult | null> {
    const item = this.store.get(key);
    if (!item) return null;
    return {
      key,
      body: Buffer.from(item.body),
      contentType: item.contentType,
      contentLength: item.body.length,
    };
  }

  async deleteObject(key: string): Promise<boolean> {
    return this.store.delete(key);
  }

  async exists(key: string): Promise<boolean> {
    return this.store.has(key);
  }
}
