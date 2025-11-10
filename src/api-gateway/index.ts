import dotenv from 'dotenv';
import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import { register, collectDefaultMetrics, Counter, Histogram } from 'prom-client';
import { KafkaEventBus } from '../infrastructure/event-bus/kafka-event-bus';
import { DatabaseClient } from '../infrastructure/database/db-client';
import { RedisClient } from '../infrastructure/cache/redis-client';
import { OrderService } from '../services/order-service/order-service';
import { Logger } from '../infrastructure/logger/logger';
import { createOrderRoutes } from './routes/order-routes';
import { createHealthRoutes } from './routes/health-routes';
import { RateLimiter } from './middleware/rate-limiter';

dotenv.config();

const logger = new Logger('APIGateway');

/**
 * API Gateway
 * High-performance REST API for order management
 */
class APIGateway {
  private app: Express;
  private eventBus: KafkaEventBus;
  private db: DatabaseClient;
  private redis: RedisClient;
  private orderService: OrderService;

  // Metrics
  private requestCounter: Counter;
  private requestDuration: Histogram;

  constructor() {
    this.app = express();
    this.eventBus = new KafkaEventBus({
      brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
      clientId: 'api-gateway',
    });
    this.db = new DatabaseClient();
    this.redis = new RedisClient();
    this.orderService = new OrderService(this.eventBus, this.db);

    // Initialize metrics
    collectDefaultMetrics({ prefix: 'order_system_' });

    this.requestCounter = new Counter({
      name: 'order_system_http_requests_total',
      help: 'Total number of HTTP requests',
      labelNames: ['method', 'route', 'status'],
    });

    this.requestDuration = new Histogram({
      name: 'order_system_http_request_duration_seconds',
      help: 'Duration of HTTP requests in seconds',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 5],
    });
  }

  private setupMiddleware(): void {
    // Security middleware
    this.app.use(helmet());
    this.app.use(cors());
    this.app.use(compression());

    // Body parser
    this.app.use(express.json({ limit: '10mb' }));
    this.app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // Request logging and metrics
    this.app.use((req: Request, res: Response, next) => {
      const start = Date.now();

      res.on('finish', () => {
        const duration = (Date.now() - start) / 1000;
        const route = req.route?.path || req.path;

        this.requestCounter.inc({
          method: req.method,
          route,
          status: res.statusCode,
        });

        this.requestDuration.observe(
          {
            method: req.method,
            route,
            status: res.statusCode,
          },
          duration
        );

        logger.info('HTTP Request', {
          method: req.method,
          url: req.url,
          status: res.statusCode,
          duration: `${duration.toFixed(3)}s`,
        });
      });

      next();
    });

    // Rate limiting
    const rateLimiter = new RateLimiter(this.redis, 10000, 60); // 10k req/min
    this.app.use(rateLimiter.middleware());
  }

  private setupRoutes(): void {
    // Health routes
    this.app.use('/health', createHealthRoutes(this.db, this.redis, this.eventBus));

    // Metrics endpoint for Prometheus
    this.app.get('/metrics', async (req: Request, res: Response) => {
      res.set('Content-Type', register.contentType);
      res.end(await register.metrics());
    });

    // API routes
    this.app.use('/api/orders', createOrderRoutes(this.orderService));

    // Root endpoint
    this.app.get('/', (req: Request, res: Response) => {
      res.json({
        service: 'Order Management System',
        version: '1.0.0',
        architecture: 'Event-Driven Microservices with Saga Pattern',
        endpoints: {
          health: '/health',
          metrics: '/metrics',
          orders: '/api/orders',
        },
      });
    });

    // 404 handler
    this.app.use((req: Request, res: Response) => {
      res.status(404).json({
        success: false,
        error: 'Not Found',
        message: `Cannot ${req.method} ${req.url}`,
      });
    });

    // Error handler
    this.app.use((err: Error, req: Request, res: Response, next: any) => {
      logger.error('Unhandled error', err);

      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: process.env.NODE_ENV === 'development' ? err.message : 'Something went wrong',
      });
    });
  }

  async start(): Promise<void> {
    try {
      logger.info('Starting API Gateway...');

      // Connect to infrastructure
      await this.eventBus.connect();
      await this.redis.connect();

      logger.info('Connected to infrastructure services');

      // Setup middleware and routes
      this.setupMiddleware();
      this.setupRoutes();

      // Start HTTP server
      const port = parseInt(process.env.GATEWAY_PORT || '3000');
      this.app.listen(port, '0.0.0.0', () => {
        logger.info(`API Gateway started on port ${port}`);
        logger.info(`Health check: http://localhost:${port}/health`);
        logger.info(`Metrics: http://localhost:${port}/metrics`);
        logger.info(`API: http://localhost:${port}/api/orders`);
      });

      // Handle graceful shutdown
      process.on('SIGINT', () => this.shutdown());
      process.on('SIGTERM', () => this.shutdown());
    } catch (error) {
      logger.error('Failed to start API Gateway', error);
      process.exit(1);
    }
  }

  private async shutdown(): Promise<void> {
    logger.info('Shutting down API Gateway...');

    try {
      await this.eventBus.disconnect();
      await this.redis.disconnect();
      await this.db.close();

      logger.info('API Gateway shut down successfully');
      process.exit(0);
    } catch (error) {
      logger.error('Error during shutdown', error);
      process.exit(1);
    }
  }
}

// Start the API Gateway
const gateway = new APIGateway();
gateway.start();
