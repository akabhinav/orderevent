import dotenv from 'dotenv';
import { KafkaEventBus } from '../../infrastructure/event-bus/kafka-event-bus';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { SagaOrchestrator } from '../../saga/saga-orchestrator';
import { Logger } from '../../infrastructure/logger/logger';

dotenv.config();

const logger = new Logger('OrderServiceMain');

/**
 * Order Service Entry Point
 * Runs the Saga Orchestrator
 */
async function main() {
  logger.info('Starting Order Service...');

  const eventBus = new KafkaEventBus({
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    clientId: 'order-service',
  });

  const db = new DatabaseClient();

  try {
    // Connect to event bus
    await eventBus.connect();

    // Start Saga Orchestrator
    const sagaOrchestrator = new SagaOrchestrator(eventBus, db);
    await sagaOrchestrator.start();

    logger.info('Order Service started successfully');

    // Handle graceful shutdown
    process.on('SIGINT', async () => {
      logger.info('Shutting down Order Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      logger.info('Shutting down Order Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });
  } catch (error) {
    logger.error('Failed to start Order Service', error);
    process.exit(1);
  }
}

main();
