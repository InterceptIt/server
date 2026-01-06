import { insert } from '../db/clickhouse.js';
import { logger } from '../lib/logger.js';
import { config } from '../config/index.js';

/**
 * Generic buffer item with table destination
 */
interface BufferItem<T> {
  table: string;
  data: T;
  timestamp: number;
}

/**
 * Buffer statistics
 */
interface BufferStats {
  queued: number;
  flushed: number;
  dropped: number;
  lastFlushTime: Date | null;
  lastFlushCount: number;
}

/**
 * BufferService - In-memory buffer with batch writing to ClickHouse
 * 
 * Features:
 * - Batches writes for efficiency (reduces ClickHouse inserts)
 * - Flushes on batch size OR time interval (whichever comes first)
 * - Graceful shutdown (flushes remaining items)
 * - Overflow protection (drops oldest items if queue full)
 */
export class BufferService {
  private queue: BufferItem<Record<string, unknown>>[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private isShuttingDown = false;
  private stats: BufferStats = {
    queued: 0,
    flushed: 0,
    dropped: 0,
    lastFlushTime: null,
    lastFlushCount: 0,
  };

  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly maxQueueSize: number;

  constructor(options?: {
    batchSize?: number;
    flushIntervalMs?: number;
    maxQueueSize?: number;
  }) {
    this.batchSize = options?.batchSize ?? config.batchSize;
    this.flushIntervalMs = options?.flushIntervalMs ?? config.flushIntervalMs;
    this.maxQueueSize = options?.maxQueueSize ?? config.maxQueueSize;
  }

  /**
   * Start the buffer service (begins flush timer)
   */
  start(): void {
    if (this.flushTimer) return;

    this.flushTimer = setInterval(() => {
      this.flush().catch((err) => {
        logger.error({ err }, 'Buffer flush error');
      });
    }, this.flushIntervalMs);

    logger.info({
      batchSize: this.batchSize,
      flushIntervalMs: this.flushIntervalMs,
      maxQueueSize: this.maxQueueSize,
    }, 'Buffer service started');
  }

  /**
   * Stop the buffer service (flushes remaining and stops timer)
   */
  async stop(): Promise<void> {
    this.isShuttingDown = true;

    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }

    // Final flush
    await this.flush();

    logger.info({
      stats: this.stats,
    }, 'Buffer service stopped');
  }

  /**
   * Add a trace to the buffer
   */
  addTrace(trace: Record<string, unknown>): void {
    this.add('traces', trace);
  }

  /**
   * Add a span to the buffer
   */
  addSpan(span: Record<string, unknown>): void {
    this.add('spans', span);
  }

  /**
   * Add an event to the buffer
   */
  addEvent(event: Record<string, unknown>): void {
    this.add('events', event);
  }

  /**
   * Add item to buffer (generic)
   */
  private add(table: string, data: Record<string, unknown>): void {
    if (this.isShuttingDown) {
      logger.warn({ table }, 'Buffer is shutting down, item dropped');
      this.stats.dropped++;
      return;
    }

    // Check queue overflow
    if (this.queue.length >= this.maxQueueSize) {
      // Drop oldest items (FIFO overflow)
      const dropCount = Math.ceil(this.maxQueueSize * 0.1); // Drop 10%
      this.queue.splice(0, dropCount);
      this.stats.dropped += dropCount;
      logger.warn({ dropCount, maxQueueSize: this.maxQueueSize }, 'Buffer overflow, dropped oldest items');
    }

    this.queue.push({
      table,
      data,
      timestamp: Date.now(),
    });
    this.stats.queued++;

    // Check if we should flush immediately (batch size reached)
    if (this.queue.length >= this.batchSize) {
      this.flush().catch((err) => {
        logger.error({ err }, 'Buffer flush error');
      });
    }
  }

  /**
   * Flush buffer to ClickHouse
   */
  async flush(): Promise<void> {
    if (this.queue.length === 0) return;

    // Take items from queue
    const items = this.queue.splice(0, this.batchSize);
    const startTime = Date.now();

    // Group by table
    const grouped = new Map<string, Record<string, unknown>[]>();
    for (const item of items) {
      const existing = grouped.get(item.table) ?? [];
      existing.push(item.data);
      grouped.set(item.table, existing);
    }

    // Insert each group
    const insertPromises: Promise<void>[] = [];
    for (const [table, rows] of grouped) {
      insertPromises.push(
        insert(table, rows).catch((err) => {
          logger.error({ err, table, count: rows.length }, 'Failed to insert batch');
          // Re-queue failed items (at the front for retry)
          const failedItems = rows.map((data) => ({
            table,
            data,
            timestamp: Date.now(),
          }));
          this.queue.unshift(...failedItems);
        })
      );
    }

    await Promise.all(insertPromises);

    const duration = Date.now() - startTime;
    this.stats.flushed += items.length;
    this.stats.lastFlushTime = new Date();
    this.stats.lastFlushCount = items.length;

    logger.debug({
      count: items.length,
      duration,
      queueRemaining: this.queue.length,
    }, 'Buffer flushed');
  }

  /**
   * Get buffer statistics
   */
  getStats(): BufferStats & { queueSize: number } {
    return {
      ...this.stats,
      queueSize: this.queue.length,
    };
  }

  /**
   * Check if buffer is healthy (not overflowing)
   */
  isHealthy(): boolean {
    return this.queue.length < this.maxQueueSize * 0.9; // 90% threshold
  }
}

// Singleton instance
let bufferInstance: BufferService | null = null;

/**
 * Get or create the buffer service singleton
 */
export function getBufferService(): BufferService {
  if (!bufferInstance) {
    bufferInstance = new BufferService();
  }
  return bufferInstance;
}

/**
 * Initialize and start the buffer service
 */
export function startBufferService(): BufferService {
  const buffer = getBufferService();
  buffer.start();
  return buffer;
}

/**
 * Stop the buffer service
 */
export async function stopBufferService(): Promise<void> {
  if (bufferInstance) {
    await bufferInstance.stop();
    bufferInstance = null;
  }
}




