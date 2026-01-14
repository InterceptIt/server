import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { getProjectId } from '../middleware/auth.js';
import { ApiError } from '../middleware/error.js';
import { logger } from '../lib/logger.js';
import { query } from '../db/clickhouse.js';

export const llmProvidersRouter = Router();

// =============================================
// SCHEMAS
// =============================================

const ModelConfigSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  inputCostPer1k: z.number().min(0),
  outputCostPer1k: z.number().min(0),
  maxTokens: z.number().int().min(1),
  isCustom: z.boolean().optional(),
  baseUrl: z.string().url().optional(),
});

const LLMProviderConfigSchema = z.object({
  provider: z.string().min(1).max(50), // Allow any provider name, not just enum
  displayName: z.string(),
  apiKey: z.string(),
  enabled: z.boolean(),
  models: z.array(ModelConfigSchema),
  baseUrl: z.string().url().optional(),
});

const UpdateProviderSchema = z.object({
  apiKey: z.string().optional(),
  enabled: z.boolean().optional(),
  baseUrl: z.string().url().optional().or(z.literal('')),
});

const UpdateModelSchema = z.object({
  baseUrl: z.string().url().optional().or(z.literal('')),
  displayName: z.string().optional(),
  inputCostPer1k: z.number().min(0).optional(),
  outputCostPer1k: z.number().min(0).optional(),
  maxTokens: z.number().int().min(1).optional(),
});

const AddModelSchema = z.object({
  model: ModelConfigSchema,
});

// =============================================
// GET /llm-providers - List all providers for project
// =============================================

llmProvidersRouter.get('/llm-providers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    // Get project settings
    const projects = await query<{ settings: string }>(
      'SELECT settings FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (projects.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    const project = projects[0];
    if (!project) {
      throw ApiError.notFound('Project not found');
    }
    const settings = project.settings ? JSON.parse(project.settings) : {};
    const providers = settings.llmProviders || getDefaultProviders();

    res.json({
      success: true,
      data: providers,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// POST /llm-providers - Create new provider
// =============================================

llmProvidersRouter.post('/llm-providers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const parseResult = LLMProviderConfigSchema.safeParse(req.body);

    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    // Get current project settings
    const projects = await query<{ settings: string }>(
      'SELECT settings FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (projects.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    const project = projects[0];
    if (!project) {
      throw ApiError.notFound('Project not found');
    }
    const settings = project.settings ? JSON.parse(project.settings) : {};
    const providers: any[] = settings.llmProviders || getDefaultProviders();

    // Check if provider already exists
    const existingProvider = providers.find(p => p.provider === parseResult.data.provider);
    if (existingProvider) {
      throw ApiError.badRequest(`Provider ${parseResult.data.provider} already exists`);
    }

    // Add new provider
    providers.push(parseResult.data);
    settings.llmProviders = providers;

    // Update project settings
    // Note: Don't update updated_at here as it's a key column in ClickHouse
    await query(
      `ALTER TABLE projects UPDATE settings = {settings:String} WHERE project_id = {projectId:UUID}`,
      {
        projectId,
        settings: JSON.stringify(settings),
      }
    );

    res.status(201).json({
      success: true,
      data: parseResult.data,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// PATCH /llm-providers/:provider - Update provider config
// =============================================

llmProvidersRouter.patch('/llm-providers/:provider', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const provider = req.params.provider as string;
    const parseResult = UpdateProviderSchema.safeParse(req.body);

    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    // Get current project settings
    const projects = await query<{ settings: string }>(
      'SELECT settings FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (projects.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    const project = projects[0];
    if (!project) {
      throw ApiError.notFound('Project not found');
    }
    const settings = project.settings ? JSON.parse(project.settings) : {};
    const providers: any[] = settings.llmProviders || getDefaultProviders();

    // Find and update provider
    const providerIndex = providers.findIndex(p => p.provider === provider);
    if (providerIndex === -1) {
      throw ApiError.notFound(`Provider ${provider} not found`);
    }

    // Handle baseUrl: if it's an empty string, remove it; if undefined, keep existing
    const updateData: any = { ...parseResult.data };
    if (updateData.baseUrl === '') {
      updateData.baseUrl = undefined; // Remove baseUrl if empty string
    } else if (updateData.baseUrl === undefined) {
      delete updateData.baseUrl; // Don't update if not provided
    }

    const updatedProvider = {
      ...providers[providerIndex],
      ...updateData,
      enabled: parseResult.data.enabled ?? (!!parseResult.data.apiKey),
    };

    providers[providerIndex] = updatedProvider;
    settings.llmProviders = providers;

    // Update project settings
    // Note: Don't update updated_at here as it's a key column in ClickHouse
    const settingsJson = JSON.stringify(settings);
    await query(
      `ALTER TABLE projects UPDATE settings = {settings:String} WHERE project_id = {projectId:UUID}`,
      {
        projectId,
        settings: settingsJson,
      }
    );

    logger.info({ projectId, provider, updatedFields: Object.keys(updateData) }, 'Provider updated');

    res.json({
      success: true,
      data: updatedProvider,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// POST /llm-providers/:provider/models - Add model to provider
// =============================================

llmProvidersRouter.post('/llm-providers/:provider/models', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const provider = req.params.provider as string;
    const parseResult = AddModelSchema.safeParse(req.body);

    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    // Get current project settings
    const projects = await query<{ settings: string }>(
      'SELECT settings FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (projects.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    const project = projects[0];
    if (!project) {
      throw ApiError.notFound('Project not found');
    }
    const settings = project.settings ? JSON.parse(project.settings) : {};
    const providers: any[] = settings.llmProviders || getDefaultProviders();

    // Find provider
    const providerIndex = providers.findIndex(p => p.provider === provider);
    if (providerIndex === -1) {
      throw ApiError.notFound(`Provider ${provider} not found`);
    }

    // Check if model already exists
    const existingModel = providers[providerIndex].models.find((m: any) => m.id === parseResult.data.model.id);
    if (existingModel) {
      throw ApiError.badRequest(`Model ${parseResult.data.model.id} already exists`);
    }

    // Add model
    providers[providerIndex].models.push({
      ...parseResult.data.model,
      isCustom: true,
    });

    settings.llmProviders = providers;

    // Update project settings
    // Note: Don't update updated_at here as it's a key column in ClickHouse
    await query(
      `ALTER TABLE projects UPDATE settings = {settings:String} WHERE project_id = {projectId:UUID}`,
      {
        projectId,
        settings: JSON.stringify(settings),
      }
    );

    res.json({
      success: true,
      data: providers[providerIndex],
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// DELETE /llm-providers/:provider/models/:modelId - Remove model from provider
// =============================================

llmProvidersRouter.delete('/llm-providers/:provider/models/:modelId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const provider = req.params.provider as string;
    const modelId = req.params.modelId as string;

    // Get current project settings
    const projects = await query<{ settings: string }>(
      'SELECT settings FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (projects.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    const project = projects[0];
    if (!project) {
      throw ApiError.notFound('Project not found');
    }
    const settings = project.settings ? JSON.parse(project.settings) : {};
    const providers: any[] = settings.llmProviders || getDefaultProviders();

    // Find provider
    const providerIndex = providers.findIndex(p => p.provider === provider);
    if (providerIndex === -1) {
      throw ApiError.notFound(`Provider ${provider} not found`);
    }

    // Remove model (only custom models can be removed)
    const modelIndex = providers[providerIndex].models.findIndex((m: any) => m.id === modelId && m.isCustom);
    if (modelIndex === -1) {
      throw ApiError.notFound(`Custom model ${modelId} not found`);
    }

    providers[providerIndex].models.splice(modelIndex, 1);
    settings.llmProviders = providers;

    // Update project settings
    // Note: Don't update updated_at here as it's a key column in ClickHouse
    await query(
      `ALTER TABLE projects UPDATE settings = {settings:String} WHERE project_id = {projectId:UUID}`,
      {
        projectId,
        settings: JSON.stringify(settings),
      }
    );

    res.json({
      success: true,
      message: 'Model removed successfully',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// HELPER FUNCTIONS
// =============================================

function getDefaultProviders() {
  return [
    {
      provider: 'openai',
      displayName: 'OpenAI',
      apiKey: '',
      enabled: false,
      models: [
        { id: 'gpt-4-turbo', displayName: 'GPT-4 Turbo', inputCostPer1k: 0.01, outputCostPer1k: 0.03, maxTokens: 4096 },
        { id: 'gpt-4o', displayName: 'GPT-4o', inputCostPer1k: 0.005, outputCostPer1k: 0.015, maxTokens: 4096 },
        { id: 'gpt-4o-mini', displayName: 'GPT-4o Mini', inputCostPer1k: 0.00015, outputCostPer1k: 0.0006, maxTokens: 4096 },
        { id: 'gpt-4', displayName: 'GPT-4', inputCostPer1k: 0.03, outputCostPer1k: 0.06, maxTokens: 4096 },
        { id: 'gpt-3.5-turbo', displayName: 'GPT-3.5 Turbo', inputCostPer1k: 0.0005, outputCostPer1k: 0.0015, maxTokens: 4096 },
      ],
    },
    {
      provider: 'anthropic',
      displayName: 'Anthropic',
      apiKey: '',
      enabled: false,
      models: [
        { id: 'claude-3-5-sonnet-20241022', displayName: 'Claude 3.5 Sonnet', inputCostPer1k: 0.003, outputCostPer1k: 0.015, maxTokens: 8192 },
        { id: 'claude-3-opus-20240229', displayName: 'Claude 3 Opus', inputCostPer1k: 0.015, outputCostPer1k: 0.075, maxTokens: 4096 },
        { id: 'claude-3-sonnet-20240229', displayName: 'Claude 3 Sonnet', inputCostPer1k: 0.003, outputCostPer1k: 0.015, maxTokens: 4096 },
        { id: 'claude-3-haiku-20240307', displayName: 'Claude 3 Haiku', inputCostPer1k: 0.00025, outputCostPer1k: 0.00125, maxTokens: 4096 },
      ],
    },
    {
      provider: 'google',
      displayName: 'Google AI',
      apiKey: '',
      enabled: false,
      models: [
        { id: 'gemini-1.5-pro', displayName: 'Gemini 1.5 Pro', inputCostPer1k: 0.00125, outputCostPer1k: 0.005, maxTokens: 8192 },
        { id: 'gemini-1.5-flash', displayName: 'Gemini 1.5 Flash', inputCostPer1k: 0.000075, outputCostPer1k: 0.0003, maxTokens: 8192 },
      ],
    },
    {
      provider: 'mistral',
      displayName: 'Mistral AI',
      apiKey: '',
      enabled: false,
      models: [
        { id: 'mistral-large-latest', displayName: 'Mistral Large', inputCostPer1k: 0.004, outputCostPer1k: 0.012, maxTokens: 4096 },
        { id: 'mistral-small-latest', displayName: 'Mistral Small', inputCostPer1k: 0.001, outputCostPer1k: 0.003, maxTokens: 4096 },
      ],
    },
    {
      provider: 'cohere',
      displayName: 'Cohere',
      apiKey: '',
      enabled: false,
      models: [
        { id: 'command-r-plus', displayName: 'Command R+', inputCostPer1k: 0.003, outputCostPer1k: 0.015, maxTokens: 4096 },
        { id: 'command-r', displayName: 'Command R', inputCostPer1k: 0.0005, outputCostPer1k: 0.0015, maxTokens: 4096 },
      ],
    },
  ];
}
