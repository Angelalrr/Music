export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class TTLCache<T = unknown> {
  private store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 400) {
    this.maxEntries = maxEntries;
  }

  get<V = T>(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as unknown as V;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (ttlMs <= 0) return;
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      this.prune();
      if (this.store.size >= this.maxEntries) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  has(key: string): boolean {
    return this.get(key) !== undefined;
  }

  prune(): void {
    const now = Date.now();
    for (const [k, v] of this.store.entries()) {
      if (now > v.expiresAt) {
        this.store.delete(k);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }

  get size(): number {
    this.prune();
    return this.store.size;
  }
}

export const TTL = {
  HOME: 15 * 60 * 1000,
  DETAIL: 20 * 60 * 1000,
  SEARCH: 5 * 60 * 1000,
  SUGGEST: 3 * 60 * 1000,
  LYRICS: 60 * 60 * 1000,
  WATCH: 10 * 60 * 1000,
  ALT: 10 * 60 * 1000,
  ARTWORK: 60 * 60 * 1000,
} as const;
