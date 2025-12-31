import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../db/clickhouse.js';
import { 
  CreateSpanInput, 
  UpdateSpanInput, 
  Span,
  SpanWithChildren,
} from '../domain/span.js';
import { logger } from '../lib/logger.js';

/**
 * Span Service - handles span CRUD operations
 */
export class SpanService {
  /**
   * Create a new span
   */
  async create(traceId: string, input: CreateSpanInput, level: number = 0): Promise<Span> {
    const now = new Date();
    const spanId = input.span_id ?? uuidv4();

    const span: Record<string, unknown> = {
      span_id: spanId,
      trace_id: traceId,
      parent_span_id: input.parent_span_id ?? null,
      name: input.name,
      type: input.type ?? 'custom',
      status: 'running',
      start_time: input.start_time ?? now.toISOString(),
      end_time: null,
      duration_ms: 0,
      level,
      input: input.input ? JSON.stringify(input.input) : '',
      output: '',
      input_ref: null,
      output_ref: null,
      model: input.model ?? null,
      provider: input.provider ?? null,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost: 0,
      temperature: input.temperature ?? null,
      max_tokens: input.max_tokens ?? null,
      top_p: input.top_p ?? null,
      tool_calls: '[]',
      retrieval_query: null,
      retrieval_results: '[]',
      error_type: null,
      error_message: null,
      error_stack: null,
      metadata: JSON.stringify(input.metadata ?? {}),
      created_at: now.toISOString(),
    };

    await insert('spans', [span]);

    logger.debug({ spanId, traceId }, 'Span created');

    return this.mapToSpan(span);
  }

  /**
   * Update an existing span (complete it)
   */
  async update(spanId: string, traceId: string, input: UpdateSpanInput): Promise<{ tokens: number; cost: number }> {
    const setClauses: string[] = [];
    const params: Record<string, unknown> = { span_id: spanId, trace_id: traceId };

    let totalTokens = 0;
    let totalCost = 0;

    if (input.status) {
      setClauses.push('status = {status:String}');
      params['status'] = input.status;
    }

    if (input.end_time) {
      setClauses.push('end_time = {end_time:DateTime64(9)}');
      params['end_time'] = input.end_time;
      setClauses.push('duration_ms = dateDiff(\'millisecond\', start_time, {end_time:DateTime64(9)})');
    }

    if (input.output !== undefined) {
      const outputStr = typeof input.output === 'string' ? input.output : JSON.stringify(input.output);
      setClauses.push('output = {output:String}');
      params['output'] = outputStr;
    }

    // LLM-specific fields
    if (input.prompt_tokens !== undefined) {
      setClauses.push('prompt_tokens = {prompt_tokens:UInt32}');
      params['prompt_tokens'] = input.prompt_tokens;
      totalTokens += input.prompt_tokens;
    }

    if (input.completion_tokens !== undefined) {
      setClauses.push('completion_tokens = {completion_tokens:UInt32}');
      params['completion_tokens'] = input.completion_tokens;
      totalTokens += input.completion_tokens;
    }

    if (input.total_tokens !== undefined) {
      setClauses.push('total_tokens = {total_tokens:UInt32}');
      params['total_tokens'] = input.total_tokens;
      totalTokens = input.total_tokens; // Override if explicitly set
    } else if (totalTokens > 0) {
      setClauses.push('total_tokens = {total_tokens:UInt32}');
      params['total_tokens'] = totalTokens;
    }

    if (input.cost !== undefined) {
      setClauses.push('cost = {cost:Decimal64(8)}');
      params['cost'] = input.cost;
      totalCost = input.cost;
    }

    // Tool calls
    if (input.tool_calls) {
      setClauses.push('tool_calls = {tool_calls:String}');
      params['tool_calls'] = JSON.stringify(input.tool_calls);
    }

    // Retrieval results
    if (input.retrieval_query) {
      setClauses.push('retrieval_query = {retrieval_query:String}');
      params['retrieval_query'] = input.retrieval_query;
    }

    if (input.retrieval_results) {
      setClauses.push('retrieval_results = {retrieval_results:String}');
      params['retrieval_results'] = JSON.stringify(input.retrieval_results);
    }

    // Error information
    if (input.error) {
      setClauses.push('error_type = {error_type:String}');
      setClauses.push('error_message = {error_message:String}');
      params['error_type'] = input.error.type;
      params['error_message'] = input.error.message;
      
      if (input.error.stack) {
        setClauses.push('error_stack = {error_stack:String}');
        params['error_stack'] = input.error.stack;
      }
    }

    if (input.metadata) {
      setClauses.push('metadata = {metadata:String}');
      params['metadata'] = JSON.stringify(input.metadata);
    }

    if (setClauses.length === 0) return { tokens: 0, cost: 0 };

    const sql = `
      ALTER TABLE spans
      UPDATE ${setClauses.join(', ')}
      WHERE span_id = {span_id:UUID} AND trace_id = {trace_id:UUID}
    `;

    await query(sql, params);
    logger.debug({ spanId, traceId }, 'Span updated');

    return { tokens: totalTokens, cost: totalCost };
  }

  /**
   * Get span by ID
   */
  async getById(spanId: string, traceId: string): Promise<Span | null> {
    const sql = `
      SELECT *
      FROM spans
      WHERE span_id = {span_id:UUID} AND trace_id = {trace_id:UUID}
      LIMIT 1
    `;

    const results = await query<Record<string, unknown>>(sql, {
      span_id: spanId,
      trace_id: traceId,
    });

    if (results.length === 0) return null;
    return this.mapToSpan(results[0]!);
  }

  /**
   * Get all spans for a trace
   */
  async getByTraceId(traceId: string): Promise<Span[]> {
    const sql = `
      SELECT *
      FROM spans
      WHERE trace_id = {trace_id:UUID}
      ORDER BY start_time ASC
    `;

    const results = await query<Record<string, unknown>>(sql, { trace_id: traceId });
    return results.map((r) => this.mapToSpan(r));
  }

  /**
   * Get spans as a tree structure
   */
  async getTreeByTraceId(traceId: string): Promise<SpanWithChildren[]> {
    const spans = await this.getByTraceId(traceId);
    return this.buildTree(spans);
  }

  /**
   * Calculate span level based on parent
   */
  async getParentLevel(parentSpanId: string, traceId: string): Promise<number> {
    const sql = `
      SELECT level
      FROM spans
      WHERE span_id = {span_id:UUID} AND trace_id = {trace_id:UUID}
      LIMIT 1
    `;

    const results = await query<{ level: number }>(sql, {
      span_id: parentSpanId,
      trace_id: traceId,
    });

    return results[0]?.level ?? -1;
  }

  /**
   * Build tree structure from flat span list
   */
  private buildTree(spans: Span[]): SpanWithChildren[] {
    const spanMap = new Map<string, SpanWithChildren>();
    const roots: SpanWithChildren[] = [];

    // First pass: create map with empty children
    for (const span of spans) {
      spanMap.set(span.span_id, { ...span, children: [] });
    }

    // Second pass: build tree
    for (const span of spans) {
      const node = spanMap.get(span.span_id)!;
      if (span.parent_span_id && spanMap.has(span.parent_span_id)) {
        spanMap.get(span.parent_span_id)!.children.push(node);
      } else {
        roots.push(node);
      }
    }

    return roots;
  }

  /**
   * Map database row to Span object
   */
  private mapToSpan(row: Record<string, unknown>): Span {
    return {
      span_id: String(row['span_id']),
      trace_id: String(row['trace_id']),
      parent_span_id: row['parent_span_id'] ? String(row['parent_span_id']) : null,
      name: String(row['name']),
      type: String(row['type']) as Span['type'],
      status: String(row['status']) as Span['status'],
      start_time: new Date(String(row['start_time'])),
      end_time: row['end_time'] ? new Date(String(row['end_time'])) : null,
      duration_ms: Number(row['duration_ms']),
      level: Number(row['level']),
      input: String(row['input'] ?? ''),
      output: String(row['output'] ?? ''),
      input_ref: row['input_ref'] ? String(row['input_ref']) : null,
      output_ref: row['output_ref'] ? String(row['output_ref']) : null,
      model: row['model'] ? String(row['model']) : null,
      provider: row['provider'] ? String(row['provider']) : null,
      prompt_tokens: Number(row['prompt_tokens']),
      completion_tokens: Number(row['completion_tokens']),
      total_tokens: Number(row['total_tokens']),
      cost: Number(row['cost']),
      temperature: row['temperature'] !== null ? Number(row['temperature']) : null,
      max_tokens: row['max_tokens'] !== null ? Number(row['max_tokens']) : null,
      top_p: row['top_p'] !== null ? Number(row['top_p']) : null,
      tool_calls: typeof row['tool_calls'] === 'string' ? JSON.parse(row['tool_calls']) : [],
      retrieval_query: row['retrieval_query'] ? String(row['retrieval_query']) : null,
      retrieval_results: typeof row['retrieval_results'] === 'string' ? JSON.parse(row['retrieval_results']) : [],
      error_type: row['error_type'] ? String(row['error_type']) : null,
      error_message: row['error_message'] ? String(row['error_message']) : null,
      error_stack: row['error_stack'] ? String(row['error_stack']) : null,
      metadata: typeof row['metadata'] === 'string' ? JSON.parse(row['metadata']) : {},
      created_at: new Date(String(row['created_at'])),
    };
  }
}


