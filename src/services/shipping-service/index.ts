import dotenv from 'dotenv';
import { KafkaEventBus } from '../../infrastructure/event-bus/kafka-event-bus';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { ShippingService } from './shipping-service';
import { Logger } from '../../infrastructure/logger/logger';

dotenv.config();

const logger = new Logger('ShippingServiceMain');

/**
 * Shipping Service Entry Point
 */
async function main() {
  logger.info('Starting Shipping Service...');

  const eventBus = new KafkaEventBus({
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    clientId: 'shipping-service',
  });

  const db = new DatabaseClient();

  try {
    // Connect to event bus
    await eventBus.connect();

    // Start Shipping Service
    const shippingService = new ShippingService(eventBus, db);
    await shippingService.start();

    logger.info('Shipping Service started successfully');

    // Handle graceful shutdown
    process.on('SIGINT', async () => {
      logger.info('Shutting down Shipping Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      logger.info('Shutting down Shipping Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });
  } catch (error) {
    logger.error('Failed to start Shipping Service', error);
    process.exit(1);
  }
}

main();
