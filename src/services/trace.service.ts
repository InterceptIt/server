import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../db/clickhouse.js';
import { 
  CreateTraceInput, 
  UpdateTraceInput, 
  Trace,
  TraceQuery,
} from '../domain/trace.js';
import { logger } from '../lib/logger.js';
import { toClickHouseDateTime, fromClickHouseDateTime } from '../lib/datetime.js';

/**
 * Trace Service - handles trace CRUD operations
 */
export class TraceService {
  private projectId: string;

  constructor(projectId: string) {
    this.projectId = projectId;
  }

  /**
   * Create a new trace
   */
  async create(input: CreateTraceInput): Promise<Trace> {
    const now = new Date();
    const traceId = input.trace_id ?? uuidv4();

    const trace: Record<string, unknown> = {
      trace_id: traceId,
      project_id: this.projectId,
      session_id: input.session_id ?? null,
      user_id: input.user_id ?? null,
      correlation_id: input.correlation_id ?? null,
      name: input.name,
      status: 'running',
      start_time: toClickHouseDateTime(now),
      end_time: null,
      duration_ms: 0,
      total_tokens: 0,
      total_cost: 0,
      span_count: 0,
      metadata: JSON.stringify(input.metadata ?? {}),
      tags: input.tags ?? [],
      environment: input.environment ?? 'production',
      release: input.release ?? null,
      created_at: toClickHouseDateTime(now),
    };

    await insert('traces', [trace]);

    logger.debug({ traceId }, 'Trace created');

    return this.mapToTrace(trace);
  }

  /**
   * Update an existing trace
   */
  async update(traceId: string, input: UpdateTraceInput): Promise<void> {
    // Build SET clauses for update
    const setClauses: string[] = [];
    const params: Record<string, unknown> = { trace_id: traceId, project_id: this.projectId };

    if (input.status) {
      setClauses.push('status = {status:String}');
      params['status'] = input.status;
    }

    if (input.end_time) {
      setClauses.push('end_time = parseDateTimeBestEffort({end_time:String})');
      params['end_time'] = input.end_time;
      
      // Calculate duration if ending the trace
      setClauses.push('duration_ms = dateDiff(\'millisecond\', start_time, parseDateTimeBestEffort({end_time:String}))');
    }

    if (input.metadata) {
      setClauses.push('metadata = {metadata:String}');
      params['metadata'] = JSON.stringify(input.metadata);
    }

    if (input.tags) {
      setClauses.push('tags = {tags:Array(String)}');
      params['tags'] = input.tags;
    }

    if (setClauses.length === 0) return;

    const sql = `
      ALTER TABLE traces
      UPDATE ${setClauses.join(', ')}
      WHERE trace_id = {trace_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(sql, params);
    logger.debug({ traceId }, 'Trace updated');
  }

  /**
   * Get trace by ID
   */
  async getById(traceId: string): Promise<Trace | null> {
    const sql = `
      SELECT *
      FROM traces
      WHERE trace_id = {trace_id:UUID} AND project_id = {project_id:UUID}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      trace_id: traceId,
      project_id: this.projectId,
    });

    if (results.length === 0) return null;
    return this.mapToTrace(results[0]!);
  }

  /**
   * List traces with filters
   */
  async list(queryParams: TraceQuery): Promise<{ traces: Trace[]; total: number }> {
    const conditions: string[] = ['project_id = {project_id:UUID}'];
    const params: Record<string, unknown> = { project_id: this.projectId };

    // Time range filter (required)
    conditions.push('start_time >= parseDateTimeBestEffort({start_time:String})');
    params['start_time'] = queryParams.start_time;

    if (queryParams.end_time) {
      conditions.push('start_time <= parseDateTimeBestEffort({end_time:String})');
      params['end_time'] = queryParams.end_time;
    }

    // Optional filters
    if (queryParams.status && queryParams.status.length > 0) {
      // Handle array of statuses with IN clause
      conditions.push('status IN ({statuses:Array(String)})');
      params['statuses'] = queryParams.status;
    }

    if (queryParams.user_id) {
      conditions.push('user_id = {user_id:String}');
      params['user_id'] = queryParams.user_id;
    }

    if (queryParams.session_id) {
      conditions.push('session_id = {session_id:UUID}');
      params['session_id'] = queryParams.session_id;
    }

    if (queryParams.environment) {
      conditions.push('environment = {environment:String}');
      params['environment'] = queryParams.environment;
    }

    if (queryParams.has_error) {
      conditions.push("status = 'error'");
    }

    if (queryParams.search) {
      // Search in trace name, user_id, and cast session_id to string for partial matching
      conditions.push('(name ILIKE {search:String} OR user_id ILIKE {search:String} OR toString(session_id) ILIKE {search:String})');
      params['search'] = `%${queryParams.search}%`;
    }

    if (queryParams.min_duration_ms !== undefined) {
      conditions.push('duration_ms >= {min_duration:Float64}');
      params['min_duration'] = queryParams.min_duration_ms;
    }

    if (queryParams.max_duration_ms !== undefined) {
      conditions.push('duration_ms <= {max_duration:Float64}');
      params['max_duration'] = queryParams.max_duration_ms;
    }

    const whereClause = conditions.join(' AND ');
    const orderBy = `${queryParams.sort} ${queryParams.order.toUpperCase()}`;

    // Get total count
    const countSql = `SELECT count() as total FROM traces WHERE ${whereClause}`;
    const countResult = await query<{ total: number }>(countSql, params);
    const total = countResult[0]?.total ?? 0;

    // Get paginated results
    const dataSql = `
      SELECT *
      FROM traces
      WHERE ${whereClause}
      ORDER BY ${orderBy}
      LIMIT {limit:UInt32}
      OFFSET {offset:UInt32}
    `;

    params['limit'] = queryParams.limit;
    params['offset'] = queryParams.offset;

    const results = await query<Record<string, unknown>>(dataSql, params);
    const traces = results.map((r) => this.mapToTrace(r));

    return { traces, total };
  }

  /**
   * Update trace metrics (called when spans are added)
   */
  async updateMetrics(traceId: string, tokens: number, cost: number): Promise<void> {
    const sql = `
      ALTER TABLE traces
      UPDATE 
        total_tokens = total_tokens + {tokens:UInt32},
        total_cost = total_cost + {cost:Decimal64(8)},
        span_count = span_count + 1
      WHERE trace_id = {trace_id:UUID} AND project_id = {project_id:UUID}
    `;

    await query(sql, {
      trace_id: traceId,
      project_id: this.projectId,
      tokens,
      cost,
    });
  }

  /**
   * Complete a trace with final metrics (used by batch ingestion)
   * Uses INSERT instead of UPDATE to avoid ClickHouse async mutation issues
   */
  async completeTrace(
    traceId: string,
    data: {
      total_tokens: number;
      total_cost: number;
      span_count: number;
      end_time: Date | null;
      status: string;
    }
  ): Promise<void> {
    // First, get the existing trace to preserve other fields
    const existing = await this.getById(traceId);
    if (!existing) {
      logger.warn({ traceId }, 'Cannot complete trace: not found');
      return;
    }

    // Calculate duration if we have end_time
    let duration_ms = existing.duration_ms;
    if (data.end_time) {
      duration_ms = data.end_time.getTime() - existing.start_time.getTime();
    }

    // Delete existing trace row
    const deleteSql = `
      ALTER TABLE traces DELETE 
      WHERE trace_id = {trace_id:UUID} AND project_id = {project_id:UUID}
    `;
    await query(deleteSql, { trace_id: traceId, project_id: this.projectId });
    
    // Small delay to ensure delete is processed
    await new Promise(resolve => setTimeout(resolve, 50));

    // Insert updated trace with all final values
    const trace: Record<string, unknown> = {
      trace_id: traceId,
      project_id: this.projectId,
      session_id: existing.session_id,
      user_id: existing.user_id,
      correlation_id: existing.correlation_id,
      name: existing.name,
      status: data.status,
      start_time: toClickHouseDateTime(existing.start_time),
      end_time: data.end_time ? toClickHouseDateTime(data.end_time) : null,
      duration_ms: duration_ms,
      total_tokens: data.total_tokens,
      total_cost: data.total_cost,
      span_count: data.span_count,
      metadata: JSON.stringify(existing.metadata),
      tags: existing.tags,
      environment: existing.environment,
      release: existing.release,
      created_at: toClickHouseDateTime(existing.created_at),
    };

    await insert('traces', [trace]);
    
    logger.debug({ traceId, tokens: data.total_tokens, cost: data.total_cost }, 'Trace completed with metrics');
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




