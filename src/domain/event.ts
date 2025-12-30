import { z } from 'zod';

/**
 * Event type enum
 */
export const EventType = {
  LOG: 'log',
  ERROR: 'error',
  METRIC: 'metric',
  DECISION: 'decision',
  THOUGHT: 'thought',
} as const;

export type EventType = (typeof EventType)[keyof typeof EventType];

/**
 * Event level enum
 */
export const EventLevel = {
  DEBUG: 'debug',
  INFO: 'info',
  WARN: 'warn',
  ERROR: 'error',
} as const;

export type EventLevel = (typeof EventLevel)[keyof typeof EventLevel];

/**
 * Event creation schema
 */
export const CreateEventSchema = z.object({
  event_id: z.string().uuid().optional(),
  name: z.string().min(1).max(255),
  type: z.enum(['log', 'error', 'metric', 'decision', 'thought']).optional().default('log'),
  level: z.enum(['debug', 'info', 'warn', 'error']).optional().default('info'),
  message: z.string().max(10000).optional().default(''),
  attributes: z.record(z.unknown()).optional().default({}),
  timestamp: z.string().datetime().optional(),
});

export type CreateEventInput = z.infer<typeof CreateEventSchema>;

/**
 * Full event model (from database)
 */
export interface Event {
  event_id: string;
  span_id: string;
  trace_id: string;
  name: string;
  type: EventType;
  level: EventLevel;
  message: string;
  attributes: Record<string, unknown>;
  timestamp: Date;
  created_at: Date;
}

