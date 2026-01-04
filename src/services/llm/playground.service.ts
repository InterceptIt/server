import { v4 as uuidv4 } from 'uuid';
import { ClickHouseClient } from '@clickhouse/client';
import { getClickHouseClient } from '../../db/clickhouse.js';
import { logger } from '../../lib/logger.js';
import { toClickHouseDateTime } from '../../lib/datetime.js';
import { LLMAdapterFactory } from './adapter-factory.js';
import { CompletionRequest, CompletionResponse, CostEstimate, ModelInfo, LLMProvider } from './types.js';

export interface PlaygroundModelConfig {
  provider: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stopSequences?: string[];
}

export interface PlaygroundRunRequest {
  promptId: string;
  version?: number;
  renderedPrompt: string;
  variables: Record<string, any>;
  models: PlaygroundModelConfig[];
}

export interface PlaygroundRunResult {
  runId: string;
  promptId: string;
  version: number;
  variables: Record<string, any>;
  results: Array<CompletionResponse & { model: string; provider: string }>;
  summary: {
    totalTokens: number;
    totalCost: number;
    avgLatencyMs: number;
    fastestModel: string;
    cheapestModel: string;
  };
  createdAt: Date;
}

export interface PlaygroundRun {
  run_id: string;
  prompt_id: string;
  project_id: string;
  version: number;
  variables: string; // JSON
  models: string[]; // Array of model names
  results: string; // JSON
  total_tokens: number;
  total_cost: number;
  total_latency_ms: number;
  winner_model: string | null;
  notes: string | null;
  created_by: string;
  created_at: Date;
}

export class PlaygroundService {
  private client: ClickHouseClient;
  private projectId: string;
  private userId: string;

  constructor(projectId: string, userId: string = 'system') {
    this.client = getClickHouseClient();
    this.projectId = projectId;
    this.userId = userId;
  }

  /**
   * Execute prompt across multiple models in parallel
   */
  async run(request: PlaygroundRunRequest): Promise<PlaygroundRunResult> {
    const runId = uuidv4();
    const startTime = Date.now();

    logger.info(
      { runId, promptId: request.promptId, modelCount: request.models.length },
      'Starting playground run'
    );

    // Execute all models in parallel
    const results = await Promise.all(
      request.models.map(async (modelConfig) => {
        try {
          const adapter = LLMAdapterFactory.getAdapterForModel(modelConfig.model);
          
          const completionRequest: CompletionRequest = {
            model: modelConfig.model,
            messages: [{ role: 'user', content: request.renderedPrompt }],
            temperature: modelConfig.temperature ?? 0.7,
            maxTokens: modelConfig.maxTokens ?? 1024,
            topP: modelConfig.topP ?? 1.0,
            stopSequences: modelConfig.stopSequences ?? [],
          };

          const response = await adapter.complete(completionRequest);
          
          return {
            ...response,
            model: modelConfig.model,
            provider: modelConfig.provider as LLMProvider,
          };
        } catch (error: any) {
          logger.error(
            { error: error.message, model: modelConfig.model },
            'Model execution failed'
          );
          
          // Return error result
          return {
            content: `Error: ${error.message}`,
            usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
            cost: 0,
            latencyMs: 0,
            finishReason: 'error',
            model: modelConfig.model,
            provider: modelConfig.provider as LLMProvider,
          };
        }
      })
    );

    // Calculate summary statistics
    const totalTokens = results.reduce((sum, r) => sum + r.usage.totalTokens, 0);
    const totalCost = results.reduce((sum, r) => sum + r.cost, 0);
    const avgLatencyMs = results.reduce((sum, r) => sum + r.latencyMs, 0) / results.length;
    
    const fastestModel = results.reduce((fastest, r) => 
      r.latencyMs < fastest.latencyMs ? r : fastest
    ).model;
    
    const cheapestModel = results.reduce((cheapest, r) => 
      r.cost < cheapest.cost ? r : cheapest
    ).model;

    const runResult: PlaygroundRunResult = {
      runId,
      promptId: request.promptId,
      version: request.version || 1,
      variables: request.variables,
      results,
      summary: {
        totalTokens,
        totalCost,
        avgLatencyMs,
        fastestModel,
        cheapestModel,
      },
      createdAt: new Date(),
    };

    // Store run in database
    await this.saveRun(runResult);

    const totalTime = Date.now() - startTime;
    logger.info(
      { 
        runId, 
        totalCost, 
        totalTokens, 
        totalTime,
        modelCount: results.length 
      },
      'Playground run completed'
    );

    return runResult;
  }

  /**
   * Estimate cost for a playground run
   */
  async estimateCost(
    renderedPrompt: string,
    models: PlaygroundModelConfig[]
  ): Promise<{
    estimates: CostEstimate[];
    totalEstimatedCost: number;
    totalEstimatedTokens: number;
  }> {
    const estimates = await Promise.all(
      models.map(async (modelConfig) => {
        const adapter = LLMAdapterFactory.getAdapterForModel(modelConfig.model);
        
        const request: CompletionRequest = {
          model: modelConfig.model,
          messages: [{ role: 'user', content: renderedPrompt }],
          maxTokens: modelConfig.maxTokens ?? 500,
          temperature: 0.7,
          topP: 1.0,
          stopSequences: [],
        };

        return await adapter.estimateCost(request);
      })
    );

    const totalEstimatedCost = estimates.reduce((sum, e) => sum + e.estimatedCost, 0);
    const totalEstimatedTokens = estimates.reduce((sum, e) => sum + e.totalTokens, 0);

    return {
      estimates,
      totalEstimatedCost,
      totalEstimatedTokens,
    };
  }

  /**
   * List available models
   */
  async listModels(): Promise<ModelInfo[]> {
    return await LLMAdapterFactory.listAllModels();
  }

  /**
   * Get playground run history
   */
  async getHistory(promptId?: string, limit: number = 50): Promise<PlaygroundRun[]> {
    let query = `
      SELECT *
      FROM playground_runs
      WHERE project_id = {projectId: UUID}
    `;

    const params: any = { projectId: this.projectId };

    if (promptId) {
      query += ` AND prompt_id = {promptId: UUID}`;
      params.promptId = promptId;
    }

    query += `
      ORDER BY created_at DESC
      LIMIT {limit: UInt32}
    `;
    params.limit = limit;

    const result = await this.client.query({
      query,
      query_params: params,
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    return Array.isArray(rows) ? rows as PlaygroundRun[] : [];
  }

  /**
   * Get specific run by ID
   */
  async getRunById(runId: string): Promise<PlaygroundRun | null> {
    const query = `
      SELECT *
      FROM playground_runs
      WHERE run_id = {runId: UUID}
        AND project_id = {projectId: UUID}
      LIMIT 1
    `;

    const result = await this.client.query({
      query,
      query_params: {
        runId,
        projectId: this.projectId,
      },
      format: 'JSONEachRow',
    });

    const rows = await result.json<any>();
    const data = Array.isArray(rows) ? rows : [];
    return data.length > 0 ? data[0] as PlaygroundRun : null;
  }

  /**
   * Mark a model as winner for a run
   */
  async setWinner(runId: string, winnerModel: string, notes?: string): Promise<void> {
    await this.client.command({
      query: `
        ALTER TABLE playground_runs
        UPDATE 
          winner_model = {winnerModel: String},
          notes = {notes: String}
        WHERE run_id = {runId: UUID}
      `,
      query_params: {
        runId,
        winnerModel,
        notes: notes || '',
      },
    });

    logger.info({ runId, winnerModel }, 'Winner model set');
  }

  /**
   * Save playground run to database
   */
  private async saveRun(runResult: PlaygroundRunResult): Promise<void> {
    const run: PlaygroundRun = {
      run_id: runResult.runId,
      prompt_id: runResult.promptId,
      project_id: this.projectId,
      version: runResult.version,
      variables: JSON.stringify(runResult.variables),
      models: runResult.results.map(r => r.model),
      results: JSON.stringify(runResult.results),
      total_tokens: runResult.summary.totalTokens,
      total_cost: runResult.summary.totalCost,
      total_latency_ms: Math.round(runResult.summary.avgLatencyMs),
      winner_model: null,
      notes: null,
      created_by: this.userId,
      created_at: toClickHouseDateTime(runResult.createdAt) as any,
    };

    await this.client.insert({
      table: 'playground_runs',
      values: [run],
      format: 'JSONEachRow',
    });
  }
}
