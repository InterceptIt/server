import { logger } from '../lib/logger.js';

/**
 * In-memory LRU cache for expensive computations
 * Phase 2 will upgrade to Redis
 */

interface CacheEntry<T> {
  value: T;
  createdAt: number;
  lastAccessedAt: number;
  hits: number;
}

interface CacheStats {
  size: number;
  maxSize: number;
  hits: number;
  misses: number;
  hitRate: number;
  evictions: number;
}

export class CacheService<T = unknown> {
  private cache: Map<string, CacheEntry<T>>;
  private readonly maxSize: number;
  private readonly ttlMs: number;
  private hits: number = 0;
  private misses: number = 0;
  private evictions: number = 0;

  constructor(options: { maxSize?: number; ttlMs?: number } = {}) {
    this.cache = new Map();
    this.maxSize = options.maxSize ?? 1000;
    this.ttlMs = options.ttlMs ?? 5 * 60 * 1000; // 5 minutes default
  }

  /**
   * Get value from cache
   */
  get(key: string): T | undefined {
    const entry = this.cache.get(key);
    
    if (!entry) {
      this.misses++;
      return undefined;
    }

    // Check TTL
    if (Date.now() - entry.createdAt > this.ttlMs) {
      this.cache.delete(key);
      this.misses++;
      return undefined;
    }

    // Update access time and hits
    entry.lastAccessedAt = Date.now();
    entry.hits++;
    this.hits++;

    return entry.value;
  }

  /**
   * Set value in cache
   */
  set(key: string, value: T): void {
    // Evict if at capacity
    if (this.cache.size >= this.maxSize && !this.cache.has(key)) {
      this.evictLRU();
    }

    this.cache.set(key, {
      value,
      createdAt: Date.now(),
      lastAccessedAt: Date.now(),
      hits: 0,
    });
  }

  /**
   * Delete value from cache
   */
  delete(key: string): boolean {
    return this.cache.delete(key);
  }

  /**
   * Check if key exists
   */
  has(key: string): boolean {
    const entry = this.cache.get(key);
    if (!entry) return false;
    
    // Check TTL
    if (Date.now() - entry.createdAt > this.ttlMs) {
      this.cache.delete(key);
      return false;
    }
    
    return true;
  }

  /**
   * Get or set with factory function
   */
  async getOrSet(key: string, factory: () => Promise<T>): Promise<T> {
    const cached = this.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const value = await factory();
    this.set(key, value);
    return value;
  }

  /**
   * Clear entire cache
   */
  clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
  }

  /**
   * Get cache statistics
   */
  getStats(): CacheStats {
    const total = this.hits + this.misses;
    return {
      size: this.cache.size,
      maxSize: this.maxSize,
      hits: this.hits,
      misses: this.misses,
      hitRate: total > 0 ? this.hits / total : 0,
      evictions: this.evictions,
    };
  }

  /**
   * Evict least recently used entry
   */
  private evictLRU(): void {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;

    for (const [key, entry] of this.cache) {
      if (entry.lastAccessedAt < oldestTime) {
        oldestTime = entry.lastAccessedAt;
        oldestKey = key;
      }
    }

    if (oldestKey) {
      this.cache.delete(oldestKey);
      this.evictions++;
      logger.debug({ key: oldestKey }, 'Evicted cache entry');
    }
  }

  /**
   * Cleanup expired entries
   */
  cleanup(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [key, entry] of this.cache) {
      if (now - entry.createdAt > this.ttlMs) {
        this.cache.delete(key);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      logger.debug({ cleaned }, 'Cleaned up expired cache entries');
    }

    return cleaned;
  }
}

// Singleton instances for different cache types
const graphCache = new CacheService<unknown>({
  maxSize: 500,
  ttlMs: 10 * 60 * 1000, // 10 minutes for graphs
});

const traceCache = new CacheService<unknown>({
  maxSize: 1000,
  ttlMs: 2 * 60 * 1000, // 2 minutes for traces
});

const spanCache = new CacheService<unknown>({
  maxSize: 5000,
  ttlMs: 2 * 60 * 1000, // 2 minutes for spans
});

/**
 * Get graph cache instance
 */
export function getGraphCache(): CacheService<unknown> {
  return graphCache;
}

/**
 * Get trace cache instance
 */
export function getTraceCache(): CacheService<unknown> {
  return traceCache;
}

/**
 * Get span cache instance
 */
export function getSpanCache(): CacheService<unknown> {
  return spanCache;
}

/**
 * Get all cache stats
 */
export function getAllCacheStats(): Record<string, CacheStats> {
  return {
    graph: graphCache.getStats(),
    trace: traceCache.getStats(),
    span: spanCache.getStats(),
  };
}

/**
 * Clear all caches
 */
export function clearAllCaches(): void {
  graphCache.clear();
  traceCache.clear();
  spanCache.clear();
  logger.info('Cleared all caches');
}

/**
 * Cleanup all caches
 */
export function cleanupAllCaches(): number {
  let total = 0;
  total += graphCache.cleanup();
  total += traceCache.cleanup();
  total += spanCache.cleanup();
  return total;
}

// Start periodic cleanup (every 5 minutes)
setInterval(() => {
  cleanupAllCaches();
}, 5 * 60 * 1000);



