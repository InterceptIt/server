import { SpanService } from './span.service.js';
import { logger } from '../lib/logger.js';

/**
 * Graph node representing a span in the DAG
 */
export interface GraphNode {
  id: string;
  spanId: string;
  name: string;
  type: string;
  status: string;
  durationMs: number | null;
  level: number;
  metadata: {
    model?: string;
    provider?: string;
    tokens?: number;
    cost?: number;
    toolName?: string;
    documentsRetrieved?: number;
  };
}

/**
 * Graph edge representing data flow between spans
 */
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: 'parent_child' | 'data_flow' | 'sequential';
  metadata: {
    dataType?: string;
    label?: string;
  };
}

/**
 * Complete graph representation of a trace
 */
export interface TraceGraph {
  traceId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: {
    nodeCount: number;
    edgeCount: number;
    maxDepth: number;
    criticalPath: string[];
    totalDurationMs: number;
  };
  executionOrder: string[]; // Topologically sorted node IDs
}

/**
 * Raw span data from database
 */
interface SpanRow {
  span_id: string;
  parent_span_id: string | null;
  name: string;
  type: string;
  status: string;
  duration_ms: number | null;
  level: number;
  llm_model?: string;
  llm_provider?: string;
  llm_total_tokens?: number;
  llm_cost?: number;
  tool_name?: string;
  retrieval_documents_retrieved?: number;
  start_time: string | Date;
  end_time?: string | Date | null;
}

/**
 * Graph generation service
 */
export class GraphService {
  private spanService: SpanService;

  constructor(projectId?: string) {
    this.spanService = new SpanService(projectId);
  }

  /**
   * Generate a complete graph for a trace
   */
  async generateGraph(traceId: string): Promise<TraceGraph> {
    // Get all spans for the trace
    const spans = await this.spanService.getByTraceId(traceId);

    if (spans.length === 0) {
      return {
        traceId,
        nodes: [],
        edges: [],
        stats: {
          nodeCount: 0,
          edgeCount: 0,
          maxDepth: 0,
          criticalPath: [],
          totalDurationMs: 0,
        },
        executionOrder: [],
      };
    }

    // Build nodes
    const nodes = this.buildNodes(spans);
    
    // Build edges
    const edges = this.buildEdges(spans);
    
    // Calculate execution order (topological sort)
    const executionOrder = this.topologicalSort(nodes, edges);
    
    // Find critical path
    const criticalPath = this.findCriticalPath(nodes, edges);
    
    // Calculate stats
    const maxDepth = Math.max(...spans.map(s => s.level), 0);
    const totalDurationMs = spans
      .filter(s => s.duration_ms !== null)
      .reduce((sum, s) => sum + (s.duration_ms ?? 0), 0);

    const graph: TraceGraph = {
      traceId,
      nodes,
      edges,
      stats: {
        nodeCount: nodes.length,
        edgeCount: edges.length,
        maxDepth,
        criticalPath,
        totalDurationMs,
      },
      executionOrder,
    };

    logger.debug(
      { traceId, nodes: nodes.length, edges: edges.length },
      'Generated trace graph'
    );

    return graph;
  }

  /**
   * Build graph nodes from spans
   */
  private buildNodes(spans: SpanRow[]): GraphNode[] {
    return spans.map(span => ({
      id: span.span_id,
      spanId: span.span_id,
      name: span.name,
      type: span.type,
      status: span.status,
      durationMs: span.duration_ms,
      level: span.level,
      metadata: {
        model: span.llm_model,
        provider: span.llm_provider,
        tokens: span.llm_total_tokens,
        cost: span.llm_cost,
        toolName: span.tool_name,
        documentsRetrieved: span.retrieval_documents_retrieved,
      },
    }));
  }

  /**
   * Build graph edges from parent-child relationships
   */
  private buildEdges(spans: SpanRow[]): GraphEdge[] {
    const edges: GraphEdge[] = [];
    const spanMap = new Map(spans.map(s => [s.span_id, s]));

    // Parent-child edges
    for (const span of spans) {
      if (span.parent_span_id) {
        edges.push({
          id: `edge_${span.parent_span_id}_${span.span_id}`,
          source: span.parent_span_id,
          target: span.span_id,
          type: 'parent_child',
          metadata: {
            label: 'calls',
          },
        });
      }
    }

    // Sequential edges (siblings executed in order)
    const siblingGroups = this.groupSiblings(spans);
    for (const siblings of siblingGroups.values()) {
      // Sort by start time
      siblings.sort((a, b) => 
        new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
      );
      
      for (let i = 0; i < siblings.length - 1; i++) {
        const current = siblings[i]!;
        const next = siblings[i + 1]!;
        
        edges.push({
          id: `seq_${current.span_id}_${next.span_id}`,
          source: current.span_id,
          target: next.span_id,
          type: 'sequential',
          metadata: {
            label: 'then',
          },
        });
      }
    }

    return edges;
  }

  /**
   * Group spans by parent (siblings)
   */
  private groupSiblings(spans: SpanRow[]): Map<string | null, SpanRow[]> {
    const groups = new Map<string | null, SpanRow[]>();
    
    for (const span of spans) {
      const parentId = span.parent_span_id;
      if (!groups.has(parentId)) {
        groups.set(parentId, []);
      }
      groups.get(parentId)!.push(span);
    }
    
    return groups;
  }

  /**
   * Topological sort using Kahn's algorithm
   */
  private topologicalSort(nodes: GraphNode[], edges: GraphEdge[]): string[] {
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();
    
    // Initialize
    for (const node of nodes) {
      inDegree.set(node.id, 0);
      adjacency.set(node.id, []);
    }
    
    // Build adjacency and in-degree
    for (const edge of edges) {
      if (edge.type === 'parent_child') {
        adjacency.get(edge.source)?.push(edge.target);
        inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
      }
    }
    
    // Find nodes with no incoming edges
    const queue: string[] = [];
    for (const [nodeId, degree] of inDegree) {
      if (degree === 0) {
        queue.push(nodeId);
      }
    }
    
    // Process queue
    const result: string[] = [];
    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      result.push(nodeId);
      
      for (const neighbor of adjacency.get(nodeId) ?? []) {
        const newDegree = (inDegree.get(neighbor) ?? 1) - 1;
        inDegree.set(neighbor, newDegree);
        
        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }
    
    return result;
  }

  /**
   * Find critical path (longest execution path)
   */
  private findCriticalPath(nodes: GraphNode[], edges: GraphEdge[]): string[] {
    const nodeMap = new Map(nodes.map(n => [n.id, n]));
    const adjacency = new Map<string, string[]>();
    const reverseAdj = new Map<string, string[]>();
    
    // Initialize
    for (const node of nodes) {
      adjacency.set(node.id, []);
      reverseAdj.set(node.id, []);
    }
    
    // Build adjacency (parent_child edges only)
    for (const edge of edges) {
      if (edge.type === 'parent_child') {
        adjacency.get(edge.source)?.push(edge.target);
        reverseAdj.get(edge.target)?.push(edge.source);
      }
    }
    
    // Find root nodes (no parents)
    const roots = nodes.filter(n => 
      (reverseAdj.get(n.id)?.length ?? 0) === 0
    );
    
    if (roots.length === 0) {
      return [];
    }
    
    // Dynamic programming for longest path
    const distances = new Map<string, number>();
    const predecessors = new Map<string, string | null>();
    
    // Initialize distances
    for (const node of nodes) {
      distances.set(node.id, 0);
      predecessors.set(node.id, null);
    }
    
    // Process in topological order
    const order = this.topologicalSort(nodes, edges);
    
    for (const nodeId of order) {
      const node = nodeMap.get(nodeId)!;
      const nodeDuration = node.durationMs ?? 0;
      
      for (const neighbor of adjacency.get(nodeId) ?? []) {
        const neighborNode = nodeMap.get(neighbor)!;
        const neighborDuration = neighborNode.durationMs ?? 0;
        
        const newDistance = (distances.get(nodeId) ?? 0) + nodeDuration;
        
        if (newDistance > (distances.get(neighbor) ?? 0)) {
          distances.set(neighbor, newDistance);
          predecessors.set(neighbor, nodeId);
        }
      }
    }
    
    // Find end node with maximum distance
    let maxDistance = 0;
    let endNode: string | null = null;
    
    for (const [nodeId, distance] of distances) {
      const node = nodeMap.get(nodeId)!;
      const totalDistance = distance + (node.durationMs ?? 0);
      
      if (totalDistance > maxDistance) {
        maxDistance = totalDistance;
        endNode = nodeId;
      }
    }
    
    // Reconstruct path
    const path: string[] = [];
    let current = endNode;
    
    while (current !== null) {
      path.unshift(current);
      current = predecessors.get(current) ?? null;
    }
    
    return path;
  }

  /**
   * Get graph in DOT format (for Graphviz)
   */
  toDotFormat(graph: TraceGraph): string {
    const lines: string[] = ['digraph trace {'];
    lines.push('  rankdir=TB;');
    lines.push('  node [shape=box, style=rounded];');
    lines.push('');
    
    // Nodes
    for (const node of graph.nodes) {
      const label = `${node.name}\\n${node.type}\\n${node.durationMs ?? '?'}ms`;
      const color = this.getNodeColor(node.status);
      lines.push(`  "${node.id}" [label="${label}", fillcolor="${color}", style="filled,rounded"];`);
    }
    
    lines.push('');
    
    // Edges
    for (const edge of graph.edges) {
      const style = edge.type === 'sequential' ? 'dashed' : 'solid';
      lines.push(`  "${edge.source}" -> "${edge.target}" [style=${style}];`);
    }
    
    lines.push('}');
    return lines.join('\n');
  }

  /**
   * Get color for node based on status
   */
  private getNodeColor(status: string): string {
    switch (status) {
      case 'success':
        return '#90EE90'; // Light green
      case 'error':
        return '#FFB6C1'; // Light red
      case 'running':
        return '#87CEEB'; // Light blue
      default:
        return '#D3D3D3'; // Light gray
    }
  }

  /**
   * Get graph in Mermaid format
   */
  toMermaidFormat(graph: TraceGraph): string {
    const lines: string[] = ['flowchart TD'];
    
    // Nodes
    for (const node of graph.nodes) {
      const label = `${node.name}<br/>${node.durationMs ?? '?'}ms`;
      lines.push(`  ${node.id}[${label}]`);
    }
    
    // Edges
    for (const edge of graph.edges) {
      const arrow = edge.type === 'sequential' ? '-..->' : '-->';
      lines.push(`  ${edge.source} ${arrow} ${edge.target}`);
    }
    
    return lines.join('\n');
  }
}

