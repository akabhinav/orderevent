import { Router, Request, Response } from 'express';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { RedisClient } from '../../infrastructure/cache/redis-client';
import { IEventBus } from '../../infrastructure/event-bus/event-bus.interface';

/**
 * Health Check Routes
 */
export function createHealthRoutes(
  db: DatabaseClient,
  redis: RedisClient,
  eventBus: IEventBus
): Router {
  const router = Router();

  /**
   * GET /health - Basic health check
   */
  router.get('/', async (req: Request, res: Response) => {
    res.status(200).json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      service: 'order-system-api',
    });
  });

  /**
   * GET /health/ready - Readiness check (all dependencies ready)
   */
  router.get('/ready', async (req: Request, res: Response) => {
    const health = {
      status: 'ready',
      timestamp: new Date().toISOString(),
      dependencies: {
        database: 'unknown',
        redis: 'unknown',
        eventBus: 'unknown',
      },
    };

    try {
      // Check database
      await db.query('SELECT 1');
      health.dependencies.database = 'connected';
    } catch (error) {
      health.dependencies.database = 'disconnected';
      health.status = 'not_ready';
    }

    try {
      // Check Redis
      await redis.get('health-check');
      health.dependencies.redis = 'connected';
    } catch (error) {
      health.dependencies.redis = 'disconnected';
      health.status = 'not_ready';
    }

    try {
      // Check Event Bus
      health.dependencies.eventBus = eventBus.isConnected() ? 'connected' : 'disconnected';
      if (!eventBus.isConnected()) {
        health.status = 'not_ready';
      }
    } catch (error) {
      health.dependencies.eventBus = 'error';
      health.status = 'not_ready';
    }

    const statusCode = health.status === 'ready' ? 200 : 503;
    res.status(statusCode).json(health);
  });

  /**
   * GET /health/live - Liveness check
   */
  router.get('/live', async (req: Request, res: Response) => {
    res.status(200).json({
      status: 'alive',
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
