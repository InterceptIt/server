import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { PromptService } from '../services/index.js';
import { PlaygroundService } from '../services/llm/index.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';

export const playgroundRouter = Router();

// =============================================
// PLAYGROUND EXECUTION ENDPOINTS
// =============================================

export interface PlaygroundModelConfig {
  provider: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stopSequences?: string[];
}

const PlaygroundModelConfigSchema = z.object({
  provider: z.string(),
  model: z.string(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(32000).optional(),
  topP: z.number().min(0).max(1).optional(),
  stopSequences: z.array(z.string()).optional(),
});

const PlaygroundRunSchema = z.object({
  promptId: z.string().uuid(),
  version: z.number().int().min(1).optional(),
  variables: z.record(z.unknown()).optional().default({}),
  models: z.array(PlaygroundModelConfigSchema).min(1).max(10),
});

/**
 * @swagger
 * /playground/run:
 *   post:
 *     summary: Execute prompt across multiple models
 *     description: |
 *       Runs a prompt across multiple LLM models in parallel and returns
 *       comparison results with cost, latency, and quality metrics.
 *     tags: [Playground]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [promptId, models]
 *             properties:
 *               promptId:
 *                 type: string
 *                 format: uuid
 *               version:
 *                 type: integer
 *               variables:
 *                 type: object
 *               models:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [provider, model]
 *                   properties:
 *                     provider:
 *                       type: string
 *                     model:
 *                       type: string
 *                     temperature:
 *                       type: number
 *                     maxTokens:
 *                       type: integer
 *           example:
 *             promptId: "prompt-uuid"
 *             version: 5
 *             variables:
 *               company_name: "Acme Corp"
 *               user_message: "I can't login"
 *             models:
 *               - provider: "openai"
 *                 model: "gpt-4-turbo"
 *                 temperature: 0.7
 *                 maxTokens: 500
 *               - provider: "anthropic"
 *                 model: "claude-3-sonnet-20240229"
 *                 temperature: 0.7
 *                 maxTokens: 500
 *     responses:
 *       200:
 *         description: Playground run results
 *       404:
 *         description: Prompt not found
 */
playgroundRouter.post('/playground/run', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = PlaygroundRunSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId);
    const playgroundService = new PlaygroundService(projectId, userId);

    // Get and render prompt
    const prompt = await promptService.getById(parseResult.data.promptId);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${parseResult.data.promptId} not found`);
    }

    const renderedPrompt = await promptService.render(parseResult.data.promptId, {
      version: parseResult.data.version,
      variables: parseResult.data.variables,
      expand_macros: true,
    });

    // Execute playground run
    const result = await playgroundService.run({
      promptId: parseResult.data.promptId,
      version: parseResult.data.version || prompt.current_version,
      renderedPrompt,
      variables: parseResult.data.variables,
      models: parseResult.data.models as PlaygroundModelConfig[],
    });

    res.json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/estimate:
 *   post:
 *     summary: Estimate cost before running
 *     tags: [Playground]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [promptId, models]
 *             properties:
 *               promptId:
 *                 type: string
 *                 format: uuid
 *               version:
 *                 type: integer
 *               variables:
 *                 type: object
 *               models:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Cost estimate
 */
playgroundRouter.post('/playground/estimate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = PlaygroundRunSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const playgroundService = new PlaygroundService(projectId);

    // Get and render prompt
    const prompt = await promptService.getById(parseResult.data.promptId);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${parseResult.data.promptId} not found`);
    }

    const renderedPrompt = await promptService.render(parseResult.data.promptId, {
      version: parseResult.data.version,
      variables: parseResult.data.variables,
      expand_macros: true,
    });

    // Estimate cost
    const estimate = await playgroundService.estimateCost(
      renderedPrompt,
      parseResult.data.models as PlaygroundModelConfig[]
    );

    res.json({
      success: true,
      data: estimate,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/models:
 *   get:
 *     summary: List available models
 *     tags: [Playground]
 *     responses:
 *       200:
 *         description: List of available models
 */
playgroundRouter.get('/playground/models', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(_req);
    const playgroundService = new PlaygroundService(projectId);

    const models = await playgroundService.listModels();

    res.json({
      success: true,
      data: models,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/history:
 *   get:
 *     summary: Get playground run history
 *     tags: [Playground]
 *     parameters:
 *       - in: query
 *         name: promptId
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: List of playground runs
 */
playgroundRouter.get('/playground/history', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const playgroundService = new PlaygroundService(projectId, userId);

    const promptId = req.query['promptId'] as string | undefined;
    const limit = req.query['limit'] ? parseInt(req.query['limit'] as string, 10) : 50;

    const history = await playgroundService.getHistory(promptId, limit);

    res.json({
      success: true,
      data: history,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/runs/{runId}:
 *   get:
 *     summary: Get specific playground run
 *     tags: [Playground]
 *     parameters:
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Playground run details
 *       404:
 *         description: Run not found
 */
playgroundRouter.get('/playground/runs/:runId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { runId } = req.params;
    const projectId = getProjectId(req);
    const playgroundService = new PlaygroundService(projectId);

    const run = await playgroundService.getRunById(runId!);
    
    if (!run) {
      throw ApiError.notFound(`Playground run ${runId} not found`);
    }

    res.json({
      success: true,
      data: run,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/runs/{runId}/winner:
 *   post:
 *     summary: Mark winning model for a run
 *     tags: [Playground]
 *     parameters:
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [winnerModel]
 *             properties:
 *               winnerModel:
 *                 type: string
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Winner marked successfully
 */
playgroundRouter.post('/playground/runs/:runId/winner', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { runId } = req.params;
    const { winnerModel, notes } = req.body;

    if (!winnerModel) {
      throw ApiError.badRequest('winnerModel is required');
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const playgroundService = new PlaygroundService(projectId, userId);

    // Verify run exists
    const run = await playgroundService.getRunById(runId!);
    if (!run) {
      throw ApiError.notFound(`Playground run ${runId} not found`);
    }

    await playgroundService.setWinner(runId!, winnerModel, notes);

    res.json({
      success: true,
      message: 'Winner model marked successfully',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/stream:
 *   post:
 *     summary: Stream prompt execution across models (SSE)
 *     description: |
 *       Streams tokens in real-time as they arrive from each model.
 *       Uses Server-Sent Events (SSE) for real-time updates.
 *     tags: [Playground]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [promptId, models]
 *             properties:
 *               promptId:
 *                 type: string
 *                 format: uuid
 *               version:
 *                 type: integer
 *               variables:
 *                 type: object
 *               models:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: SSE stream of tokens
 *         content:
 *           text/event-stream:
 *             schema:
 *               type: string
 */
playgroundRouter.post('/playground/stream', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = PlaygroundRunSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId);

    // Get and render prompt
    const prompt = await promptService.getById(parseResult.data.promptId);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${parseResult.data.promptId} not found`);
    }

    const renderedPrompt = await promptService.render(parseResult.data.promptId, {
      version: parseResult.data.version,
      variables: parseResult.data.variables,
      expand_macros: true,
    });

    // Set up SSE
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendEvent = (event: string, data: any) => {
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // Import adapter factory
    const { LLMAdapterFactory } = await import('../services/llm/index.js');

    // Execute models in parallel with streaming
    const modelPromises = parseResult.data.models.map(async (modelConfig: PlaygroundModelConfig) => {
      try {
        const adapter = LLMAdapterFactory.getAdapterForModel(modelConfig.model);
        
        sendEvent('model_start', {
          model: modelConfig.model,
          provider: modelConfig.provider,
        });

        const completionRequest = {
          model: modelConfig.model,
          messages: [{ role: 'user' as const, content: renderedPrompt }],
          temperature: modelConfig.temperature ?? 0.7,
          maxTokens: modelConfig.maxTokens ?? 1024,
          topP: modelConfig.topP ?? 1.0,
          stopSequences: modelConfig.stopSequences ?? [],
        };

        let fullContent = '';
        
        for await (const chunk of adapter.stream(completionRequest)) {
          if (chunk.content) {
            fullContent += chunk.content;
            sendEvent('token', {
              model: modelConfig.model,
              content: chunk.content,
            });
          }

          if (chunk.isLast) {
            sendEvent('model_complete', {
              model: modelConfig.model,
              usage: chunk.usage,
              cost: chunk.cost,
              latencyMs: chunk.latencyMs,
              finishReason: chunk.finishReason,
            });
          }
        }

        return {
          model: modelConfig.model,
          provider: modelConfig.provider,
          success: true,
        };
      } catch (error: any) {
        sendEvent('model_error', {
          model: modelConfig.model,
          error: error.message,
        });
        
        return {
          model: modelConfig.model,
          provider: modelConfig.provider,
          success: false,
          error: error.message,
        };
      }
    });

    // Wait for all models to complete
    await Promise.all(modelPromises);

    // Send completion event
    sendEvent('run_complete', {
      promptId: parseResult.data.promptId,
      version: parseResult.data.version || prompt.current_version,
    });

    res.end();
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /playground/batch:
 *   post:
 *     summary: Batch test prompt with CSV data
 *     description: |
 *       Run a prompt against multiple variable sets from CSV.
 *       Useful for systematic testing and evaluation.
 *     tags: [Playground]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [promptId, model, testCases]
 *             properties:
 *               promptId:
 *                 type: string
 *                 format: uuid
 *               version:
 *                 type: integer
 *               model:
 *                 type: object
 *                 required: [provider, model]
 *                 properties:
 *                   provider:
 *                     type: string
 *                   model:
 *                     type: string
 *                   temperature:
 *                     type: number
 *                   maxTokens:
 *                     type: integer
 *               testCases:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     name:
 *                       type: string
 *                     variables:
 *                       type: object
 *                     expectedOutput:
 *                       type: string
 *           example:
 *             promptId: "prompt-uuid"
 *             model:
 *               provider: "openai"
 *               model: "gpt-4-turbo"
 *               temperature: 0.7
 *             testCases:
 *               - name: "Test case 1"
 *                 variables:
 *                   user_message: "I can't login"
 *                 expectedOutput: "password_reset"
 *               - name: "Test case 2"
 *                 variables:
 *                   user_message: "Cancel subscription"
 *                 expectedOutput: "cancellation"
 *     responses:
 *       200:
 *         description: Batch test results
 */
playgroundRouter.post('/playground/batch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId, version, model, testCases } = req.body;

    if (!promptId || !model || !testCases || !Array.isArray(testCases)) {
      throw ApiError.badRequest('Invalid request body. Required: promptId, model, testCases');
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId);
    const playgroundService = new PlaygroundService(projectId, userId);

    // Get prompt
    const prompt = await promptService.getById(promptId);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    // Execute test cases
    const results = [];
    let totalCost = 0;
    let totalTokens = 0;
    let totalLatency = 0;

    for (const testCase of testCases) {
      try {
        // Render prompt with test case variables
        const renderedPrompt = await promptService.render(promptId, {
          version,
          variables: testCase.variables || {},
          expand_macros: true,
        });

        // Execute
        const result = await playgroundService.run({
          promptId,
          version: version || prompt.current_version,
          renderedPrompt,
          variables: testCase.variables || {},
          models: [model],
        });

        const modelResult = result.results[0];
        
        if (!modelResult) {
          throw new Error('No result returned from model');
        }
        
        results.push({
          name: testCase.name || `Test ${results.length + 1}`,
          variables: testCase.variables,
          expectedOutput: testCase.expectedOutput,
          actualOutput: modelResult.content,
          match: testCase.expectedOutput 
            ? modelResult.content.toLowerCase().includes(testCase.expectedOutput.toLowerCase())
            : null,
          tokens: modelResult.usage.totalTokens,
          cost: modelResult.cost,
          latencyMs: modelResult.latencyMs,
          success: true,
        });

        totalCost += modelResult.cost;
        totalTokens += modelResult.usage.totalTokens;
        totalLatency += modelResult.latencyMs;
      } catch (error: any) {
        results.push({
          name: testCase.name || `Test ${results.length + 1}`,
          variables: testCase.variables,
          expectedOutput: testCase.expectedOutput,
          actualOutput: null,
          match: false,
          tokens: 0,
          cost: 0,
          latencyMs: 0,
          success: false,
          error: error.message,
        });
      }
    }

    const summary = {
      totalTests: testCases.length,
      passed: results.filter(r => r.match === true).length,
      failed: results.filter(r => r.match === false).length,
      errors: results.filter(r => !r.success).length,
      totalCost,
      totalTokens,
      avgLatencyMs: totalLatency / testCases.length,
    };

    res.json({
      success: true,
      data: {
        promptId,
        version: version || prompt.current_version,
        model,
        results,
        summary,
      },
    });
  } catch (error) {
    next(error);
  }
});
