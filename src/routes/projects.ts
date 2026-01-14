import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';
import { query, insert } from '../db/clickhouse.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';

// Type for project query result
interface ProjectRow {
  project_id: string;
  name: string;
  display_name: string;
  description: string;
  owner_id: string;
  team_members: string[];
  settings: string;
  api_keys: string[];
  status: string;
  created_at: string;
  updated_at: string;
  trace_count?: number;
  session_count?: number;
  total_cost?: number;
  last_activity?: string;
  first_activity?: string;
}

const projectsRouter = Router();

// Validation schemas
const CreateProjectSchema = z.object({
  name: z.string().min(1).max(100),
  display_name: z.string().min(1).max(200),
  description: z.string().max(500).optional(),
  team_members: z.array(z.string()).optional(),
  settings: z.record(z.any()).optional()
});

const UpdateProjectSchema = z.object({
  display_name: z.string().min(1).max(200).optional(),
  description: z.string().max(500).optional(),
  team_members: z.array(z.string()).optional(),
  settings: z.record(z.any()).optional()
});

const ProjectQuerySchema = z.object({
  limit: z.coerce.number().min(1).max(100).default(20),
  offset: z.coerce.number().min(0).default(0),
  status: z.enum(['active', 'inactive', 'archived']).optional()
});

/**
 * @swagger
 * /api/v1/projects:
 *   get:
 *     summary: List projects
 *     tags: [Projects]
 *     security:
 *       - ApiKeyAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *           default: 20
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           minimum: 0
 *           default: 0
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, inactive, archived]
 *     responses:
 *       200:
 *         description: List of projects
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Project'
 *                 pagination:
 *                   $ref: '#/components/schemas/Pagination'
 */
projectsRouter.get('/projects', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = ProjectQuerySchema.safeParse(req.query);
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const { limit, offset, status } = parseResult.data;

    // Build query conditions
    const conditions = ['1=1'];
    const params: Record<string, any> = { limit, offset };

    if (status) {
      conditions.push('status = {status:String}');
      params.status = status;
    }

    // Get projects with basic stats
    const projectsQuery = `
      SELECT 
        p.project_id AS project_id,
        p.name AS name,
        p.display_name AS display_name,
        p.description AS description,
        p.owner_id AS owner_id,
        p.team_members AS team_members,
        p.settings AS settings,
        p.api_keys AS api_keys,
        p.status AS status,
        p.created_at AS created_at,
        p.updated_at AS updated_at,
        count(DISTINCT t.trace_id) as trace_count,
        count(DISTINCT s.session_id) as session_count,
        sum(t.total_cost) as total_cost,
        max(t.start_time) as last_activity
      FROM projects p
      LEFT JOIN traces t ON p.project_id = t.project_id AND t.start_time >= now() - INTERVAL 30 DAY
      LEFT JOIN sessions s ON p.project_id = s.project_id AND s.start_time >= now() - INTERVAL 30 DAY
      WHERE ${conditions.join(' AND ')}
      GROUP BY p.project_id, p.name, p.display_name, p.description, p.owner_id, 
               p.team_members, p.settings, p.api_keys, p.status, p.created_at, p.updated_at
      ORDER BY p.updated_at DESC
      LIMIT {limit:UInt32} OFFSET {offset:UInt32}
    `;

    const projects = await query<ProjectRow>(projectsQuery, params);

    // Get total count
    const countQuery = `
      SELECT count() as total
      FROM projects
      WHERE ${conditions.join(' AND ')}
    `;
    
    const countResult = await query<{ total: number }>(countQuery, 
      Object.fromEntries(Object.entries(params).filter(([key]) => key !== 'limit' && key !== 'offset'))
    );

    const total = countResult[0]?.total || 0;

    res.json({
      data: projects.map((project: ProjectRow) => ({
        ...project,
        settings: project.settings ? JSON.parse(project.settings) : {},
        stats: {
          trace_count: Number(project.trace_count) || 0,
          session_count: Number(project.session_count) || 0,
          total_cost: Number(project.total_cost) || 0,
          last_activity: project.last_activity
        }
      })),
      pagination: {
        limit,
        offset,
        total,
        has_more: offset + limit < total
      }
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/projects:
 *   post:
 *     summary: Create a new project
 *     tags: [Projects]
 *     security:
 *       - ApiKeyAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - display_name
 *             properties:
 *               name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 100
 *                 description: Unique project identifier (slug)
 *               display_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 200
 *                 description: Human-readable project name
 *               description:
 *                 type: string
 *                 maxLength: 500
 *               team_members:
 *                 type: array
 *                 items:
 *                   type: string
 *               settings:
 *                 type: object
 *     responses:
 *       201:
 *         description: Project created successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Project'
 */
projectsRouter.post('/projects', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateProjectSchema.safeParse(req.body);
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const { name, display_name, description, team_members, settings } = parseResult.data;

    // Check if project name already exists
    const existingProject = await query<{ project_id: string }>(
      'SELECT project_id FROM projects WHERE name = {name:String}',
      { name }
    );

    if (existingProject.length > 0) {
      throw ApiError.conflict('Project name already exists');
    }

    const projectId = uuidv4();
    const now = new Date();

    // Generate initial API keys
    const prodApiKey = `int_${projectId}_prod_${uuidv4().split('-')[0]}`;
    const testApiKey = `int_${projectId}_test_${uuidv4().split('-')[0]}`;

    const project = {
      project_id: projectId,
      name,
      display_name,
      description: description || '',
      owner_id: req.project?.projectId || 'system', // Use project context from auth
      team_members: team_members || [],
      settings: JSON.stringify(settings || {}),
      api_keys: [prodApiKey, testApiKey],
      status: 'active' as const,
      created_at: now.toISOString().replace('T', ' ').replace('Z', ''),
      updated_at: now.toISOString().replace('T', ' ').replace('Z', '')
    };

    await insert('projects', [project]);

    logger.info({ projectId, name }, 'Project created');

    res.status(201).json({
      ...project,
      settings: settings || {},
      api_keys: [
        { key: prodApiKey, type: 'production', created_at: now },
        { key: testApiKey, type: 'test', created_at: now }
      ]
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/projects/{projectId}:
 *   get:
 *     summary: Get project details
 *     tags: [Projects]
 *     security:
 *       - ApiKeyAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Project details
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Project'
 *       404:
 *         description: Project not found
 */
projectsRouter.get('/projects/:projectId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    const projectQuery = `
      SELECT 
        p.project_id AS project_id,
        p.name AS name,
        p.display_name AS display_name,
        p.description AS description,
        p.owner_id AS owner_id,
        p.team_members AS team_members,
        p.settings AS settings,
        p.api_keys AS api_keys,
        p.status AS status,
        p.created_at AS created_at,
        p.updated_at AS updated_at,
        count(DISTINCT t.trace_id) as trace_count,
        count(DISTINCT s.session_id) as session_count,
        sum(t.total_cost) as total_cost,
        max(t.start_time) as last_activity,
        min(t.start_time) as first_activity
      FROM projects p
      LEFT JOIN traces t ON p.project_id = t.project_id
      LEFT JOIN sessions s ON p.project_id = s.session_id
      WHERE p.project_id = {projectId:UUID}
      GROUP BY p.project_id, p.name, p.display_name, p.description, p.owner_id, 
               p.team_members, p.settings, p.api_keys, p.status, p.created_at, p.updated_at
    `;

    const projects = await query<ProjectRow>(projectQuery, { projectId });

    if (projects.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    const project = projects[0]!;

    res.json({
      ...project,
      settings: project.settings ? JSON.parse(project.settings) : {},
      stats: {
        trace_count: Number(project.trace_count) || 0,
        session_count: Number(project.session_count) || 0,
        total_cost: Number(project.total_cost) || 0,
        last_activity: project.last_activity,
        first_activity: project.first_activity
      }
    });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/projects/{projectId}:
 *   put:
 *     summary: Update project
 *     tags: [Projects]
 *     security:
 *       - ApiKeyAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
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
 *               display_name:
 *                 type: string
 *                 minLength: 1
 *                 maxLength: 200
 *               description:
 *                 type: string
 *                 maxLength: 500
 *               team_members:
 *                 type: array
 *                 items:
 *                   type: string
 *               settings:
 *                 type: object
 *     responses:
 *       200:
 *         description: Project updated successfully
 *       404:
 *         description: Project not found
 */
projectsRouter.put('/projects/:projectId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const parseResult = UpdateProjectSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const updates = parseResult.data;

    // Check if project exists
    const existingProject = await query<{ project_id: string }>(
      'SELECT project_id FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (existingProject.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    // Build update query
    const setClauses = [];
    const params: Record<string, any> = { projectId };

    if (updates.display_name) {
      setClauses.push('display_name = {display_name:String}');
      params.display_name = updates.display_name;
    }

    if (updates.description !== undefined) {
      setClauses.push('description = {description:String}');
      params.description = updates.description;
    }

    if (updates.team_members) {
      setClauses.push('team_members = {team_members:Array(String)}');
      params.team_members = updates.team_members;
    }

    if (updates.settings) {
      setClauses.push('settings = {settings:String}');
      params.settings = JSON.stringify(updates.settings);
    }

    setClauses.push('updated_at = {updated_at:DateTime64(3)}');
    params.updated_at = new Date().toISOString().replace('T', ' ').replace('Z', '');

    if (setClauses.length === 0) {
      res.json({ message: 'No updates provided' });
      return;
    }

    const updateQuery = `
      ALTER TABLE projects 
      UPDATE ${setClauses.join(', ')}
      WHERE project_id = {projectId:UUID}
    `;

    await query(updateQuery, params);

    logger.info({ projectId }, 'Project updated');

    res.json({ message: 'Project updated successfully' });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/projects/{projectId}:
 *   delete:
 *     summary: Delete project (soft delete)
 *     tags: [Projects]
 *     security:
 *       - ApiKeyAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Project deleted successfully
 *       404:
 *         description: Project not found
 */
projectsRouter.delete('/projects/:projectId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    // Check if project exists
    const existingProject = await query<{ project_id: string }>(
      'SELECT project_id FROM projects WHERE project_id = {projectId:UUID}',
      { projectId }
    );

    if (existingProject.length === 0) {
      throw ApiError.notFound('Project not found');
    }

    // Soft delete by updating status
    const updateQuery = `
      ALTER TABLE projects 
      UPDATE status = 'archived', updated_at = {updated_at:DateTime64(3)}
      WHERE project_id = {projectId:UUID}
    `;

    await query(updateQuery, {
      projectId,
      updated_at: new Date().toISOString().replace('T', ' ').replace('Z', '')
    });

    logger.info({ projectId }, 'Project deleted (archived)');

    res.json({ message: 'Project deleted successfully' });

  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * components:
 *   schemas:
 *     Project:
 *       type: object
 *       properties:
 *         project_id:
 *           type: string
 *           format: uuid
 *         name:
 *           type: string
 *         display_name:
 *           type: string
 *         description:
 *           type: string
 *         owner_id:
 *           type: string
 *         team_members:
 *           type: array
 *           items:
 *             type: string
 *         settings:
 *           type: object
 *         api_keys:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               key:
 *                 type: string
 *               type:
 *                 type: string
 *               created_at:
 *                 type: string
 *                 format: date-time
 *         status:
 *           type: string
 *           enum: [active, inactive, archived]
 *         created_at:
 *           type: string
 *           format: date-time
 *         updated_at:
 *           type: string
 *           format: date-time
 *         stats:
 *           type: object
 *           properties:
 *             trace_count:
 *               type: integer
 *             session_count:
 *               type: integer
 *             total_cost:
 *               type: number
 *             last_activity:
 *               type: string
 *               format: date-time
 */

export { projectsRouter };