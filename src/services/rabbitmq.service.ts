import amqp from 'amqplib';
import type { ConfirmChannel } from 'amqplib';
import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';

/**
 * Message event types for real-time updates
 */
export type EventType =
  | 'trace.created'
  | 'trace.updated'
  | 'trace.completed'
  | 'span.created'
  | 'span.updated'
  | 'span.completed'
  | 'event.logged';

/**
 * Message envelope for RabbitMQ events
 */
export interface EventMessage<T = unknown> {
  id: string;
  type: EventType;
  timestamp: string;
  projectId: string;
  data: T;
}

/**
 * RabbitMQ service for publishing real-time events
 */
class RabbitMQService {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private connection: any = null;
  private channel: ConfirmChannel | null = null;
  private isConnecting = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingMessages: Array<{ routingKey: string; message: Buffer }> = [];
  private disabled = false;

  /**
   * Connect to RabbitMQ and set up exchange
   */
  async connect(): Promise<void> {
    // Check if RabbitMQ is disabled
    if (!config.rabbitmq.enabled) {
      this.disabled = true;
      logger.info('RabbitMQ is disabled, skipping connection');
      return;
    }

    if (this.connection || this.isConnecting) {
      return;
    }

    this.isConnecting = true;

    try {
      logger.info('Connecting to RabbitMQ...');
      this.connection = await amqp.connect(config.rabbitmq.url);

      this.connection.on('error', (err: Error) => {
        logger.error({ err }, 'RabbitMQ connection error');
        this.handleDisconnect();
      });

      this.connection.on('close', () => {
        logger.warn('RabbitMQ connection closed');
        this.handleDisconnect();
      });

      // Create confirm channel for publisher confirms
      this.channel = await this.connection.createConfirmChannel();

      // Set up exchange
      await this.channel!.assertExchange(config.rabbitmq.exchange, 'topic', {
        durable: true,
        autoDelete: false,
      });

      // Set up dead letter exchange for failed messages
      await this.channel!.assertExchange('intercept.dlx', 'topic', {
        durable: true,
        autoDelete: false,
      });

      // Set up dead letter queue
      await this.channel!.assertQueue('intercept.dlq', {
        durable: true,
        arguments: {
          'x-message-ttl': 86400000, // 24 hours
        },
      });
      await this.channel!.bindQueue('intercept.dlq', 'intercept.dlx', '#');

      logger.info('Connected to RabbitMQ');
      this.isConnecting = false;

      // Flush pending messages
      await this.flushPendingMessages();
    } catch (err) {
      logger.error({ err }, 'Failed to connect to RabbitMQ');
      this.isConnecting = false;
      this.scheduleReconnect();
    }
  }

  /**
   * Handle disconnection and schedule reconnect
   */
  private handleDisconnect(): void {
    this.channel = null;
    this.connection = null;
    this.scheduleReconnect();
  }

  /**
   * Schedule a reconnection attempt
   */
  private scheduleReconnect(): void {
    if (this.reconnectTimer) {
      return;
    }

    logger.info(
      { delay: config.rabbitmq.reconnectDelay },
      'Scheduling RabbitMQ reconnect'
    );

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect().catch((err) => {
        logger.error({ err }, 'Reconnection failed');
      });
    }, config.rabbitmq.reconnectDelay);
  }

  /**
   * Flush any messages that were queued while disconnected
   */
  private async flushPendingMessages(): Promise<void> {
    if (this.pendingMessages.length === 0 || !this.channel) {
      return;
    }

    logger.info(
      { count: this.pendingMessages.length },
      'Flushing pending messages'
    );

    const messages = [...this.pendingMessages];
    this.pendingMessages = [];

    for (const { routingKey, message } of messages) {
      try {
        await this.publishToChannel(routingKey, message);
      } catch (err) {
        logger.error({ err, routingKey }, 'Failed to flush pending message');
        // Re-queue failed messages
        this.pendingMessages.push({ routingKey, message });
      }
    }
  }

  /**
   * Publish message to channel with confirmation
   */
  private async publishToChannel(
    routingKey: string,
    message: Buffer
  ): Promise<boolean> {
    if (!this.channel) {
      return false;
    }

    return new Promise((resolve, reject) => {
      this.channel!.publish(
        config.rabbitmq.exchange,
        routingKey,
        message,
        {
          persistent: true,
          contentType: 'application/json',
          timestamp: Date.now(),
        },
        (err) => {
          if (err) {
            reject(err);
          } else {
            resolve(true);
          }
        }
      );
    });
  }

  /**
   * Publish an event to RabbitMQ
   */
  async publish<T>(
    eventType: EventType,
    projectId: string,
    data: T
  ): Promise<boolean> {
    // If disabled, silently succeed (no-op)
    if (this.disabled) {
      return true;
    }

    const message: EventMessage<T> = {
      id: crypto.randomUUID(),
      type: eventType,
      timestamp: new Date().toISOString(),
      projectId,
      data,
    };

    const buffer = Buffer.from(JSON.stringify(message));
    const routingKey = eventType;

    // If not connected, queue the message
    if (!this.channel) {
      logger.warn(
        { eventType, projectId },
        'RabbitMQ not connected, queuing message'
      );
      this.pendingMessages.push({ routingKey, message: buffer });

      // Cap pending messages
      if (this.pendingMessages.length > 1000) {
        this.pendingMessages.shift();
        logger.warn('Pending message queue overflow, dropping oldest');
      }

      return false;
    }

    try {
      await this.publishToChannel(routingKey, buffer);

      logger.debug(
        { eventType, projectId, messageId: message.id },
        'Published event'
      );

      return true;
    } catch (err) {
      logger.error({ err, eventType, projectId }, 'Failed to publish event');

      // Queue for retry
      this.pendingMessages.push({ routingKey, message: buffer });
      return false;
    }
  }

  /**
   * Publish trace events
   */
  async publishTraceCreated(projectId: string, trace: unknown): Promise<boolean> {
    return this.publish('trace.created', projectId, trace);
  }

  async publishTraceUpdated(projectId: string, trace: unknown): Promise<boolean> {
    return this.publish('trace.updated', projectId, trace);
  }

  async publishTraceCompleted(projectId: string, trace: unknown): Promise<boolean> {
    return this.publish('trace.completed', projectId, trace);
  }

  /**
   * Publish span events
   */
  async publishSpanCreated(projectId: string, span: unknown): Promise<boolean> {
    return this.publish('span.created', projectId, span);
  }

  async publishSpanUpdated(projectId: string, span: unknown): Promise<boolean> {
    return this.publish('span.updated', projectId, span);
  }

  async publishSpanCompleted(projectId: string, span: unknown): Promise<boolean> {
    return this.publish('span.completed', projectId, span);
  }

  /**
   * Publish event logged
   */
  async publishEventLogged(projectId: string, event: unknown): Promise<boolean> {
    return this.publish('event.logged', projectId, event);
  }

  /**
   * Get connection status
   */
  isConnected(): boolean {
    return this.channel !== null;
  }

  /**
   * Get pending message count
   */
  getPendingCount(): number {
    return this.pendingMessages.length;
  }

  /**
   * Gracefully close connection
   */
  async close(): Promise<void> {
    if (this.disabled) {
      return;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.channel) {
      try {
        await this.channel.close();
      } catch (err) {
        logger.error({ err }, 'Error closing RabbitMQ channel');
      }
      this.channel = null;
    }

    if (this.connection) {
      try {
        await this.connection.close();
      } catch (err) {
        logger.error({ err }, 'Error closing RabbitMQ connection');
      }
      this.connection = null;
    }

    logger.info('RabbitMQ connection closed');
  }
}

// Singleton instance
export const rabbitmqService = new RabbitMQService();




