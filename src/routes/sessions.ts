import { Router, Request, Response, NextFunction } from 'express';
import { SessionService } from '../services/session.service.js';
import { 
  CreateSessionSchema, 
  UpdateSessionSchema,
  SessionQuerySchema,
} from '../domain/session.js';
import { ApiError } from '../middleware/error.js';
import { getProjectId } from '../middleware/auth.js';
import { logger } from '../lib/logger.js';

export const sessionsRouter = Router();

// =============================================
// SESSION ENDPOINTS
// =============================================

/**
 * @swagger
 * /sessions:
 *   get:
 *     summary: List sessions
 *     description: |
 *       Query sessions with optional filters for user, status, and time range.
 *       Results are paginated and sorted by last activity (newest first).
 *     tags: [Sessions]
 *     parameters:
 *       - in: query
 *         name: user_id
 *         schema:
 *           type: string
 *         description: Filter by user ID
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [active, ended]
 *         description: Filter by session status
 *       - in: query
 *         name: start_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter sessions started after this time
 *       - in: query
 *         name: end_time
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter sessions started before this time
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *           maximum: 100
 *         description: Maximum number of sessions to return
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: Number of sessions to skip
 *       - in: query
 *         name: sort_by
 *         schema:
 *           type: string
 *           enum: [started_at, last_activity]
 *           default: last_activity
 *         description: Sort field
 *       - in: query
 *         name: sort_order
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *           default: desc
 *         description: Sort order
 *     responses:
 *       200:
 *         description: List of sessions
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Session'
 *                 pagination:
 *                   $ref: '#/components/schemas/Pagination'
 */
sessionsRouter.get('/sessions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = SessionQuerySchema.safeParse(req.query);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid query parameters', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);
    const { sessions, total } = await sessionService.list(parseResult.data);

    res.json({
      success: true,
      data: sessions,
      pagination: {
        total,
        limit: parseResult.data.limit,
        offset: parseResult.data.offset,
        has_more: parseResult.data.offset + sessions.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /sessions/{sessionId}:
 *   get:
 *     summary: Get session by ID
 *     description: Retrieves a session by ID with full details including metadata and statistics.
 *     tags: [Sessions]
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The session ID
 *     responses:
 *       200:
 *         description: Session details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Session'
 *       404:
 *         description: Session not found
 */
sessionsRouter.get('/sessions/:sessionId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sessionId } = req.params;
    
    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);

    const session = await sessionService.getById(sessionId!);
    
    if (!session) {
      throw ApiError.notFound(`Session ${sessionId} not found`);
    }

    res.json({
      success: true,
      data: session,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /sessions:
 *   post:
 *     summary: Create a new session
 *     description: Creates a new session for tracking multi-turn conversations.
 *     tags: [Sessions]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               session_id:
 *                 type: string
 *                 format: uuid
 *                 description: Optional custom session ID
 *               name:
 *                 type: string
 *                 example: "Customer Support Chat"
 *               user_id:
 *                 type: string
 *                 example: "user-123"
 *               metadata:
 *                 type: object
 *                 example: {"channel": "web", "language": "en"}
 *     responses:
 *       201:
 *         description: Session created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/Session'
 *       400:
 *         description: Invalid request body
 */
sessionsRouter.post('/sessions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parseResult = CreateSessionSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);
    const session = await sessionService.create(parseResult.data);

    logger.info({ sessionId: session.session_id }, 'Session created');

    res.status(201).json({
      success: true,
      data: session,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /sessions/{sessionId}:
 *   patch:
 *     summary: Update a session
 *     description: Update a session's name or metadata.
 *     tags: [Sessions]
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The session ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               metadata:
 *                 type: object
 *     responses:
 *       200:
 *         description: Session updated successfully
 *       404:
 *         description: Session not found
 */
sessionsRouter.patch('/sessions/:sessionId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sessionId } = req.params;
    
    const parseResult = UpdateSessionSchema.safeParse(req.body);
    
    if (!parseResult.success) {
      throw ApiError.badRequest('Invalid request body', parseResult.error.format());
    }

    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);
    
    // Check if session exists
    const existing = await sessionService.getById(sessionId!);
    if (!existing) {
      throw ApiError.notFound(`Session ${sessionId} not found`);
    }

    await sessionService.update(sessionId!, parseResult.data);

    // Get updated session
    const session = await sessionService.getById(sessionId!);

    logger.info({ sessionId }, 'Session updated');

    res.json({
      success: true,
      data: session,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /sessions/{sessionId}/traces:
 *   get:
 *     summary: Get session traces
 *     description: Retrieves all traces associated with a session, ordered by start time.
 *     tags: [Sessions]
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The session ID
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Maximum number of traces to return
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *         description: Number of traces to skip
 *     responses:
 *       200:
 *         description: Session traces
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Trace'
 *                 pagination:
 *                   $ref: '#/components/schemas/Pagination'
 *       404:
 *         description: Session not found
 */
sessionsRouter.get('/sessions/:sessionId/traces', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sessionId } = req.params;
    const limit = Math.min(Number(req.query['limit']) || 50, 100);
    const offset = Number(req.query['offset']) || 0;
    
    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);

    // Check if session exists
    const session = await sessionService.getById(sessionId!);
    if (!session) {
      throw ApiError.notFound(`Session ${sessionId} not found`);
    }

    const { traces, total } = await sessionService.getTraces(sessionId!, limit, offset);

    res.json({
      success: true,
      data: traces,
      pagination: {
        total,
        limit,
        offset,
        has_more: offset + traces.length < total,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /sessions/{sessionId}/messages:
 *   get:
 *     summary: Get session messages
 *     description: Retrieves the conversation messages for a session in chronological order.
 *     tags: [Sessions]
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The session ID
 *     responses:
 *       200:
 *         description: Session messages
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       trace_id:
 *                         type: string
 *                       role:
 *                         type: string
 *                         enum: [user, assistant, system]
 *                       content:
 *                         type: string
 *                       timestamp:
 *                         type: string
 *                         format: date-time
 *                       tokens:
 *                         type: integer
 *       404:
 *         description: Session not found
 */
sessionsRouter.get('/sessions/:sessionId/messages', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sessionId } = req.params;
    
    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);

    // Check if session exists
    const session = await sessionService.getById(sessionId!);
    if (!session) {
      throw ApiError.notFound(`Session ${sessionId} not found`);
    }

    const messages = await sessionService.getMessages(sessionId!);

    res.json({
      success: true,
      data: messages,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @swagger
 * /sessions/{sessionId}/stats:
 *   get:
 *     summary: Get session statistics
 *     description: Returns aggregated statistics for a session including turns, tokens, cost, and response times.
 *     tags: [Sessions]
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: The session ID
 *     responses:
 *       200:
 *         description: Session statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     session_id:
 *                       type: string
 *                     trace_count:
 *                       type: integer
 *                     total_tokens:
 *                       type: integer
 *                     total_cost:
 *                       type: number
 *                     avg_response_time_ms:
 *                       type: number
 *                     duration_ms:
 *                       type: integer
 *       404:
 *         description: Session not found
 */
sessionsRouter.get('/sessions/:sessionId/stats', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sessionId } = req.params;
    
    const projectId = getProjectId(req);
    const sessionService = new SessionService(projectId);

    // Check if session exists
    const session = await sessionService.getById(sessionId!);
    if (!session) {
      throw ApiError.notFound(`Session ${sessionId} not found`);
    }

    const stats = await sessionService.getStats(sessionId!);

    res.json({
      success: true,
      data: stats,
    });
  } catch (error) {
    next(error);
  }
});

