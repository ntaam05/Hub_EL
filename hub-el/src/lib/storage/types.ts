export interface StoragePutInput {
  key: string;
  body: Buffer;
  contentType: string;
}

export interface StorageGetResult {
  key: string;
  body: Buffer;
  contentType: string;
  contentLength: number;
}

export interface IObjectStorageProvider {
  readonly name: "s3" | "local" | "memory";
  putObject(input: StoragePutInput): Promise<void>;
  getObject(key: string): Promise<StorageGetResult | null>;
  deleteObject(key: string): Promise<boolean>;
  exists(key: string): Promise<boolean>;
}

export class StorageConfigurationError extends Error {
  readonly code = "STORAGE_CONFIGURATION_ERROR";

  constructor(message: string) {
    super(message);
    this.name = "StorageConfigurationError";
  }
}

export class StorageOperationError extends Error {
  readonly code = "STORAGE_OPERATION_ERROR";

  constructor(message: string) {
    super(message);
    this.name = "StorageOperationError";
  }
}
