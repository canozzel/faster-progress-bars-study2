// Key–value storage abstraction used by the API.
//   * BlobsKV  — Netlify Blobs (production on Netlify; local dev/tests via @netlify/blobs' BlobsServer)
//   * MemoryKV — in-process store with ETags, for unit tests only (NOT persistent)

import type { Store as BlobStore } from '@netlify/blobs';

export interface KVEntry<T = unknown> {
  data: T;
  etag?: string;
}
export interface KVWriteResult {
  modified: boolean;
  etag?: string;
}
export interface KV {
  get<T = unknown>(key: string): Promise<KVEntry<T> | null>;
  /** onlyIfNew: create only; onlyIfMatch: update only if the current ETag matches. */
  set(key: string, data: unknown, cond?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<KVWriteResult>;
  list(prefix: string): Promise<string[]>;
  delete(key: string): Promise<void>;
}

export class BlobsKV implements KV {
  constructor(private readonly store: BlobStore) {}

  async get<T>(key: string): Promise<KVEntry<T> | null> {
    const r = await this.store.getWithMetadata(key, { type: 'json' });
    return r ? { data: r.data as T, etag: r.etag ?? undefined } : null;
  }

  async set(key: string, data: unknown, cond?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<KVWriteResult> {
    if (cond?.onlyIfNew) return this.store.setJSON(key, data, { onlyIfNew: true });
    if (cond?.onlyIfMatch) return this.store.setJSON(key, data, { onlyIfMatch: cond.onlyIfMatch });
    return this.store.setJSON(key, data);
  }

  async list(prefix: string): Promise<string[]> {
    const { blobs } = await this.store.list({ prefix });
    return blobs.map((b) => b.key);
  }

  async delete(key: string): Promise<void> {
    await this.store.delete(key);
  }
}

export class MemoryKV implements KV {
  private readonly m = new Map<string, { json: string; etag: string }>();
  private n = 0;
  async get<T>(key: string): Promise<KVEntry<T> | null> {
    const v = this.m.get(key);
    return v ? { data: JSON.parse(v.json) as T, etag: v.etag } : null;
  }
  async set(key: string, data: unknown, cond?: { onlyIfNew?: boolean; onlyIfMatch?: string }): Promise<KVWriteResult> {
    const cur = this.m.get(key);
    if (cond?.onlyIfNew && cur) return { modified: false };
    if (cond?.onlyIfMatch && (!cur || cur.etag !== cond.onlyIfMatch)) return { modified: false };
    const etag = `"e${++this.n}"`;
    this.m.set(key, { json: JSON.stringify(data), etag });
    return { modified: true, etag };
  }
  async list(prefix: string): Promise<string[]> {
    return [...this.m.keys()].filter((k) => k.startsWith(prefix)).sort();
  }
  async delete(key: string): Promise<void> {
    this.m.delete(key);
  }
  /** Test helper: raw dump. */
  keys(): string[] {
    return [...this.m.keys()];
  }
}
