/**
 * MCP API Routes
 * Phase 3.5: REST endpoints for MCP data and analytics
 */

import { Router, Request, Response, NextFunction } from 'express';
import { MCPAnalyticsService } from '../services/mcp/mcp-analytics.service.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';

const router = Router();
const mcpAnalyticsService = new MCPAnalyticsService();

/**
 * Helper to parse date range from query params
 */
function parseDateRange(req: Request): { startTime: Date; endTime: Date } {
  const now = new Date();
  const defaultStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); // 7 days ago
  
  const startTime = req.query.start_time 
    ? new Date(req.query.start_time as string) 
    : defaultStart;
  const endTime = req.query.end_time 
    ? new Date(req.query.end_time as string) 
    : now;

  if (isNaN(startTime.getTime()) || isNaN(endTime.getTime())) {
    throw ApiError.badRequest('Invalid date format. Use ISO 8601 format.');
  }

  return { startTime, endTime };
}

/**
 * @swagger
 * /api/v1/analytics/mcp/overview:
 *   get:
 *     summary: Get MCP usage overview
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: MCP overview analytics
 */
router.get('/analytics/mcp/overview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);

    const overview = await mcpAnalyticsService.getOverview(projectId, startTime, endTime);
    res.json(overview);
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/analytics/mcp/usage:
 *   get:
 *     summary: Get MCP usage summary with tool calls, time patterns, and cost breakdown
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: MCP usage summary
 */
router.get('/analytics/mcp/usage', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);

    const usageSummary = await mcpAnalyticsService.getUsageSummary(projectId, startTime, endTime);
    res.json(usageSummary);
  } catch (error) {
    next(error);
  }
});


/**
 * @swagger
 * /api/v1/analytics/mcp/tools:
 *   get:
 *     summary: Get MCP tools usage list
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: List of MCP tools with usage stats
 */
router.get('/analytics/mcp/tools', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const limit = parseInt(req.query.limit as string) || 50;

    const tools = await mcpAnalyticsService.getToolsList(projectId, startTime, endTime, limit);
    res.json({ tools });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/analytics/mcp/tools/{tool_name}:
 *   get:
 *     summary: Get specific MCP tool analytics
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: path
 *         name: tool_name
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: server_name
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: Tool analytics details
 */
router.get('/analytics/mcp/tools/:tool_name', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const toolName = req.params.tool_name;
    const serverName = req.query.server_name as string | undefined;

    if (!toolName) {
      throw ApiError.badRequest('Tool name is required');
    }

    const analytics = await mcpAnalyticsService.getToolAnalytics(
      projectId, 
      toolName, 
      serverName ?? null, 
      startTime, 
      endTime
    );
    res.json(analytics);
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/analytics/mcp/resources:
 *   get:
 *     summary: Get MCP resource access analytics
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Resource access analytics
 */
router.get('/analytics/mcp/resources', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const limit = parseInt(req.query.limit as string) || 50;

    const resources = await mcpAnalyticsService.getResourceAnalytics(projectId, startTime, endTime, limit);
    res.json({ resources });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/analytics/mcp/prompts:
 *   get:
 *     summary: Get MCP prompt usage analytics
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Prompt usage analytics
 */
router.get('/analytics/mcp/prompts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const limit = parseInt(req.query.limit as string) || 50;

    const prompts = await mcpAnalyticsService.getPromptAnalytics(projectId, startTime, endTime, limit);
    res.json({ prompts });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/analytics/mcp/errors:
 *   get:
 *     summary: Get MCP error analytics
 *     tags: [MCP Analytics]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: server_name
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: MCP error analytics
 */
router.get('/analytics/mcp/errors', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const serverName = req.query.server_name as string | undefined;
    const enhanced = req.query.enhanced === 'true';

    if (enhanced) {
      const errors = await mcpAnalyticsService.getEnhancedErrorAnalytics(projectId, startTime, endTime, serverName);
      res.json(errors);
    } else {
      const errors = await mcpAnalyticsService.getErrorAnalytics(projectId, startTime, endTime, serverName);
      res.json({ errors });
    }
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/mcp/servers:
 *   get:
 *     summary: Get list of MCP servers
 *     tags: [MCP]
 *     parameters:
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: List of MCP servers
 */
router.get('/mcp/servers', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);

    const servers = await mcpAnalyticsService.getServersList(projectId, startTime, endTime);
    res.json({ servers });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/mcp/servers/{server_name}:
 *   get:
 *     summary: Get full MCP server detail (info + tools + resources + prompts)
 *     tags: [MCP]
 *     parameters:
 *       - in: path
 *         name: server_name
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_time
 *       - in: query
 *         name: end_time
 *     responses:
 *       200:
 *         description: Server detail with tools, resources, prompts
 */
router.get('/mcp/servers/:server_name', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const serverName = req.params.server_name ? decodeURIComponent(req.params.server_name) : '';

    if (!serverName) {
      throw ApiError.badRequest('Server name is required');
    }

    const detail = await mcpAnalyticsService.getServerDetail(projectId, serverName, startTime, endTime);
    res.json(detail);
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/mcp/servers/{server_name}/tools:
 *   get:
 *     summary: Get tools for a specific MCP server
 *     tags: [MCP]
 *     parameters:
 *       - in: path
 *         name: server_name
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: List of tools for the server
 */
router.get('/mcp/servers/:server_name/tools', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const serverName = req.params.server_name;

    if (!serverName) {
      throw ApiError.badRequest('Server name is required');
    }

    const tools = await mcpAnalyticsService.getServerTools(projectId, serverName, startTime, endTime);
    res.json({ tools });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/mcp/servers/{server_name}/resources:
 *   get:
 *     summary: Get resources for a specific MCP server
 *     tags: [MCP]
 *     parameters:
 *       - in: path
 *         name: server_name
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: List of resources for the server
 */
router.get('/mcp/servers/:server_name/resources', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const serverName = req.params.server_name;

    if (!serverName) {
      throw ApiError.badRequest('Server name is required');
    }

    const resources = await mcpAnalyticsService.getServerResources(projectId, serverName, startTime, endTime);
    res.json({ resources });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /api/v1/mcp/servers/{server_name}/prompts:
 *   get:
 *     summary: Get prompts for a specific MCP server
 *     tags: [MCP]
 *     parameters:
 *       - in: path
 *         name: server_name
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: List of prompts for the server
 */
router.get('/mcp/servers/:server_name/prompts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = getProjectId(req);
    const { startTime, endTime } = parseDateRange(req);
    const serverName = req.params.server_name;

    if (!serverName) {
      throw ApiError.badRequest('Server name is required');
    }

    const prompts = await mcpAnalyticsService.getServerPrompts(projectId, serverName, startTime, endTime);
    res.json({ prompts });
  } catch (error) {
    next(error);
  }
});

export default router;
