import { Router, Request, Response, NextFunction } from 'express';
import { 
  PromptService, 
  FolderService,
  MacroResolver,
  CircularDependencyError,
  VariableTransformer,
  ExampleService,
  DeploymentService,
} from '../services/index.js';
import {
  CreatePromptSchema,
  UpdatePromptSchema,
  CreateVersionSchema,
  PromptQuerySchema,
  RenderPromptSchema,
  SetVersionLabelSchema,
  RollbackSchema,
  DiffQuerySchema,
  CreateExampleSchema,
  UpdateExampleSchema,
  ReorderExamplesSchema,
  DeployPromptSchema,
  UpdateCanarySchema,
} from '../domain/prompt.js';
import {
  CreateFolderSchema,
  UpdateFolderSchema,
  MovePromptSchema,
} from '../domain/folder.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';
import { z } from 'zod';

export const promptsRouter = Router();

// =============================================
// PROMPT CRUD ENDPOINTS
// =============================================

/**
 * @swagger
 * /prompts:
 *   post:
 *     summary: Create a new prompt
 *     description: |
 *       Creates a new prompt with an initial version (v1).
 *       The name must be a unique slug within the project.
 *     tags: [Prompts]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreatePrompt'
 *           example:
 *             name: "customer-support-agent"
 *             display_name: "Customer Support Agent"
 *             description: "Main prompt for customer support chatbot"
 *             content: "You are a helpful customer support agent for {{company_name}}.\n\nCustomer: {{user_message}}\n\nRespond helpfully."
 *             variables:
 *               - name: "company_name"
 *                 type: "string"
 *                 required: true
 *               - name: "user_message"
 *                 type: "string"
 *                 required: true
 *             tags: ["customer-support", "production"]
 *     responses:
 *       201:
 *         description: Prompt created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Prompt'
 *       400:
 *         description: Invalid request body or name already exists
 */
promptsRouter.post('/prompts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreatePromptSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId, userId);

    // Check if name already exists
    const existing = await promptService.getByName(parseResult.data.name);
    if (existing) {
      throw ApiError.conflict(`Prompt with name "${parseResult.data.name}" already exists`);
    }

    const prompt = await promptService.create(parseResult.data);

    logger.info({ promptId: prompt.prompt_id, name: prompt.name }, 'Prompt created');

    res.status(201).json({
      success: true,
      data: prompt,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts:
 *   get:
 *     summary: List prompts with filters
 *     description: |
 *       Query prompts with optional filters for folder, tags, search, and archive status.
 *       Results are paginated and sorted.
 *     tags: [Prompts]
 *     parameters:
 *       - in: query
 *         name: folder_id
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Filter by folder ID
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search in name, display_name, and description
 *       - in: query
 *         name: tags
 *         schema:
 *           type: string
 *         description: Comma-separated list of tags to filter by
 *       - in: query
 *         name: is_archived
 *         schema:
 *           type: boolean
 *           default: false
 *         description: Include archived prompts
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *           maximum: 100
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: List of prompts
 */
promptsRouter.get('/prompts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = PromptQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const { prompts, total } = await promptService.list(parseResult.data);

    res.json({
      success: true,
      data: prompts,
      pagination: {
        total,
        limit: parseResult.data.limit,
        offset: parseResult.data.offset,
        has_more: parseResult.data.offset + prompts.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// VARIABLE TRANSFORMATION ENDPOINTS
// Note: Must be before /:promptId route to avoid conflict
// =============================================

/**
 * @swagger
 * /prompts/transforms:
 *   get:
 *     summary: List available variable transformations
 *     tags: [Prompts]
 *     responses:
 *       200:
 *         description: List of transformations
 */
promptsRouter.get('/prompts/transforms', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const transformer = new VariableTransformer();
    const transforms = transformer.listTransforms();

    res.json({
      success: true,
      data: {
        transforms,
        examples: {
          uppercase: '{{name | uppercase}} → "JOHN"',
          truncate: '{{text | truncate:50}} → "Long text..."',
          default: '{{name | default:"Guest"}} → "Guest" if empty',
          json: '{{data | json:2}} → Pretty-printed JSON',
          date: '{{timestamp | date:iso}} → ISO date string',
          join: '{{tags | join:", "}} → "tag1, tag2, tag3"',
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}:
 *   get:
 *     summary: Get a prompt with current version
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Prompt with current version content
 *       404:
 *         description: Prompt not found
 */
promptsRouter.get('/prompts/:promptId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const prompt = await promptService.getById(promptId!);
    
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    res.json({
      success: true,
      data: prompt,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/by-name/{name}:
 *   get:
 *     summary: Get a prompt by name
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: name
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Prompt with current version content
 *       404:
 *         description: Prompt not found
 */
promptsRouter.get('/prompts/by-name/:name', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name } = req.params;
    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const prompt = await promptService.getByName(name!);
    
    if (!prompt) {
      throw ApiError.notFound(`Prompt with name "${name}" not found`);
    }

    res.json({
      success: true,
      data: prompt,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}:
 *   patch:
 *     summary: Update prompt metadata
 *     description: Updates prompt metadata. To update content, create a new version.
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdatePrompt'
 *     responses:
 *       200:
 *         description: Prompt updated successfully
 *       404:
 *         description: Prompt not found
 */
promptsRouter.patch('/prompts/:promptId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = UpdatePromptSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    // Check if prompt exists
    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    await promptService.update(promptId!, parseResult.data);
    const prompt = await promptService.getById(promptId!);

    logger.info({ promptId }, 'Prompt updated');

    res.json({
      success: true,
      data: prompt,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}:
 *   delete:
 *     summary: Archive a prompt (soft delete)
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Prompt archived successfully
 *       404:
 *         description: Prompt not found
 */
promptsRouter.delete('/prompts/:promptId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    await promptService.archive(promptId!);

    logger.info({ promptId }, 'Prompt archived');

    res.json({
      success: true,
      message: 'Prompt archived successfully',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// VERSION MANAGEMENT ENDPOINTS
// =============================================

/**
 * @swagger
 * /prompts/{promptId}/versions:
 *   post:
 *     summary: Create a new version of a prompt
 *     description: Creates an immutable new version with updated content.
 *     tags: [Prompt Versions]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/CreateVersion'
 *     responses:
 *       201:
 *         description: Version created successfully
 */
promptsRouter.post('/prompts/:promptId/versions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = CreateVersionSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId, userId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const version = await promptService.createVersion(promptId!, parseResult.data);

    logger.info({ promptId, version: version.version }, 'Version created');

    res.status(201).json({
      success: true,
      data: version,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/versions:
 *   get:
 *     summary: List all versions of a prompt
 *     tags: [Prompt Versions]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: List of versions
 */
promptsRouter.get('/prompts/:promptId/versions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const versions = await promptService.listVersions(promptId!);

    res.json({
      success: true,
      data: versions,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/versions/{version}:
 *   get:
 *     summary: Get a specific version of a prompt
 *     tags: [Prompt Versions]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: version
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Version details
 *       404:
 *         description: Version not found
 */
promptsRouter.get('/prompts/:promptId/versions/:version', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId, version } = req.params;
    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const versionData = await promptService.getVersion(promptId!, parseInt(version!, 10));
    
    if (!versionData) {
      throw ApiError.notFound(`Version ${version} not found for prompt ${promptId}`);
    }

    res.json({
      success: true,
      data: versionData,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/diff:
 *   get:
 *     summary: Compare two versions of a prompt
 *     tags: [Prompt Versions]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: v1
 *         required: true
 *         schema:
 *           type: integer
 *       - in: query
 *         name: v2
 *         required: true
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Diff between versions
 */
promptsRouter.get('/prompts/:promptId/diff', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = DiffQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const diff = await promptService.diffVersions(promptId!, parseResult.data.v1, parseResult.data.v2);

    res.json({
      success: true,
      data: diff,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/rollback:
 *   post:
 *     summary: Rollback to a previous version
 *     description: Creates a new version with the content from the target version.
 *     tags: [Prompt Versions]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             required: [target_version]
 *             properties:
 *               target_version:
 *                 type: integer
 *               commit_message:
 *                 type: string
 *     responses:
 *       200:
 *         description: Rollback successful, new version created
 */
promptsRouter.post('/prompts/:promptId/rollback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = RollbackSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId, userId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const version = await promptService.rollback(promptId!, parseResult.data);

    logger.info({ promptId, targetVersion: parseResult.data.target_version, newVersion: version.version }, 'Prompt rolled back');

    res.json({
      success: true,
      data: version,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/versions/{version}/label:
 *   post:
 *     summary: Set a label on a version
 *     tags: [Prompt Versions]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: version
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               label:
 *                 type: string
 *                 nullable: true
 *     responses:
 *       200:
 *         description: Label set successfully
 */
promptsRouter.post('/prompts/:promptId/versions/:version/label', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId, version } = req.params;
    const parseResult = SetVersionLabelSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const versionData = await promptService.getVersion(promptId!, parseInt(version!, 10));
    if (!versionData) {
      throw ApiError.notFound(`Version ${version} not found for prompt ${promptId}`);
    }

    await promptService.setVersionLabel(promptId!, parseInt(version!, 10), parseResult.data);

    res.json({
      success: true,
      message: 'Label set successfully',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// TEMPLATE & VARIABLE ENDPOINTS
// =============================================

/**
 * @swagger
 * /prompts/{promptId}/render:
 *   post:
 *     summary: Render prompt with variables
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             properties:
 *               version:
 *                 type: integer
 *               variables:
 *                 type: object
 *               expand_macros:
 *                 type: boolean
 *                 default: true
 *     responses:
 *       200:
 *         description: Rendered prompt content
 */
promptsRouter.post('/prompts/:promptId/render', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = RenderPromptSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const rendered = await promptService.render(promptId!, parseResult.data);

    res.json({
      success: true,
      data: {
        content: rendered,
        prompt_id: promptId,
        version: parseResult.data.version ?? existing.current_version,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/variables:
 *   get:
 *     summary: Get variable definitions for a prompt
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: version
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Variable definitions
 */
promptsRouter.get('/prompts/:promptId/variables', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const version = req.query['version'] ? parseInt(req.query['version'] as string, 10) : undefined;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const variables = await promptService.getVariables(promptId!, version);

    res.json({
      success: true,
      data: variables,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/dependencies:
 *   get:
 *     summary: Get macro dependencies for a prompt
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: List of macro dependencies
 */
promptsRouter.get('/prompts/:promptId/dependencies', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const dependencies = await promptService.getDependencies(promptId!);

    res.json({
      success: true,
      data: dependencies,
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// FOLDER MANAGEMENT ENDPOINTS
// =============================================

/**
 * @swagger
 * /folders:
 *   post:
 *     summary: Create a folder
 *     tags: [Folders]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *               parent_folder_id:
 *                 type: string
 *                 format: uuid
 *               color:
 *                 type: string
 *               icon:
 *                 type: string
 *     responses:
 *       201:
 *         description: Folder created
 */
promptsRouter.post('/folders', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateFolderSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const folderService = new FolderService(projectId);

    const folder = await folderService.create(parseResult.data);

    logger.info({ folderId: folder.folder_id, path: folder.path }, 'Folder created');

    res.status(201).json({
      success: true,
      data: folder,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /folders:
 *   get:
 *     summary: Get folder tree
 *     tags: [Folders]
 *     responses:
 *       200:
 *         description: Folder tree structure
 */
promptsRouter.get('/folders', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const folderService = new FolderService(projectId);

    const tree = await folderService.getTree();

    res.json({
      success: true,
      data: tree,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /folders/{folderId}:
 *   patch:
 *     summary: Update a folder
 *     tags: [Folders]
 *     parameters:
 *       - in: path
 *         name: folderId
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
 *             properties:
 *               name:
 *                 type: string
 *               color:
 *                 type: string
 *               icon:
 *                 type: string
 *     responses:
 *       200:
 *         description: Folder updated
 */
promptsRouter.patch('/folders/:folderId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { folderId } = req.params;
    const parseResult = UpdateFolderSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const folderService = new FolderService(projectId);

    const existing = await folderService.getById(folderId!);
    if (!existing) {
      throw ApiError.notFound(`Folder ${folderId} not found`);
    }

    await folderService.update(folderId!, parseResult.data);
    const folder = await folderService.getById(folderId!);

    res.json({
      success: true,
      data: folder,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /folders/{folderId}:
 *   delete:
 *     summary: Delete a folder
 *     tags: [Folders]
 *     parameters:
 *       - in: path
 *         name: folderId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: move_prompts_to
 *         schema:
 *           type: string
 *           format: uuid
 *         description: Folder ID to move prompts to (optional)
 *     responses:
 *       200:
 *         description: Folder deleted
 */
promptsRouter.delete('/folders/:folderId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { folderId } = req.params;
    const movePromptsTo = req.query['move_prompts_to'] as string | undefined;

    const projectId = getProjectId(req);
    const folderService = new FolderService(projectId);

    const existing = await folderService.getById(folderId!);
    if (!existing) {
      throw ApiError.notFound(`Folder ${folderId} not found`);
    }

    await folderService.delete(folderId!, movePromptsTo || null);

    logger.info({ folderId }, 'Folder deleted');

    res.json({
      success: true,
      message: 'Folder deleted successfully',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/move:
 *   post:
 *     summary: Move prompt to a folder
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             properties:
 *               folder_id:
 *                 type: string
 *                 format: uuid
 *                 nullable: true
 *     responses:
 *       200:
 *         description: Prompt moved
 */
promptsRouter.post('/prompts/:promptId/move', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = MovePromptSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const folderService = new FolderService(projectId);

    const existing = await promptService.getById(promptId!);
    if (!existing) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    await folderService.movePrompt(promptId!, parseResult.data.folder_id);

    res.json({
      success: true,
      message: 'Prompt moved successfully',
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// PROMPT SERVING ENDPOINTS (High Performance)
// =============================================

/**
 * @swagger
 * /serve/{name}:
 *   get:
 *     summary: Get production prompt by name (for SDK)
 *     description: High-performance endpoint for fetching prompts at runtime.
 *     tags: [Prompt Serving]
 *     parameters:
 *       - in: path
 *         name: name
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: version
 *         schema:
 *           type: integer
 *         description: Specific version to fetch
 *       - in: query
 *         name: env
 *         schema:
 *           type: string
 *           enum: [production, staging, development]
 *         description: Environment version to fetch
 *     responses:
 *       200:
 *         description: Prompt content
 *       404:
 *         description: Prompt not found
 */
promptsRouter.get('/serve/:name', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name } = req.params;
    const version = req.query['version'] ? parseInt(req.query['version'] as string, 10) : undefined;
    const env = req.query['env'] as string | undefined;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const prompt = await promptService.getByName(name!);
    
    if (!prompt) {
      throw ApiError.notFound(`Prompt "${name}" not found`);
    }

    // Determine which version to return
    let targetVersion = version;
    if (!targetVersion && env) {
      if (env === 'production') {
        targetVersion = prompt.production_version ?? prompt.current_version;
      } else if (env === 'staging') {
        targetVersion = prompt.staging_version ?? prompt.current_version;
      }
    }
    if (!targetVersion) {
      targetVersion = prompt.current_version;
    }

    const versionData = await promptService.getVersion(prompt.prompt_id, targetVersion!);

    if (!versionData) {
      throw ApiError.notFound(`Version ${targetVersion} not found for prompt "${name}"`);
    }

    res.json({
      success: true,
      data: {
        name: prompt.name,
        display_name: prompt.display_name,
        version: versionData.version,
        content: versionData.content,
        variables: versionData.variables,
        macros: versionData.macros,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /serve/{name}/render:
 *   post:
 *     summary: Serve prompt with variable injection
 *     tags: [Prompt Serving]
 *     parameters:
 *       - in: path
 *         name: name
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               variables:
 *                 type: object
 *               version:
 *                 type: integer
 *               env:
 *                 type: string
 *                 enum: [production, staging, development]
 *     responses:
 *       200:
 *         description: Rendered prompt
 */
promptsRouter.post('/serve/:name/render', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name } = req.params;
    const { variables = {}, version, env } = req.body;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);

    const prompt = await promptService.getByName(name!);
    
    if (!prompt) {
      throw ApiError.notFound(`Prompt "${name}" not found`);
    }

    // Determine which version to render
    let targetVersion = version;
    if (!targetVersion && env) {
      if (env === 'production') {
        targetVersion = prompt.production_version ?? prompt.current_version;
      } else if (env === 'staging') {
        targetVersion = prompt.staging_version ?? prompt.current_version;
      }
    }

    const rendered = await promptService.render(prompt.prompt_id, {
      version: targetVersion,
      variables,
      expand_macros: true,
    });

    res.json({
      success: true,
      data: {
        content: rendered,
        name: prompt.name,
        version: targetVersion ?? prompt.current_version,
      },
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// FEW-SHOT EXAMPLE ENDPOINTS
// =============================================

/**
 * @swagger
 * /prompts/{promptId}/examples:
 *   post:
 *     summary: Add a few-shot example to a prompt
 *     tags: [Few-Shot Examples]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             required: [name, output]
 *             properties:
 *               name:
 *                 type: string
 *               input:
 *                 type: object
 *               output:
 *                 type: string
 *               order_num:
 *                 type: integer
 *               is_active:
 *                 type: boolean
 *     responses:
 *       201:
 *         description: Example created
 */
promptsRouter.post('/prompts/:promptId/examples', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = CreateExampleSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const exampleService = new ExampleService(projectId);

    // Verify prompt exists
    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const example = await exampleService.create(promptId!, parseResult.data);

    logger.info({ exampleId: example.example_id, promptId }, 'Example created');

    res.status(201).json({
      success: true,
      data: example,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/examples:
 *   get:
 *     summary: List few-shot examples for a prompt
 *     tags: [Few-Shot Examples]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: active_only
 *         schema:
 *           type: boolean
 *     responses:
 *       200:
 *         description: List of examples
 */
promptsRouter.get('/prompts/:promptId/examples', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const activeOnly = req.query['active_only'] === 'true';

    const projectId = getProjectId(req);
    const exampleService = new ExampleService(projectId);

    const examples = await exampleService.listByPromptId(promptId!, activeOnly);

    res.json({
      success: true,
      data: examples,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/examples/{exampleId}:
 *   patch:
 *     summary: Update a few-shot example
 *     tags: [Few-Shot Examples]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: exampleId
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
 *             properties:
 *               name:
 *                 type: string
 *               input:
 *                 type: object
 *               output:
 *                 type: string
 *               order_num:
 *                 type: integer
 *               is_active:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Example updated
 */
promptsRouter.patch('/prompts/:promptId/examples/:exampleId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { exampleId } = req.params;
    const parseResult = UpdateExampleSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const exampleService = new ExampleService(projectId);

    const existing = await exampleService.getById(exampleId!);
    if (!existing) {
      throw ApiError.notFound(`Example ${exampleId} not found`);
    }

    await exampleService.update(exampleId!, parseResult.data);
    const example = await exampleService.getById(exampleId!);

    res.json({
      success: true,
      data: example,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/examples/{exampleId}:
 *   delete:
 *     summary: Delete a few-shot example
 *     tags: [Few-Shot Examples]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: path
 *         name: exampleId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Example deleted
 */
promptsRouter.delete('/prompts/:promptId/examples/:exampleId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { exampleId } = req.params;

    const projectId = getProjectId(req);
    const exampleService = new ExampleService(projectId);

    const existing = await exampleService.getById(exampleId!);
    if (!existing) {
      throw ApiError.notFound(`Example ${exampleId} not found`);
    }

    await exampleService.delete(exampleId!);

    res.json({
      success: true,
      message: 'Example deleted successfully',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/examples/reorder:
 *   post:
 *     summary: Reorder few-shot examples
 *     tags: [Few-Shot Examples]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             required: [example_ids]
 *             properties:
 *               example_ids:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: uuid
 *     responses:
 *       200:
 *         description: Examples reordered
 */
promptsRouter.post('/prompts/:promptId/examples/reorder', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = ReorderExamplesSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const exampleService = new ExampleService(projectId);

    await exampleService.reorder(promptId!, parseResult.data);

    res.json({
      success: true,
      message: 'Examples reordered successfully',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/examples/format:
 *   get:
 *     summary: Get formatted few-shot section for injection
 *     tags: [Few-Shot Examples]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [chat, completion, xml, json]
 *       - in: query
 *         name: max_examples
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Formatted few-shot section
 */
promptsRouter.get('/prompts/:promptId/examples/format', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const format = (req.query['format'] as 'chat' | 'completion' | 'xml' | 'json') || 'chat';
    const maxExamples = req.query['max_examples'] ? parseInt(req.query['max_examples'] as string, 10) : undefined;

    const projectId = getProjectId(req);
    const exampleService = new ExampleService(projectId);

    const formatted = await exampleService.generateFewShotSection(promptId!, format, maxExamples);

    res.json({
      success: true,
      data: {
        content: formatted,
        format,
      },
    });
  } catch (error) {
    next(error);
  }
});

// =============================================
// MACRO RESOLUTION ENDPOINTS
// =============================================

/**
 * @swagger
 * /prompts/{promptId}/preview:
 *   post:
 *     summary: Preview prompt with macro expansion
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             properties:
 *               version:
 *                 type: integer
 *               variables:
 *                 type: object
 *     responses:
 *       200:
 *         description: Preview with expanded macros
 */
promptsRouter.post('/prompts/:promptId/preview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const { version, variables = {} } = req.body;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const macroResolver = new MacroResolver(projectId);
    const variableTransformer = new VariableTransformer();

    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    let versionData = prompt;
    if (version) {
      const specificVersion = await promptService.getVersion(promptId!, version);
      if (!specificVersion) {
        throw ApiError.notFound(`Version ${version} not found for prompt ${promptId}`);
      }
      versionData = { ...prompt, content: specificVersion.content, variables: specificVersion.variables };
    }

    // Expand macros
    let content = versionData.content;
    try {
      content = await macroResolver.resolve(content, variables);
    } catch (err) {
      if (err instanceof CircularDependencyError) {
        throw ApiError.badRequest(`Circular dependency: ${err.path.join(' → ')}`);
      }
      throw err;
    }

    // Apply variable transformations
    const result = variableTransformer.render(content, variables, versionData.variables);

    res.json({
      success: true,
      data: {
        content: result.content,
        prompt_id: promptId,
        version: version ?? prompt.current_version,
        valid: result.valid,
        errors: result.errors,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/validate:
 *   post:
 *     summary: Validate prompt macros and variables
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               variables:
 *                 type: object
 *     responses:
 *       200:
 *         description: Validation result
 */
promptsRouter.post('/prompts/:promptId/validate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const { variables = {} } = req.body;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const macroResolver = new MacroResolver(projectId);
    const variableTransformer = new VariableTransformer();

    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    // Validate macros
    const macroValidation = await macroResolver.validate(prompt.content);

    // Validate variables
    const variableResult = variableTransformer.render(prompt.content, variables, prompt.variables);

    // Check for missing required variables
    const extractedVars = variableTransformer.extractVariables(prompt.content);
    const definedVars = new Set(prompt.variables.map((v: { name: string }) => v.name));
    const undefinedVars = extractedVars.filter(v => !definedVars.has(v));

    res.json({
      success: true,
      data: {
        valid: macroValidation.valid && variableResult.valid && undefinedVars.length === 0,
        macros: {
          valid: macroValidation.valid,
          issues: macroValidation.issues,
        },
        variables: {
          valid: variableResult.valid,
          errors: variableResult.errors,
          undefined_variables: undefinedVars,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/dependency-graph:
 *   get:
 *     summary: Get macro dependency graph
 *     tags: [Prompts]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Dependency graph
 */
promptsRouter.get('/prompts/:promptId/dependency-graph', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const macroResolver = new MacroResolver(projectId);

    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    // Build dependency graph from root
    const graph = await macroResolver.buildDependencyGraph(prompt.name);

    res.json({
      success: true,
      data: graph,
    });
  } catch (error) {
    next(error);
  }
});


// =============================================
// DEPLOYMENT ENDPOINTS
// =============================================

/**
 * @swagger
 * /prompts/{promptId}/deploy:
 *   post:
 *     summary: Deploy a prompt version to an environment
 *     description: |
 *       Deploys a specific version to production, staging, or development.
 *       Supports canary deployments with traffic percentage.
 *     tags: [Deployment]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             required: [version, environment]
 *             properties:
 *               version:
 *                 type: integer
 *                 minimum: 1
 *               environment:
 *                 type: string
 *                 enum: [production, staging, development]
 *               traffic_percentage:
 *                 type: integer
 *                 minimum: 0
 *                 maximum: 100
 *                 default: 100
 *           example:
 *             version: 5
 *             environment: "production"
 *             traffic_percentage: 100
 *     responses:
 *       201:
 *         description: Deployment successful
 *       404:
 *         description: Prompt or version not found
 */
promptsRouter.post('/prompts/:promptId/deploy', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const parseResult = DeployPromptSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId);
    const deploymentService = new DeploymentService(projectId, userId);

    // Verify prompt exists
    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    // Verify version exists
    const version = await promptService.getVersion(promptId!, parseResult.data.version);
    if (!version) {
      throw ApiError.notFound(`Version ${parseResult.data.version} not found for prompt ${promptId}`);
    }

    const deployment = await deploymentService.deploy(promptId!, parseResult.data);

    res.status(201).json({
      success: true,
      data: deployment,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/deployments:
 *   get:
 *     summary: List deployment history for a prompt
 *     tags: [Deployment]
 *     parameters:
 *       - in: path
 *         name: promptId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: List of deployments
 */
promptsRouter.get('/prompts/:promptId/deployments', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;

    const projectId = getProjectId(req);
    const promptService = new PromptService(projectId);
    const deploymentService = new DeploymentService(projectId);

    // Verify prompt exists
    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const deployments = await deploymentService.listDeployments(promptId!);
    const stats = await deploymentService.getDeploymentStats(promptId!);

    res.json({
      success: true,
      data: {
        deployments,
        stats,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/deployments/rollback:
 *   post:
 *     summary: Rollback to previous deployment
 *     tags: [Deployment]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             required: [environment]
 *             properties:
 *               environment:
 *                 type: string
 *                 enum: [production, staging, development]
 *     responses:
 *       200:
 *         description: Rollback successful
 */
promptsRouter.post('/prompts/:promptId/deployments/rollback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const { environment } = req.body;

    if (!environment || !['production', 'staging', 'development'].includes(environment)) {
      throw ApiError.badRequest('Invalid environment');
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId);
    const deploymentService = new DeploymentService(projectId, userId);

    // Verify prompt exists
    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    const deployment = await deploymentService.rollback(promptId!, environment);

    res.json({
      success: true,
      data: deployment,
      message: `Rolled back to version ${deployment.version}`,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /prompts/{promptId}/canary:
 *   patch:
 *     summary: Update canary deployment traffic percentage
 *     tags: [Deployment]
 *     parameters:
 *       - in: path
 *         name: promptId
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
 *             required: [environment, traffic_percentage]
 *             properties:
 *               environment:
 *                 type: string
 *                 enum: [production, staging, development]
 *               traffic_percentage:
 *                 type: integer
 *                 minimum: 0
 *                 maximum: 100
 *     responses:
 *       200:
 *         description: Canary traffic updated
 */
promptsRouter.patch('/prompts/:promptId/canary', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { promptId } = req.params;
    const { environment, traffic_percentage } = req.body;

    if (!environment || !['production', 'staging', 'development'].includes(environment)) {
      throw ApiError.badRequest('Invalid environment');
    }

    const parseResult = UpdateCanarySchema.safeParse({ traffic_percentage });
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid traffic percentage', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const userId = (req as any).userId || 'system';
    const promptService = new PromptService(projectId);
    const deploymentService = new DeploymentService(projectId, userId);

    // Verify prompt exists
    const prompt = await promptService.getById(promptId!);
    if (!prompt) {
      throw ApiError.notFound(`Prompt ${promptId} not found`);
    }

    await deploymentService.updateCanaryTraffic(promptId!, environment, parseResult.data);

    res.json({
      success: true,
      message: `Canary traffic updated to ${traffic_percentage}%`,
    });
  } catch (error) {
    next(error);
  }
});
