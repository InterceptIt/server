import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../db/clickhouse.js';
import { 
  CreateSessionInput, 
  UpdateSessionInput, 
  Session,
  SessionQuery,
  SessionStats,
  SessionMessage,
} from '../domain/session.js';
import { Trace } from '../domain/trace.js';
import { logger } from '../lib/logger.js';
import { toClickHouseDateTime, fromClickHouseDateTime } from '../lib/datetime.js';

/**
 * Session Service - handles session CRUD operations
 */
export class SessionService {
  private projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /**
   * Create a new session
   */
  async create(input: CreateSessionInput): Promise<Session> {
    const now = new Date();
    const sessionId = input.session_id ?? uuidv4();

    const session: Record<string, unknown> = {
      session_id: sessionId,
      project_id: this.projectId,
      user_id: input.user_id ?? null,
      name: input.name ?? null,
      started_at: toClickHouseDateTime(now),
      last_activity_at: toClickHouseDateTime(now),
      trace_count: 0,
      total_tokens: 0,
      total_cost: 0,
      metadata: JSON.stringify(input.metadata ?? {}),
      created_at: toClickHouseDateTime(now),
    };

    await insert('sessions', [session]);

    logger.debug({ sessionId }, 'Session created');

    return this.mapToSession(session);
  }

  /**
   * Update an existing session
   */
  async update(sessionId: string, input: UpdateSessionInput): Promise<void> {
    const setClauses: string[] = [];
    const params: Record<string, unknown> = { session_id: sessionId, project_id: this.projectId };

    if (input.name !== undefined) {
      setClauses.push('name = {name:String}');
      params['name'] = input.name;
    }

    if (input.metadata) {
      setClauses.push('metadata = {metadata:String}');
      params['metadata'] = JSON.stringify(input.metadata);
    }

    // Always update last_activity_at
    setClauses.push('last_activity_at = {last_activity_at:DateTime64(3)}');
    params['last_activity_at'] = toClickHouseDateTime(new Date());

    if (setClauses.length === 0) return;

    const sql = `
      ALTER TABLE sessions
      UPDATE ${setClauses.join(', ')}
      WHERE session_id = {session_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(sql, params);
    logger.debug({ sessionId }, 'Session updated');
  }

  /**
   * Get session by ID
   */
  async getById(sessionId: string): Promise<Session | null> {
    const sql = `
      SELECT *
      FROM sessions FINAL
      WHERE session_id = {session_id:UUID} AND project_id = {project_id:UUID}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      session_id: sessionId,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToSession(results[0]!);
  }

  /**
   * List sessions with filters
   */
  async list(queryParams: SessionQuery): Promise<{ sessions: Session[]; total: number }> {
    const params: Record<string, unknown> = { project_id: this.projectId };

    // Build conditions for count query (no table alias)
    const countConditions: string[] = ['project_id = {project_id:UUID}'];
    // Build conditions for data query (with s. table alias)
    const dataConditions: string[] = ['s.project_id = {project_id:UUID}'];

    if (queryParams.user_id) {
      countConditions.push('user_id = {user_id:String}');
      dataConditions.push('s.user_id = {user_id:String}');
      params['user_id'] = queryParams.user_id;
    }

    if (queryParams.start_time) {
      countConditions.push('started_at >= parseDateTimeBestEffort({start_time:String})');
      dataConditions.push('s.started_at >= parseDateTimeBestEffort({start_time:String})');
      params['start_time'] = queryParams.start_time;
    }

    if (queryParams.end_time) {
      countConditions.push('started_at <= parseDateTimeBestEffort({end_time:String})');
      dataConditions.push('s.started_at <= parseDateTimeBestEffort({end_time:String})');
      params['end_time'] = queryParams.end_time;
    }

    const countWhereClause = countConditions.join(' AND ');
    const dataWhereClause = dataConditions.join(' AND ');
    
    // Use actual database column names
    const orderColumn = queryParams.sort_by === 'started_at' ? 's.started_at' : 's.last_activity_at';
    const orderBy = `${orderColumn} ${queryParams.sort_order.toUpperCase()}`;

    // Get total count
    const countSql = `SELECT count() as total FROM sessions FINAL WHERE ${countWhereClause}`;
    const countResult = await query<{ total: number }>(countSql, params);
    const total = countResult[0]?.total ?? 0;

    // Get paginated results with dynamic trace count
    const dataSql = `
      SELECT 
        s.*,
        count(t.trace_id) as actual_trace_count,
        sum(t.total_tokens) as actual_total_tokens,
        sum(t.total_cost) as actual_total_cost
      FROM sessions s FINAL
      LEFT JOIN traces t ON s.session_id = t.session_id AND s.project_id = t.project_id
      WHERE ${dataWhereClause}
      GROUP BY s.session_id, s.project_id, s.user_id, s.name, s.started_at, 
               s.last_activity_at, s.trace_count, s.total_tokens, s.total_cost,
               s.context_tokens, s.metadata, s.created_at
      ORDER BY ${orderBy}
      LIMIT {limit:UInt32}
      OFFSET {offset:UInt32}
    `;

    params['limit'] = queryParams.limit;
    params['offset'] = queryParams.offset;

    const results = await query<Record<string, unknown>>(dataSql, params);
    // Use actual counts from join instead of stored values
    const sessions = results.map((r) => {
      const session = this.mapToSession(r);
      // Override with dynamic counts
      session.trace_count = Number(r['actual_trace_count'] ?? r['trace_count'] ?? 0);
      session.total_tokens = Number(r['actual_total_tokens'] ?? r['total_tokens'] ?? 0);
      session.total_cost = Number(r['actual_total_cost'] ?? r['total_cost'] ?? 0);
      return session;
    });

    return { sessions, total };
  }

  /**
   * Get traces for a session
   */
  async getTraces(sessionId: string, limit = 50, offset = 0): Promise<{ traces: Trace[]; total: number }> {
    const params = {
      session_id: sessionId,
      project_id: this.projectId,
      limit,
      offset,
    };

    // Get total count
    const countSql = `
      SELECT count() as total 
      FROM traces 
      WHERE session_id = {session_id:UUID} AND project_id = {project_id:UUID}
    `;
    const countResult = await query<{ total: number }>(countSql, params);
    const total = countResult[0]?.total ?? 0;

    // Get traces
    const dataSql = `
      SELECT *
      FROM traces
      WHERE session_id = {session_id:UUID} AND project_id = {project_id:UUID}
      ORDER BY start_time ASC
      LIMIT {limit:UInt32}
      OFFSET {offset:UInt32}
    `;

    const results = await query<Record<string, unknown>>(dataSql, params);
    const traces = results.map((r) => this.mapToTrace(r));

    return { traces, total };
  }

  /**
   * Get conversation messages for a session
   * Extracts user/assistant messages from trace inputs/outputs
   */
  async getMessages(sessionId: string): Promise<SessionMessage[]> {
    const sql = `
      SELECT 
        t.trace_id,
        t.start_time,
        t.total_tokens,
        s.input,
        s.output
      FROM traces t
      LEFT JOIN spans s ON t.trace_id = s.trace_id AND s.type = 'llm'
      WHERE t.session_id = {session_id:UUID} AND t.project_id = {project_id:UUID}
      ORDER BY t.start_time ASC
    `;

    const results = await query<{
      trace_id: string;
      start_time: string;
      total_tokens: number;
      input: string;
      output: string;
    }>(sql, {
      session_id: sessionId,
      project_id: this.projectId,
    });

    const messages: SessionMessage[] = [];

    for (const row of results) {
      // Extract user message from input
      if (row.input) {
        try {
          const inputData = JSON.parse(row.input);
          if (inputData.messages && Array.isArray(inputData.messages)) {
            const lastUserMessage = inputData.messages
              .filter((m: { role: string }) => m.role === 'user')
              .pop();
            if (lastUserMessage) {
              messages.push({
                trace_id: row.trace_id,
                role: 'user',
                content: lastUserMessage.content || '',
                timestamp: new Date(row.start_time),
                tokens: 0,
              });
            }
          }
        } catch {
          // Input is not JSON or doesn't have expected format
        }
      }

      // Extract assistant message from output
      if (row.output) {
        try {
          const outputData = JSON.parse(row.output);
          const content = outputData.content || outputData.message?.content || '';
          if (content) {
            messages.push({
              trace_id: row.trace_id,
              role: 'assistant',
              content,
              timestamp: new Date(row.start_time),
              tokens: row.total_tokens,
            });
          }
        } catch {
          // Output is not JSON, use as plain text
          if (typeof row.output === 'string' && row.output.length > 0) {
            messages.push({
              trace_id: row.trace_id,
              role: 'assistant',
              content: row.output,
              timestamp: new Date(row.start_time),
              tokens: row.total_tokens,
            });
          }
        }
      }
    }

    return messages;
  }

  /**
   * Get session statistics
   */
  async getStats(sessionId: string): Promise<SessionStats | null> {
    const sql = `
      SELECT
        count() as trace_count,
        sum(total_tokens) as total_tokens,
        sum(total_cost) as total_cost,
        avg(duration_ms) as avg_response_time_ms,
        min(start_time) as first_trace_at,
        max(start_time) as last_trace_at
      FROM traces
      WHERE session_id = {session_id:UUID} AND project_id = {project_id:UUID}
    `;

    const results = await query<{
      trace_count: number;
      total_tokens: number;
      total_cost: number;
      avg_response_time_ms: number;
      first_trace_at: string | null;
      last_trace_at: string | null;
    }>(sql, {
      session_id: sessionId,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;

    const row = results[0]!;
    const traceCount = Number(row.trace_count);
    
    // Only calculate dates if there are traces
    let firstTrace: Date | null = null;
    let lastTrace: Date | null = null;
    let durationMs = 0;
    
    if (traceCount > 0 && row.first_trace_at && row.last_trace_at) {
      firstTrace = new Date(row.first_trace_at);
      lastTrace = new Date(row.last_trace_at);
      // Validate dates are reasonable (not epoch)
      if (firstTrace.getFullYear() > 2000) {
        durationMs = lastTrace.getTime() - firstTrace.getTime();
      } else {
        firstTrace = null;
        lastTrace = null;
      }
    }

    return {
      session_id: sessionId,
      trace_count: traceCount,
      total_tokens: Number(row.total_tokens),
      total_cost: Number(row.total_cost),
      context_tokens: 0,
      avg_response_time_ms: Number(row.avg_response_time_ms) || 0,
      first_trace_at: firstTrace,
      last_trace_at: lastTrace,
      duration_ms: durationMs,
    };
  }

  /**
   * Update session metrics when a trace is added
   */
  async updateMetricsFromTrace(sessionId: string, tokens: number, cost: number): Promise<void> {
    const sql = `
      ALTER TABLE sessions
      UPDATE 
        trace_count = trace_count + 1,
        total_tokens = total_tokens + {tokens:UInt32},
        total_cost = total_cost + {cost:Decimal64(8)},
        last_activity_at = {last_activity_at:DateTime64(3)}
      WHERE session_id = {session_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(sql, {
      session_id: sessionId,
      project_id: this.projectId,
      tokens,
      cost,
      last_activity_at: toClickHouseDateTime(new Date()),
    });
  }

  /**
   * Map database row to Session object
   */
  private mapToSession(row: Record<string, unknown>): Session {
    return {
      session_id: String(row['session_id']),
      project_id: String(row['project_id']),
      user_id: row['user_id'] ? String(row['user_id']) : null,
      name: row['name'] ? String(row['name']) : null,
      started_at: fromClickHouseDateTime(String(row['started_at'] || row['created_at'])),
      last_activity_at: fromClickHouseDateTime(String(row['last_activity_at'] || row['created_at'])),
      trace_count: Number(row['trace_count']),
      total_tokens: Number(row['total_tokens']),
      total_cost: Number(row['total_cost']),
      context_tokens: 0,
      metadata: typeof row['metadata'] === 'string' ? JSON.parse(row['metadata']) : row['metadata'] as Record<string, unknown>,
      created_at: fromClickHouseDateTime(String(row['created_at'])),
    };
  }

  /**
   * Map database row to Trace object
   */
  private mapToTrace(row: Record<string, unknown>): Trace {
    return {
      trace_id: String(row['trace_id']),
      project_id: String(row['project_id']),
      session_id: row['session_id'] ? String(row['session_id']) : null,
      user_id: row['user_id'] ? String(row['user_id']) : null,
      correlation_id: row['correlation_id'] ? String(row['correlation_id']) : null,
      name: String(row['name']),
      status: String(row['status']) as Trace['status'],
      start_time: fromClickHouseDateTime(String(row['start_time'])),
      end_time: row['end_time'] ? fromClickHouseDateTime(String(row['end_time'])) : null,
      duration_ms: Number(row['duration_ms']),
      total_tokens: Number(row['total_tokens']),
      total_cost: Number(row['total_cost']),
      span_count: Number(row['span_count']),
      metadata: typeof row['metadata'] === 'string' ? JSON.parse(row['metadata']) : row['metadata'] as Record<string, unknown>,
      tags: Array.isArray(row['tags']) ? row['tags'] as string[] : [],
      environment: String(row['environment']),
      release: row['release'] ? String(row['release']) : null,
      created_at: fromClickHouseDateTime(String(row['created_at'])),
    };
  }
}

