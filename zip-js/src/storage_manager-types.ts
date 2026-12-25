// Shared state types of the storage manager and its bounded stores.

export interface UsageRecord {
  caches?: number;
  indexedDB?: number;
  serviceWorkerRegistrations?: number;
}

export interface IdbEntry {
  size: number;
  value: unknown;
}

export interface IdbStoreRecord {
  entries: Record<string, IdbEntry>;
}

export interface IdbDatabaseRecord {
  name: string;
  version: number;
  stores: Record<string, IdbStoreRecord>;
  size: number;
}

export interface BucketRecord {
  id: string;
  name: string;
  quota: number | null;
  durability: string;
  expires: number | null;
  persisted: boolean;
  deleted: boolean;
  cacheBytes: number;
  caches: Record<string, Record<string, number>>;
}

export interface SharedState {
  persisted: Record<string, boolean>;
  usage: Record<string, UsageRecord>;
  buckets: Record<string, Record<string, BucketRecord>>;
  idb: Record<string, Record<string, IdbDatabaseRecord>>;
  seq: number;
}
