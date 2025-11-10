import { Request, Response, NextFunction } from 'express';
import { RedisClient } from '../../infrastructure/cache/redis-client';

/**
 * Rate Limiter Middleware
 * Implements token bucket algorithm for rate limiting
 */
export class RateLimiter {
  constructor(
    private redis: RedisClient,
    private maxRequests: number = 1000,
    private windowSeconds: number = 60
  ) {}

  middleware() {
    return async (req: Request, res: Response, next: NextFunction) => {
      const clientId = req.ip || 'unknown';
      const key = `rate-limit:${clientId}`;

      try {
        const current = await this.redis.increment(key);

        if (current === 1) {
          await this.redis.expire(key, this.windowSeconds);
        }

        if (current > this.maxRequests) {
          return res.status(429).json({
            success: false,
            error: 'Too many requests',
            message: `Rate limit exceeded. Max ${this.maxRequests} requests per ${this.windowSeconds} seconds`,
          });
        }

        res.setHeader('X-RateLimit-Limit', this.maxRequests.toString());
        res.setHeader('X-RateLimit-Remaining', (this.maxRequests - current).toString());

        next();
      } catch (error) {
        // If Redis fails, allow the request to proceed
        next();
      }
    };
  }
}
