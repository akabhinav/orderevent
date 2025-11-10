import { Kafka, Producer, Consumer, EachMessagePayload } from 'kafkajs';
import { DomainEvent, EventType } from '../../types/events';
import { IEventBus, EventBusConfig } from './event-bus.interface';
import { Logger } from '../logger/logger';

/**
 * Kafka Implementation of Event Bus
 * High-throughput event streaming for 200k orders/sec
 */
export class KafkaEventBus implements IEventBus {
  private kafka: Kafka;
  private producer: Producer;
  private consumers: Map<string, Consumer> = new Map();
  private connected: boolean = false;
  private logger: Logger;

  constructor(private config: EventBusConfig) {
    this.kafka = new Kafka({
      clientId: config.clientId,
      brokers: config.brokers,
      connectionTimeout: config.connectionTimeout || 10000,
      requestTimeout: config.requestTimeout || 30000,
      retry: {
        maxRetryTime: config.retry?.maxRetryTime || 30000,
        initialRetryTime: config.retry?.initialRetryTime || 300,
        retries: config.retry?.retries || 8,
      },
    });

    this.producer = this.kafka.producer({
      allowAutoTopicCreation: true,
      transactionTimeout: 30000,
      maxInFlightRequests: 5,
      idempotent: true,
      compression: 1, // GZIP compression
    });

    this.logger = new Logger('KafkaEventBus');
  }

  async connect(): Promise<void> {
    try {
      await this.producer.connect();
      this.connected = true;
      this.logger.info('Kafka Event Bus connected successfully');
    } catch (error) {
      this.logger.error('Failed to connect to Kafka', error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    try {
      await this.producer.disconnect();

      // Disconnect all consumers
      for (const [groupId, consumer] of this.consumers.entries()) {
        await consumer.disconnect();
        this.logger.info(`Consumer ${groupId} disconnected`);
      }

      this.connected = false;
      this.logger.info('Kafka Event Bus disconnected');
    } catch (error) {
      this.logger.error('Error disconnecting from Kafka', error);
      throw error;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  async publish(event: DomainEvent): Promise<void> {
    if (!this.connected) {
      throw new Error('Event Bus is not connected');
    }

    const topic = this.getTopicForEvent(event.type);

    try {
      await this.producer.send({
        topic,
        messages: [
          {
            key: event.correlationId,
            value: JSON.stringify(event),
            headers: {
              'event-type': event.type,
              'correlation-id': event.correlationId,
              'timestamp': event.timestamp.toISOString(),
            },
          },
        ],
      });

      this.logger.debug(`Published event ${event.type}`, {
        eventId: event.id,
        correlationId: event.correlationId,
      });
    } catch (error) {
      this.logger.error(`Failed to publish event ${event.type}`, error);
      throw error;
    }
  }

  async subscribe(
    eventTypes: EventType[],
    handler: (event: DomainEvent) => Promise<void>,
    groupId: string
  ): Promise<void> {
    if (this.consumers.has(groupId)) {
      this.logger.warn(`Consumer group ${groupId} already exists`);
      return;
    }

    const consumer = this.kafka.consumer({
      groupId,
      sessionTimeout: 30000,
      heartbeatInterval: 3000,
      maxBytesPerPartition: 1048576, // 1MB
      retry: {
        retries: 10,
      },
    });

    try {
      await consumer.connect();

      // Subscribe to topics for the event types
      const topics = eventTypes.map(type => this.getTopicForEvent(type));
      const uniqueTopics = [...new Set(topics)];

      for (const topic of uniqueTopics) {
        await consumer.subscribe({ topic, fromBeginning: false });
      }

      await consumer.run({
        partitionsConsumedConcurrently: 3,
        eachMessage: async (payload: EachMessagePayload) => {
          await this.handleMessage(payload, handler, eventTypes);
        },
      });

      this.consumers.set(groupId, consumer);
      this.logger.info(`Subscribed to events: ${eventTypes.join(', ')} with group ${groupId}`);
    } catch (error) {
      this.logger.error(`Failed to subscribe consumer group ${groupId}`, error);
      throw error;
    }
  }

  private async handleMessage(
    payload: EachMessagePayload,
    handler: (event: DomainEvent) => Promise<void>,
    eventTypes: EventType[]
  ): Promise<void> {
    const { topic, partition, message } = payload;

    try {
      if (!message.value) {
        this.logger.warn('Received message with no value');
        return;
      }

      const event = JSON.parse(message.value.toString()) as DomainEvent;
      event.timestamp = new Date(event.timestamp); // Convert string to Date

      // Filter events by type
      if (!eventTypes.includes(event.type)) {
        return;
      }

      this.logger.debug(`Processing event ${event.type}`, {
        topic,
        partition,
        offset: message.offset,
        eventId: event.id,
      });

      await handler(event);

      this.logger.debug(`Successfully processed event ${event.type}`, {
        eventId: event.id,
      });
    } catch (error) {
      this.logger.error('Error processing message', {
        topic,
        partition,
        offset: message.offset,
        error,
      });

      // In production, implement dead letter queue here
      throw error;
    }
  }

  private getTopicForEvent(eventType: EventType): string {
    // Map event types to topics for better organization
    if (eventType.startsWith('order.')) return 'order-events';
    if (eventType.startsWith('payment.')) return 'payment-events';
    if (eventType.startsWith('inventory.')) return 'inventory-events';
    if (eventType.startsWith('shipping.')) return 'shipping-events';
    if (eventType.startsWith('saga.')) return 'saga-events';

    return 'general-events';
  }
}
