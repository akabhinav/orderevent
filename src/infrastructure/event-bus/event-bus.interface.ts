import { DomainEvent, EventType } from '../../types/events';

/**
 * Event Bus Interface
 * Provides abstraction over messaging infrastructure (Kafka, RabbitMQ, etc.)
 */
export interface IEventBus {
  /**
   * Publish an event to the event bus
   */
  publish(event: DomainEvent): Promise<void>;

  /**
   * Subscribe to specific event types
   */
  subscribe(
    eventTypes: EventType[],
    handler: (event: DomainEvent) => Promise<void>,
    groupId: string
  ): Promise<void>;

  /**
   * Connect to the event bus
   */
  connect(): Promise<void>;

  /**
   * Disconnect from the event bus
   */
  disconnect(): Promise<void>;

  /**
   * Check if event bus is connected
   */
  isConnected(): boolean;
}

export interface EventBusConfig {
  brokers: string[];
  clientId: string;
  connectionTimeout?: number;
  requestTimeout?: number;
  retry?: {
    maxRetryTime?: number;
    initialRetryTime?: number;
    retries?: number;
  };
}
