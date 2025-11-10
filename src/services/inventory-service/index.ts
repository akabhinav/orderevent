import dotenv from 'dotenv';
import { KafkaEventBus } from '../../infrastructure/event-bus/kafka-event-bus';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { InventoryService } from './inventory-service';
import { Logger } from '../../infrastructure/logger/logger';

dotenv.config();

const logger = new Logger('InventoryServiceMain');

/**
 * Inventory Service Entry Point
 */
async function main() {
  logger.info('Starting Inventory Service...');

  const eventBus = new KafkaEventBus({
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    clientId: 'inventory-service',
  });

  const db = new DatabaseClient();

  try {
    // Connect to event bus
    await eventBus.connect();

    // Start Inventory Service
    const inventoryService = new InventoryService(eventBus, db);
    await inventoryService.start();

    logger.info('Inventory Service started successfully');

    // Handle graceful shutdown
    process.on('SIGINT', async () => {
      logger.info('Shutting down Inventory Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      logger.info('Shutting down Inventory Service...');
      await eventBus.disconnect();
      await db.close();
      process.exit(0);
    });
  } catch (error) {
    logger.error('Failed to start Inventory Service', error);
    process.exit(1);
  }
}

main();
