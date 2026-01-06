// =============================================================================
// Intercept Server - WebSocket Service for Real-Time Events
// =============================================================================

import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import { logger } from '../lib/logger.js';

export interface EventMessage {
  type: string;
  data: unknown;
  timestamp: string;
}

class WebSocketService {
  private wss: WebSocketServer | null = null;
  private clients: Set<WebSocket> = new Set();

  /**
   * Initialize WebSocket server attached to HTTP server
   */
  initialize(server: Server): void {
    this.wss = new WebSocketServer({ 
      server,
      path: '/ws',
    });

    this.wss.on('connection', (ws, req) => {
      const clientIp = req.socket.remoteAddress;
      logger.info({ clientIp }, '[WebSocket] Client connected');
      
      this.clients.add(ws);

      // Send welcome message
      this.sendToClient(ws, {
        type: 'connection.established',
        data: { message: 'Connected to Intercept real-time events' },
        timestamp: new Date().toISOString(),
      });

      ws.on('message', (data) => {
        try {
          const message = JSON.parse(data.toString());
          logger.debug({ message }, '[WebSocket] Received message');
          
          // Handle ping/pong for keepalive
          if (message.type === 'ping') {
            this.sendToClient(ws, {
              type: 'pong',
              data: {},
              timestamp: new Date().toISOString(),
            });
          }
        } catch (err) {
          logger.warn({ err }, '[WebSocket] Failed to parse message');
        }
      });

      ws.on('close', () => {
        logger.info({ clientIp }, '[WebSocket] Client disconnected');
        this.clients.delete(ws);
      });

      ws.on('error', (err) => {
        logger.error({ err, clientIp }, '[WebSocket] Client error');
        this.clients.delete(ws);
      });
    });

    logger.info('[WebSocket] Server initialized on /ws');
  }

  /**
   * Send message to a specific client
   */
  private sendToClient(ws: WebSocket, message: EventMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  /**
   * Broadcast message to all connected clients
   */
  broadcast(type: string, data: unknown): void {
    const message: EventMessage = {
      type,
      data,
      timestamp: new Date().toISOString(),
    };

    const messageStr = JSON.stringify(message);
    let sentCount = 0;

    this.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(messageStr);
        sentCount++;
      }
    });

    if (sentCount > 0) {
      logger.debug({ type, sentCount }, '[WebSocket] Broadcast sent');
    }
  }

  /**
   * Emit trace created event
   */
  emitTraceCreated(trace: unknown): void {
    this.broadcast('trace.created', trace);
  }

  /**
   * Emit trace updated event
   */
  emitTraceUpdated(trace: unknown): void {
    this.broadcast('trace.updated', trace);
  }

  /**
   * Emit trace completed event
   */
  emitTraceCompleted(trace: unknown): void {
    this.broadcast('trace.completed', trace);
  }

  /**
   * Emit span created event
   */
  emitSpanCreated(span: unknown): void {
    this.broadcast('span.created', span);
  }

  /**
   * Emit span updated event
   */
  emitSpanUpdated(span: unknown): void {
    this.broadcast('span.updated', span);
  }

  /**
   * Emit span completed event
   */
  emitSpanCompleted(span: unknown): void {
    this.broadcast('span.completed', span);
  }

  /**
   * Get number of connected clients
   */
  getClientCount(): number {
    return this.clients.size;
  }

  /**
   * Close all connections and shutdown
   */
  close(): void {
    this.clients.forEach((client) => {
      client.close();
    });
    this.clients.clear();
    
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    
    logger.info('[WebSocket] Server closed');
  }
}

export const websocketService = new WebSocketService();
