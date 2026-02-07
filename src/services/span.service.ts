import { v4 as uuidv4 } from 'uuid';
import { insert, query } from '../db/clickhouse.js';
import { 
  CreateSpanInput, 
  UpdateSpanInput, 
  Span,
  SpanWithChildren,
} from '../domain/span.js';
import { logger } from '../lib/logger.js';
import { ApiError } from '../middleware/error.js';
import { calculateCost } from './llm/pricing.service.js';
import { toClickHouseDateTime, fromClickHouseDateTime } from '../lib/datetime.js';

/**
 * Maximum allowed span depth to prevent stack overflow
 */
const MAX_SPAN_DEPTH = 100;

/**
 * Graph node for DAG representation
 */
export interface GraphNode {
  id: string;
  name: string;
  type: string;
  status: string;
  duration_ms: number;
  level: number;
  metadata: Record<string, unknown>;
}

/**
 * Graph edge for DAG representation
 */
export interface GraphEdge {
  source: string;
  target: string;
  type: 'parent' | 'data_flow';
  metadata?: Record<string, unknown>;
}

/**
 * DAG representation of a trace
 */
export interface TraceGraph {
  trace_id: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  root_nodes: string[];
  leaf_nodes: string[];
  execution_order: string[];
  depth: number;
  width: number;
}

/**
 * Span Service - handles span CRUD operations
 */
export class SpanService {
  private projectId: string | null;

  constructor(projectId?: string) {
    this.projectId = projectId ?? null;
  }

  /**
   * Create a new span with depth validation
   */
  async create(traceId: string, input: CreateSpanInput, level: number = 0): Promise<Span> {
    // Validate span depth
    if (level > MAX_SPAN_DEPTH) {
      throw ApiError.badRequest(
        `Span depth exceeds maximum allowed (${MAX_SPAN_DEPTH}). Consider flattening your trace structure.`
      );
    }

    const now = new Date();
    const spanId = input.span_id ?? uuidv4();

    const span: Record<string, unknown> = {
      span_id: spanId,
      trace_id: traceId,
      project_id: this.projectId,  // Required for analytics queries
      parent_span_id: input.parent_span_id ?? null,
      name: input.name,
      type: input.type ?? 'custom',
      status: 'running',
      start_time: input.start_time ? toClickHouseDateTime(input.start_time) : toClickHouseDateTime(now),
      end_time: null,
      duration_ms: 0,
      level,
      input: input.input ? JSON.stringify(input.input) : '',
      output: '',
      input_ref: null,
      output_ref: null,
      
      // LLM fields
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
      
      // Retrieval fields
      retrieval_query: null,
      retrieval_results: '[]',
      vector_db: input.vector_db ?? null,
      collection: input.collection ?? null,
      top_k: input.top_k ?? null,
      cache_hit: null,
      cache_key: null,
      
      // Reranking fields
      reranking_model: input.reranking_model ?? null,
      reranked_results: '[]',
      
      // Embedding fields
      embedding_model: null,
      embedding_dimensions: null,
      
      // Error fields
      error_type: null,
      error_message: null,
      error_stack: null,
      
      // MCP fields (Phase 3.5)
      mcp_server_name: input.mcp_server_name ?? null,
      mcp_server_version: input.mcp_server_version ?? null,
      mcp_transport: input.mcp_transport ?? null,
      mcp_operation: input.mcp_operation ?? null,
      mcp_request_id: input.mcp_request_id ?? null,
      mcp_tool_name: input.mcp_tool_name ?? null,
      mcp_tool_arguments: input.mcp_tool_arguments ? JSON.stringify(input.mcp_tool_arguments) : null,
      mcp_tool_result: null,
      mcp_resource_uri: input.mcp_resource_uri ?? null,
      mcp_resource_mime_type: input.mcp_resource_mime_type ?? null,
      mcp_resource_size_bytes: null,
      mcp_resource_cache_hit: null,
      mcp_prompt_name: input.mcp_prompt_name ?? null,
      mcp_prompt_arguments: input.mcp_prompt_arguments ? JSON.stringify(input.mcp_prompt_arguments) : null,
      mcp_error_code: null,
      
      metadata: JSON.stringify(input.metadata ?? {}),
      created_at: toClickHouseDateTime(now),
    };

    await insert('spans', [span]);

    logger.debug({ spanId, traceId }, 'Span created');

    return this.mapToSpan(span);
  }

  /**
   * Create a span with final values (for batch ingestion from SDK)
   * This avoids the async mutation issue with ClickHouse ALTER TABLE UPDATE
   */
  async createComplete(
    traceId: string,
    data: {
      span_id: string;
      parent_span_id?: string | null;
      name: string;
      type?: string;
      status?: string;
      start_time?: string;
      end_time?: string | null;
      input?: unknown;
      output?: unknown;
      metadata?: Record<string, unknown>;
      model?: string;
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      cost?: number;
      error?: { type: string; message: string; stacktrace?: string };
      // MCP fields (from SDK metadata when type is mcp_tool, mcp_resource, mcp_prompt)
      mcp_server_name?: string | null;
      mcp_server_version?: string | null;
      mcp_tool_name?: string | null;
      mcp_resource_uri?: string | null;
      mcp_prompt_name?: string | null;
    },
    level: number = 0
  ): Promise<Span> {
    // Validate span depth
    if (level > MAX_SPAN_DEPTH) {
      throw ApiError.badRequest(
        `Span depth exceeds maximum allowed (${MAX_SPAN_DEPTH}). Consider flattening your trace structure.`
      );
    }

    const now = new Date();
    const startTime = data.start_time ? new Date(data.start_time) : now;
    const endTime = data.end_time ? new Date(data.end_time) : null;
    const durationMs = endTime ? endTime.getTime() - startTime.getTime() : 0;

    const span: Record<string, unknown> = {
      span_id: data.span_id,
      trace_id: traceId,
      project_id: this.projectId,  // Required for analytics queries
      parent_span_id: data.parent_span_id ?? null,
      name: data.name,
      type: data.type ?? 'custom',
      status: data.status ?? 'success',
      start_time: toClickHouseDateTime(startTime),
      end_time: endTime ? toClickHouseDateTime(endTime) : toClickHouseDateTime(now),
      duration_ms: durationMs > 0 ? durationMs : 0,
      level,
      input: data.input ? JSON.stringify(data.input) : '',
      output: data.output ? (typeof data.output === 'string' ? data.output : JSON.stringify(data.output)) : '',
      input_ref: null,
      output_ref: null,
      
      // LLM fields
      model: data.model ?? null,
      provider: null,
      prompt_tokens: data.prompt_tokens ?? 0,
      completion_tokens: data.completion_tokens ?? 0,
      total_tokens: data.total_tokens ?? (data.prompt_tokens ?? 0) + (data.completion_tokens ?? 0),
      cost: data.cost ?? 0,
      temperature: null,
      max_tokens: null,
      top_p: null,
      tool_calls: '[]',
      
      // Retrieval fields
      retrieval_query: null,
      retrieval_results: '[]',
      vector_db: null,
      collection: null,
      top_k: null,
      cache_hit: null,
      cache_key: null,
      
      // Reranking fields
      reranking_model: null,
      reranked_results: '[]',
      
      // Embedding fields
      embedding_model: null,
      embedding_dimensions: null,
      
      // Error fields
      error_type: data.error?.type ?? null,
      error_message: data.error?.message ?? null,
      error_stack: data.error?.stacktrace ?? null,
      
      // MCP fields (from batch ingest when SDK sends type mcp_* and metadata mcp.server.name etc.)
      mcp_server_name: data.mcp_server_name ?? null,
      mcp_server_version: data.mcp_server_version ?? null,
      mcp_transport: null,
      mcp_operation: null,
      mcp_request_id: null,
      mcp_tool_name: data.mcp_tool_name ?? null,
      mcp_tool_arguments: null,
      mcp_tool_result: null,
      mcp_resource_uri: data.mcp_resource_uri ?? null,
      mcp_resource_mime_type: null,
      mcp_resource_size_bytes: null,
      mcp_resource_cache_hit: null,
      mcp_prompt_name: data.mcp_prompt_name ?? null,
      mcp_prompt_arguments: null,
      mcp_error_code: null,

      metadata: JSON.stringify(data.metadata ?? {}),
      created_at: toClickHouseDateTime(now),
    };

    await insert('spans', [span]);

    logger.debug({ spanId: data.span_id, traceId, status: data.status, level }, 'Span created (complete)');

    return this.mapToSpan(span);
  }

  /**
   * Update an existing span (complete it)
   * Automatically calculates cost if tokens are provided but cost is not
   */
  async update(spanId: string, traceId: string, input: UpdateSpanInput): Promise<{ tokens: number; cost: number }> {
    const setClauses: string[] = [];
    const params: Record<string, unknown> = { span_id: spanId, trace_id: traceId };

    let totalTokens = 0;
    let totalCost = 0;
    let promptTokens = 0;
    let completionTokens = 0;

    if (input.status) {
      setClauses.push('status = {status:String}');
      params['status'] = input.status;
    }

    if (input.end_time) {
      // Use String type and let ClickHouse parse the ISO format
      setClauses.push('end_time = parseDateTimeBestEffort({end_time:String})');
      params['end_time'] = input.end_time;
      setClauses.push('duration_ms = dateDiff(\'millisecond\', start_time, parseDateTimeBestEffort({end_time:String}))');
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
      promptTokens = input.prompt_tokens;
      totalTokens += input.prompt_tokens;
    }

    if (input.completion_tokens !== undefined) {
      setClauses.push('completion_tokens = {completion_tokens:UInt32}');
      params['completion_tokens'] = input.completion_tokens;
      completionTokens = input.completion_tokens;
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

    // Cost calculation: if cost not provided but tokens are, auto-calculate
    if (input.cost !== undefined) {
      setClauses.push('cost = {cost:Decimal64(8)}');
      params['cost'] = input.cost;
      totalCost = input.cost;
    } else if (promptTokens > 0 || completionTokens > 0) {
      // Try to auto-calculate cost if we have a model
      // First, get the span to find the model
      const existingSpan = await this.getById(spanId, traceId);
      if (existingSpan?.model) {
        try {
          const costBreakdown = calculateCost(
            existingSpan.model,
            promptTokens,
            completionTokens
          );
          totalCost = costBreakdown.total_cost;
          setClauses.push('cost = {cost:Decimal64(8)}');
          params['cost'] = totalCost;
          logger.debug({ spanId, model: existingSpan.model, cost: totalCost }, 'Auto-calculated span cost');
        } catch (error) {
          logger.warn({ error, spanId, model: existingSpan.model }, 'Failed to auto-calculate cost');
        }
      }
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

    // Vector DB fields
    if (input.vector_db) {
      setClauses.push('vector_db = {vector_db:String}');
      params['vector_db'] = input.vector_db;
    }

    if (input.collection) {
      setClauses.push('collection = {collection:String}');
      params['collection'] = input.collection;
    }

    if (input.top_k !== undefined) {
      setClauses.push('top_k = {top_k:UInt16}');
      params['top_k'] = input.top_k;
    }

    // Cache tracking
    if (input.cache_hit !== undefined) {
      setClauses.push('cache_hit = {cache_hit:Bool}');
      params['cache_hit'] = input.cache_hit;
    }

    if (input.cache_key) {
      setClauses.push('cache_key = {cache_key:String}');
      params['cache_key'] = input.cache_key;
    }

    // Reranking fields
    if (input.reranking_model) {
      setClauses.push('reranking_model = {reranking_model:String}');
      params['reranking_model'] = input.reranking_model;
    }

    if (input.reranked_results) {
      setClauses.push('reranked_results = {reranked_results:String}');
      params['reranked_results'] = JSON.stringify(input.reranked_results);
    }

    // Embedding fields
    if (input.embedding_model) {
      setClauses.push('embedding_model = {embedding_model:String}');
      params['embedding_model'] = input.embedding_model;
    }

    if (input.embedding_dimensions !== undefined) {
      setClauses.push('embedding_dimensions = {embedding_dimensions:UInt16}');
      params['embedding_dimensions'] = input.embedding_dimensions;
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

    // MCP-specific update fields (Phase 3.5)
    if (input.mcp_tool_result !== undefined) {
      setClauses.push('mcp_tool_result = {mcp_tool_result:String}');
      params['mcp_tool_result'] = typeof input.mcp_tool_result === 'string' 
        ? input.mcp_tool_result 
        : JSON.stringify(input.mcp_tool_result);
    }

    if (input.mcp_resource_size_bytes !== undefined) {
      setClauses.push('mcp_resource_size_bytes = {mcp_resource_size_bytes:UInt64}');
      params['mcp_resource_size_bytes'] = input.mcp_resource_size_bytes;
    }

    if (input.mcp_resource_cache_hit !== undefined) {
      setClauses.push('mcp_resource_cache_hit = {mcp_resource_cache_hit:Bool}');
      params['mcp_resource_cache_hit'] = input.mcp_resource_cache_hit;
    }

    if (input.mcp_error_code !== undefined) {
      setClauses.push('mcp_error_code = {mcp_error_code:String}');
      params['mcp_error_code'] = input.mcp_error_code;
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
   * Generate DAG graph representation of a trace
   */
  async generateGraph(traceId: string): Promise<TraceGraph> {
    const spans = await this.getByTraceId(traceId);
    
    if (spans.length === 0) {
      throw ApiError.notFound(`No spans found for trace ${traceId}`);
    }

    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const rootNodes: string[] = [];
    const leafNodes: string[] = [];
    const childrenMap = new Map<string, string[]>();

    // Build nodes and collect parent-child relationships
    for (const span of spans) {
      nodes.push({
        id: span.span_id,
        name: span.name,
        type: span.type,
        status: span.status,
        duration_ms: span.duration_ms,
        level: span.level,
        metadata: {
          model: span.model,
          provider: span.provider,
          total_tokens: span.total_tokens,
          cost: span.cost,
        },
      });

      // Track parent-child relationships
      if (span.parent_span_id) {
        edges.push({
          source: span.parent_span_id,
          target: span.span_id,
          type: 'parent',
        });

        const children = childrenMap.get(span.parent_span_id) ?? [];
        children.push(span.span_id);
        childrenMap.set(span.parent_span_id, children);
      } else {
        rootNodes.push(span.span_id);
      }
    }

    // Find leaf nodes (no children)
    for (const span of spans) {
      if (!childrenMap.has(span.span_id)) {
        leafNodes.push(span.span_id);
      }
    }

    // Calculate execution order (topological sort)
    const executionOrder = this.topologicalSort(spans);

    // Calculate graph dimensions
    const depth = Math.max(...spans.map(s => s.level)) + 1;
    const width = this.calculateGraphWidth(spans);

    return {
      trace_id: traceId,
      nodes,
      edges,
      root_nodes: rootNodes,
      leaf_nodes: leafNodes,
      execution_order: executionOrder,
      depth,
      width,
    };
  }

  /**
   * Topological sort of spans based on start time and dependencies
   */
  private topologicalSort(spans: Span[]): string[] {
    const visited = new Set<string>();
    const result: string[] = [];
    const spanMap = new Map(spans.map(s => [s.span_id, s]));

    const visit = (spanId: string) => {
      if (visited.has(spanId)) return;
      visited.add(spanId);

      const span = spanMap.get(spanId);
      if (span?.parent_span_id && spanMap.has(span.parent_span_id)) {
        visit(span.parent_span_id);
      }

      result.push(spanId);
    };

    // Sort by start time first, then do topological sort
    const sortedSpans = [...spans].sort((a, b) => 
      a.start_time.getTime() - b.start_time.getTime()
    );

    for (const span of sortedSpans) {
      visit(span.span_id);
    }

    return result;
  }

  /**
   * Calculate maximum width (concurrent spans) at any level
   */
  private calculateGraphWidth(spans: Span[]): number {
    const levelCounts = new Map<number, number>();
    
    for (const span of spans) {
      const count = levelCounts.get(span.level) ?? 0;
      levelCounts.set(span.level, count + 1);
    }

    return Math.max(...levelCounts.values(), 0);
  }

  /**
   * Get span count by trace (optimized query for large traces)
   */
  async getSpanCount(traceId: string): Promise<number> {
    const sql = `
      SELECT count() as count
      FROM spans
      WHERE trace_id = {trace_id:UUID}
    `;

    const results = await query<{ count: number }>(sql, { trace_id: traceId });
    return results[0]?.count ?? 0;
  }

  /**
   * Get span statistics for a trace
   */
  async getSpanStats(traceId: string): Promise<{
    total_spans: number;
    max_depth: number;
    llm_spans: number;
    tool_spans: number;
    retrieval_spans: number;
    error_spans: number;
    total_duration_ms: number;
    total_tokens: number;
    total_cost: number;
  }> {
    const sql = `
      SELECT 
        count() as total_spans,
        max(level) as max_depth,
        countIf(type = 'llm') as llm_spans,
        countIf(type = 'tool') as tool_spans,
        countIf(type = 'retrieval') as retrieval_spans,
        countIf(status = 'error') as error_spans,
        sum(duration_ms) as total_duration_ms,
        sum(total_tokens) as total_tokens,
        sum(cost) as total_cost
      FROM spans
      WHERE trace_id = {trace_id:UUID}
    `;

    const results = await query<{
      total_spans: number;
      max_depth: number;
      llm_spans: number;
      tool_spans: number;
      retrieval_spans: number;
      error_spans: number;
      total_duration_ms: number;
      total_tokens: number;
      total_cost: number;
    }>(sql, { trace_id: traceId });

    const r = results[0];
    return {
      total_spans: Number(r?.total_spans ?? 0),
      max_depth: Number(r?.max_depth ?? 0),
      llm_spans: Number(r?.llm_spans ?? 0),
      tool_spans: Number(r?.tool_spans ?? 0),
      retrieval_spans: Number(r?.retrieval_spans ?? 0),
      error_spans: Number(r?.error_spans ?? 0),
      total_duration_ms: Number(r?.total_duration_ms ?? 0),
      total_tokens: Number(r?.total_tokens ?? 0),
      total_cost: Number(r?.total_cost ?? 0),
    };
  }

  /**
   * Get paginated spans for large traces
   */
  async getByTraceIdPaginated(
    traceId: string, 
    limit: number = 100, 
    offset: number = 0
  ): Promise<{ spans: Span[]; total: number }> {
    const countSql = `
      SELECT count() as count
      FROM spans
      WHERE trace_id = {trace_id:UUID}
    `;

    const countResults = await query<{ count: number }>(countSql, { trace_id: traceId });
    const total = countResults[0]?.count ?? 0;

    const sql = `
      SELECT *
      FROM spans
      WHERE trace_id = {trace_id:UUID}
      ORDER BY start_time ASC
      LIMIT {limit:UInt32} OFFSET {offset:UInt32}
    `;

    const results = await query<Record<string, unknown>>(sql, { 
      trace_id: traceId,
      limit,
      offset,
    });

    return {
      spans: results.map((r) => this.mapToSpan(r)),
      total,
    };
  }

  /**
   * Get spans by parent (for lazy loading)
   */
  async getChildSpans(traceId: string, parentSpanId: string): Promise<Span[]> {
    const sql = `
      SELECT *
      FROM spans
      WHERE trace_id = {trace_id:UUID} AND parent_span_id = {parent_span_id:UUID}
      ORDER BY start_time ASC
    `;

    const results = await query<Record<string, unknown>>(sql, { 
      trace_id: traceId,
      parent_span_id: parentSpanId,
    });

    return results.map((r) => this.mapToSpan(r));
  }

  /**
   * Validate span hierarchy (check for cycles)
   */
  async validateHierarchy(traceId: string): Promise<{ valid: boolean; errors: string[] }> {
    const spans = await this.getByTraceId(traceId);
    const errors: string[] = [];
    const spanIds = new Set(spans.map(s => s.span_id));

    for (const span of spans) {
      // Check if parent exists
      if (span.parent_span_id && !spanIds.has(span.parent_span_id)) {
        errors.push(`Span ${span.span_id} references non-existent parent ${span.parent_span_id}`);
      }

      // Check for depth violations
      if (span.level > MAX_SPAN_DEPTH) {
        errors.push(`Span ${span.span_id} exceeds maximum depth of ${MAX_SPAN_DEPTH}`);
      }
    }

    // Check for cycles
    const cycleCheck = this.detectCycles(spans);
    if (cycleCheck.hasCycle) {
      errors.push(`Cycle detected in span hierarchy: ${cycleCheck.cycle.join(' -> ')}`);
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  /**
   * Detect cycles in span hierarchy
   */
  private detectCycles(spans: Span[]): { hasCycle: boolean; cycle: string[] } {
    const spanMap = new Map(spans.map(s => [s.span_id, s]));
    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    const path: string[] = [];

    const hasCycle = (spanId: string): boolean => {
      visited.add(spanId);
      recursionStack.add(spanId);
      path.push(spanId);

      const span = spanMap.get(spanId);
      if (span?.parent_span_id) {
        if (!visited.has(span.parent_span_id)) {
          if (hasCycle(span.parent_span_id)) {
            return true;
          }
        } else if (recursionStack.has(span.parent_span_id)) {
          path.push(span.parent_span_id);
          return true;
        }
      }

      recursionStack.delete(spanId);
      path.pop();
      return false;
    };

    for (const span of spans) {
      if (!visited.has(span.span_id)) {
        if (hasCycle(span.span_id)) {
          return { hasCycle: true, cycle: path };
        }
      }
    }

    return { hasCycle: false, cycle: [] };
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
      start_time: fromClickHouseDateTime(String(row['start_time'])),
      end_time: row['end_time'] ? fromClickHouseDateTime(String(row['end_time'])) : null,
      duration_ms: Number(row['duration_ms']),
      level: Number(row['level']),
      input: String(row['input'] ?? ''),
      output: String(row['output'] ?? ''),
      input_ref: row['input_ref'] ? String(row['input_ref']) : null,
      output_ref: row['output_ref'] ? String(row['output_ref']) : null,
      
      // LLM fields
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
      
      // Retrieval fields
      retrieval_query: row['retrieval_query'] ? String(row['retrieval_query']) : null,
      retrieval_results: typeof row['retrieval_results'] === 'string' ? JSON.parse(row['retrieval_results']) : [],
      vector_db: row['vector_db'] ? String(row['vector_db']) : null,
      collection: row['collection'] ? String(row['collection']) : null,
      top_k: row['top_k'] !== null && row['top_k'] !== undefined ? Number(row['top_k']) : null,
      cache_hit: row['cache_hit'] !== null && row['cache_hit'] !== undefined ? Boolean(row['cache_hit']) : null,
      cache_key: row['cache_key'] ? String(row['cache_key']) : null,
      
      // Reranking fields
      reranking_model: row['reranking_model'] ? String(row['reranking_model']) : null,
      reranked_results: typeof row['reranked_results'] === 'string' ? JSON.parse(row['reranked_results']) : [],
      
      // Embedding fields
      embedding_model: row['embedding_model'] ? String(row['embedding_model']) : null,
      embedding_dimensions: row['embedding_dimensions'] !== null && row['embedding_dimensions'] !== undefined 
        ? Number(row['embedding_dimensions']) 
        : null,
      
      // Error fields
      error_type: row['error_type'] ? String(row['error_type']) : null,
      error_message: row['error_message'] ? String(row['error_message']) : null,
      error_stack: row['error_stack'] ? String(row['error_stack']) : null,
      
      // MCP fields (Phase 3.5)
      mcp_server_name: row['mcp_server_name'] ? String(row['mcp_server_name']) : null,
      mcp_server_version: row['mcp_server_version'] ? String(row['mcp_server_version']) : null,
      mcp_transport: row['mcp_transport'] ? String(row['mcp_transport']) as Span['mcp_transport'] : null,
      mcp_operation: row['mcp_operation'] ? String(row['mcp_operation']) : null,
      mcp_request_id: row['mcp_request_id'] ? String(row['mcp_request_id']) : null,
      mcp_tool_name: row['mcp_tool_name'] ? String(row['mcp_tool_name']) : null,
      mcp_tool_arguments: row['mcp_tool_arguments'] ? String(row['mcp_tool_arguments']) : null,
      mcp_tool_result: row['mcp_tool_result'] ? String(row['mcp_tool_result']) : null,
      mcp_resource_uri: row['mcp_resource_uri'] ? String(row['mcp_resource_uri']) : null,
      mcp_resource_mime_type: row['mcp_resource_mime_type'] ? String(row['mcp_resource_mime_type']) : null,
      mcp_resource_size_bytes: row['mcp_resource_size_bytes'] !== null && row['mcp_resource_size_bytes'] !== undefined 
        ? Number(row['mcp_resource_size_bytes']) 
        : null,
      mcp_resource_cache_hit: row['mcp_resource_cache_hit'] !== null && row['mcp_resource_cache_hit'] !== undefined 
        ? Boolean(row['mcp_resource_cache_hit']) 
        : null,
      mcp_prompt_name: row['mcp_prompt_name'] ? String(row['mcp_prompt_name']) : null,
      mcp_prompt_arguments: row['mcp_prompt_arguments'] ? String(row['mcp_prompt_arguments']) : null,
      mcp_error_code: row['mcp_error_code'] ? String(row['mcp_error_code']) : null,
      
      metadata: typeof row['metadata'] === 'string' ? JSON.parse(row['metadata']) : {},
      created_at: fromClickHouseDateTime(String(row['created_at'])),
    };
  }
}


