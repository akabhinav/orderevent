import dotenv from 'dotenv';
import { KafkaEventBus } from '../../infrastructure/event-bus/kafka-event-bus';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { PaymentService } from './payment-service';
import { Logger } from '../../infrastructure/logger/logger';

dotenv.config();

const logger = new Logger('PaymentServiceMain');

/**
 * Payment Service Entry Point
 */
async function main() {
  logger.info('Starting Payment Service...');

  const eventBus = new KafkaEventBus({
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    clientId: 'payment-service',
  });

  const db = new DatabaseClient();

  try {
    // Connect to event bus
    await eventBus.connect();

    // Start Payment Service
    const paymentService = new PaymentService(eventBus, db);
    await paymentService.start();

    logger.info('Payment Service started successfully');

    // Handle graceful shutdown
    process.on('SIGINT', async () => {
      logger.info('Shutting down Payment Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      logger.info('Shutting down Payment Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });
  } catch (error) {
    logger.error('Failed to start Payment Service', error);
    process.exit(1);
  }
}

main();
