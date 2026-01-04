import { ClickHouseClient } from '@clickhouse/client';
import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';

export interface PromptUsageStats {
  prompt_id: string;
  prompt_name: string;
  total_calls: number;
  total_tokens: number;
  total_cost: number;
  avg_latency_ms: number;
  last_used: string;
}

export interface PromptUsageTrend {
  date: string;
  calls: number;
  tokens: number;
  cost: number;
  avg_latency_ms: number;
}

export interface ModelUsageStats {
  model: string;
  provider: string;
  total_calls: number;
  total_tokens: number;
  total_cost: number;
  avg_latency_ms: number;
}

export interface AnalyticsSummary {
  total_prompts: number;
  total_playground_runs: number;
  total_deployments: number;
  total_cost: number;
  total_tokens: number;
  most_used_prompt: string | null;
  most_expensive_prompt: string | null;
  avg_cost_per_run: number;
}

export class AnalyticsService {
  private client: ClickHouseClient;
  private projectId: string;

  constructor(projectId: string) {
    this.client = getClickHouseClient();
    this.projectId = projectId;
  }

  /**
   * Get usage statistics for all prompts
   */
  async getPromptUsageStats(
    startDate?: Date,
    endDate?: Date,
    limit: number = 50
  ): Promise<PromptUsageStats[]> {
    let query = `
      SELECT
        pr.prompt_id,
        p.name as prompt_name,
        count() as total_calls,
        sum(pr.total_tokens) as total_tokens,
        sum(pr.total_cost) as total_cost,
        avg(pr.total_latency_ms) as avg_latency_ms,
        max(pr.created_at) as last_used
      FROM playground_runs pr
      JOIN prompts p ON pr.prompt_id = p.prompt_id
      WHERE pr.project_id = {projectId: UUID}
    `;

    const params: any = { projectId: this.projectId };

    if (startDate) {
      query += ` AND pr.created_at >= {startDate: DateTime64(3)}`;
      params.startDate = startDate.toISOString();
    }

    if (endDate) {
      query += ` AND pr.created_at <= {endDate: DateTime64(3)}`;
      params.endDate = endDate.toISOString();
    }

    query += `
      GROUP BY pr.prompt_id, p.name
      ORDER BY total_calls DESC
      LIMIT {limit: UInt32}
    `;
    params.limit = limit;

    const result = await this.client.query({
      query,
      query_params: params,
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    return Array.isArray(rows) ? rows as PromptUsageStats[] : [];
  }

  /**
   * Get usage trend over time for a specific prompt
   */
  async getPromptUsageTrend(
    promptId: string,
    days: number = 30
  ): Promise<PromptUsageTrend[]> {
    const query = `
      SELECT
        toDate(created_at) as date,
        count() as calls,
        sum(total_tokens) as tokens,
        sum(total_cost) as cost,
        avg(total_latency_ms) as avg_latency_ms
      FROM playground_runs
      WHERE project_id = {projectId: UUID}
        AND prompt_id = {promptId: UUID}
        AND created_at >= now() - INTERVAL {days: UInt32} DAY
      GROUP BY date
      ORDER BY date ASC
    `;

    const result = await this.client.query({
      query,
      query_params: {
        projectId: this.projectId,
        promptId,
        days,
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    return Array.isArray(rows) ? rows as PromptUsageTrend[] : [];
  }

  /**
   * Get model usage statistics
   */
  async getModelUsageStats(
    startDate?: Date,
    endDate?: Date
  ): Promise<ModelUsageStats[]> {
    let query = `
      SELECT
        arrayJoin(models) as model,
        'unknown' as provider,
        count() as total_calls,
        sum(total_tokens) as total_tokens,
        sum(total_cost) as total_cost,
        avg(total_latency_ms) as avg_latency_ms
      FROM playground_runs
      WHERE project_id = {projectId: UUID}
    `;

    const params: any = { projectId: this.projectId };

    if (startDate) {
      query += ` AND created_at >= {startDate: DateTime64(3)}`;
      params.startDate = startDate.toISOString();
    }

    if (endDate) {
      query += ` AND created_at <= {endDate: DateTime64(3)}`;
      params.endDate = endDate.toISOString();
    }

    query += `
      GROUP BY model
      ORDER BY total_calls DESC
    `;

    const result = await this.client.query({
      query,
      query_params: params,
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    const stats = Array.isArray(rows) ? rows as ModelUsageStats[] : [];

    // Infer provider from model name
    return stats.map(stat => ({
      ...stat,
      provider: this.inferProvider(stat.model),
    }));
  }

  /**
   * Get overall analytics summary
   */
  async getAnalyticsSummary(
    startDate?: Date,
    endDate?: Date
  ): Promise<AnalyticsSummary> {
    // Get total prompts
    const promptsQuery = `
      SELECT count() as total
      FROM prompts
      WHERE project_id = {projectId: UUID}
        AND is_archived = false
    `;

    const promptsResult = await this.client.query({
      query: promptsQuery,
      query_params: { projectId: this.projectId },
      format: 'JSONEachRow',
    });
    const promptsData = await promptsResult.json<any>();
    const totalPrompts = Array.isArray(promptsData) && promptsData.length > 0 
      ? promptsData[0].total 
      : 0;

    // Get playground runs stats
    let runsQuery = `
      SELECT
        count() as total_runs,
        sum(total_cost) as total_cost,
        sum(total_tokens) as total_tokens
      FROM playground_runs
      WHERE project_id = {projectId: UUID}
    `;

    const runsParams: any = { projectId: this.projectId };

    if (startDate) {
      runsQuery += ` AND created_at >= {startDate: DateTime64(3)}`;
      runsParams.startDate = startDate.toISOString();
    }

    if (endDate) {
      runsQuery += ` AND created_at <= {endDate: DateTime64(3)}`;
      runsParams.endDate = endDate.toISOString();
    }

    const runsResult = await this.client.query({
      query: runsQuery,
      query_params: runsParams,
      format: 'JSONEachRow',
    });
    const runsData = await runsResult.json<any>();
    const runsStats = Array.isArray(runsData) && runsData.length > 0 
      ? runsData[0] 
      : { total_runs: 0, total_cost: 0, total_tokens: 0 };
    
    const avgCostPerRun = runsStats.total_runs > 0 
      ? runsStats.total_cost / runsStats.total_runs 
      : 0;

    // Get total deployments
    const deploymentsQuery = `
      SELECT count() as total
      FROM prompt_deployments
      WHERE project_id = {projectId: UUID}
    `;

    const deploymentsResult = await this.client.query({
      query: deploymentsQuery,
      query_params: { projectId: this.projectId },
      format: 'JSONEachRow',
    });
    const deploymentsData = await deploymentsResult.json<any>();
    const totalDeployments = Array.isArray(deploymentsData) && deploymentsData.length > 0 
      ? deploymentsData[0].total 
      : 0;

    // Get most used prompt
    let mostUsedQuery = `
      SELECT
        p.name,
        count() as calls
      FROM playground_runs pr
      JOIN prompts p ON pr.prompt_id = p.prompt_id
      WHERE pr.project_id = {projectId: UUID}
    `;

    if (startDate) {
      mostUsedQuery += ` AND pr.created_at >= {startDate: DateTime64(3)}`;
    }

    if (endDate) {
      mostUsedQuery += ` AND pr.created_at <= {endDate: DateTime64(3)}`;
    }

    mostUsedQuery += `
      GROUP BY p.name
      ORDER BY calls DESC
      LIMIT 1
    `;

    const mostUsedResult = await this.client.query({
      query: mostUsedQuery,
      query_params: runsParams,
      format: 'JSONEachRow',
    });
    const mostUsedData = await mostUsedResult.json<any>();
    const mostUsedPrompt = Array.isArray(mostUsedData) && mostUsedData.length > 0 
      ? mostUsedData[0].name 
      : null;

    // Get most expensive prompt
    let mostExpensiveQuery = `
      SELECT
        p.name,
        sum(pr.total_cost) as total_cost
      FROM playground_runs pr
      JOIN prompts p ON pr.prompt_id = p.prompt_id
      WHERE pr.project_id = {projectId: UUID}
    `;

    if (startDate) {
      mostExpensiveQuery += ` AND pr.created_at >= {startDate: DateTime64(3)}`;
    }

    if (endDate) {
      mostExpensiveQuery += ` AND pr.created_at <= {endDate: DateTime64(3)}`;
    }

    mostExpensiveQuery += `
      GROUP BY p.name
      ORDER BY total_cost DESC
      LIMIT 1
    `;

    const mostExpensiveResult = await this.client.query({
      query: mostExpensiveQuery,
      query_params: runsParams,
      format: 'JSONEachRow',
    });
    const mostExpensiveData = await mostExpensiveResult.json<any>();
    const mostExpensivePrompt = Array.isArray(mostExpensiveData) && mostExpensiveData.length > 0 
      ? mostExpensiveData[0].name 
      : null;

    return {
      total_prompts: totalPrompts,
      total_playground_runs: runsStats.total_runs,
      total_deployments: totalDeployments,
      total_cost: runsStats.total_cost || 0,
      total_tokens: runsStats.total_tokens || 0,
      most_used_prompt: mostUsedPrompt,
      most_expensive_prompt: mostExpensivePrompt,
      avg_cost_per_run: avgCostPerRun,
    };
  }

  /**
   * Get deployment history for analytics
   */
  async getDeploymentHistory(days: number = 30): Promise<any[]> {
    const query = `
      SELECT
        toDate(deployed_at) as date,
        environment,
        count() as deployment_count
      FROM prompt_deployments
      WHERE project_id = {projectId: UUID}
        AND deployed_at >= now() - INTERVAL {days: UInt32} DAY
      GROUP BY date, environment
      ORDER BY date ASC
    `;

    const result = await this.client.query({
      query,
      query_params: {
        projectId: this.projectId,
        days,
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    return Array.isArray(rows) ? rows : [];
  }

  /**
   * Infer provider from model name
   */
  private inferProvider(model: string): string {
    if (model.startsWith('gpt-')) return 'openai';
    if (model.startsWith('claude-')) return 'anthropic';
    if (model.startsWith('gemini-')) return 'google';
    if (model.startsWith('command-')) return 'cohere';
    return 'unknown';
  }
}
