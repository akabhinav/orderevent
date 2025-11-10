import { v4 as uuidv4 } from 'uuid';
import { IEventBus } from '../infrastructure/event-bus/event-bus.interface';
import { DatabaseClient } from '../infrastructure/database/db-client';
import { Logger } from '../infrastructure/logger/logger';
import {
  DomainEvent,
  EventType,
  OrderCreatedEvent,
  PaymentProcessedEvent,
  PaymentFailedEvent,
  InventoryReservedEvent,
  InventoryReservationFailedEvent,
  ShippingScheduledEvent,
  ShippingFailedEvent,
} from '../types/events';
import { SagaStatus } from '../types/models';

/**
 * Saga Orchestrator
 * Implements the Saga pattern for distributed transaction management
 * Handles order workflow: Order -> Payment -> Inventory -> Shipping
 */
export class SagaOrchestrator {
  private logger: Logger;

  constructor(
    private eventBus: IEventBus,
    private db: DatabaseClient
  ) {
    this.logger = new Logger('SagaOrchestrator');
  }

  /**
   * Start listening to saga-related events
   */
  async start(): Promise<void> {
    await this.eventBus.subscribe(
      [
        EventType.ORDER_CREATED,
        EventType.PAYMENT_PROCESSED,
        EventType.PAYMENT_FAILED,
        EventType.INVENTORY_RESERVED,
        EventType.INVENTORY_RESERVATION_FAILED,
        EventType.SHIPPING_SCHEDULED,
        EventType.SHIPPING_FAILED,
      ],
      this.handleEvent.bind(this),
      'saga-orchestrator-group'
    );

    this.logger.info('Saga Orchestrator started and listening to events');
  }

  /**
   * Handle incoming events and orchestrate the saga
   */
  private async handleEvent(event: DomainEvent): Promise<void> {
    this.logger.info(`Handling event: ${event.type}`, {
      eventId: event.id,
      correlationId: event.correlationId,
    });

    try {
      switch (event.type) {
        case EventType.ORDER_CREATED:
          await this.handleOrderCreated(event as OrderCreatedEvent);
          break;

        case EventType.PAYMENT_PROCESSED:
          await this.handlePaymentProcessed(event as PaymentProcessedEvent);
          break;

        case EventType.PAYMENT_FAILED:
          await this.handlePaymentFailed(event as PaymentFailedEvent);
          break;

        case EventType.INVENTORY_RESERVED:
          await this.handleInventoryReserved(event as InventoryReservedEvent);
          break;

        case EventType.INVENTORY_RESERVATION_FAILED:
          await this.handleInventoryReservationFailed(event as InventoryReservationFailedEvent);
          break;

        case EventType.SHIPPING_SCHEDULED:
          await this.handleShippingScheduled(event as ShippingScheduledEvent);
          break;

        case EventType.SHIPPING_FAILED:
          await this.handleShippingFailed(event as ShippingFailedEvent);
          break;

        default:
          this.logger.warn(`Unhandled event type: ${event.type}`);
      }
    } catch (error) {
      this.logger.error(`Error handling event ${event.type}`, error);
      throw error;
    }
  }

  /**
   * Step 1: Order Created -> Initiate Payment
   */
  private async handleOrderCreated(event: OrderCreatedEvent): Promise<void> {
    const sagaId = uuidv4();
    const { orderId, customerId, totalAmount } = event.payload;

    // Create saga state
    await this.createSagaState(sagaId, orderId, 'PAYMENT_REQUESTED', event);

    // Publish payment requested event
    const paymentEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.PAYMENT_REQUESTED,
      timestamp: new Date(),
      correlationId: event.correlationId,
      causationId: event.id,
      version: 1,
      payload: {
        paymentId: uuidv4(),
        orderId,
        amount: totalAmount,
        customerId,
      },
    };

    await this.eventBus.publish(paymentEvent);
    this.logger.info('Payment requested for order', { orderId, sagaId });
  }

  /**
   * Step 2: Payment Processed -> Reserve Inventory
   */
  private async handlePaymentProcessed(event: PaymentProcessedEvent): Promise<void> {
    const { orderId } = event.payload;

    // Get saga state
    const sagaState = await this.getSagaStateByOrderId(orderId);
    if (!sagaState) {
      this.logger.error('Saga state not found for order', { orderId });
      return;
    }

    // Update saga state
    await this.updateSagaState(sagaState.saga_id, 'INVENTORY_RESERVE_REQUESTED', SagaStatus.IN_PROGRESS);

    // Get order details
    const orderResult = await this.db.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    const order = orderResult.rows[0];

    const itemsResult = await this.db.query('SELECT * FROM order_items WHERE order_id = $1', [orderId]);
    const items = itemsResult.rows;

    // Publish inventory reservation event
    const inventoryEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.INVENTORY_RESERVED,
      timestamp: new Date(),
      correlationId: event.correlationId,
      causationId: event.id,
      version: 1,
      payload: {
        reservationId: uuidv4(),
        orderId,
        items: items.map(item => ({
          productId: item.product_id,
          quantity: item.quantity,
        })),
      },
    };

    // Note: In real implementation, this would be a REQUEST event
    // and inventory service would respond with RESERVED or FAILED
    await this.eventBus.publish(inventoryEvent);
    this.logger.info('Inventory reservation requested for order', { orderId });
  }

  /**
   * Step 3: Inventory Reserved -> Schedule Shipping
   */
  private async handleInventoryReserved(event: InventoryReservedEvent): Promise<void> {
    const { orderId } = event.payload;

    const sagaState = await this.getSagaStateByOrderId(orderId);
    if (!sagaState) return;

    await this.updateSagaState(sagaState.saga_id, 'SHIPPING_SCHEDULE_REQUESTED', SagaStatus.IN_PROGRESS);

    // Get order details
    const orderResult = await this.db.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    const order = orderResult.rows[0];

    // Publish shipping scheduled event
    const shippingEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.SHIPPING_SCHEDULED,
      timestamp: new Date(),
      correlationId: event.correlationId,
      causationId: event.id,
      version: 1,
      payload: {
        shipmentId: uuidv4(),
        orderId,
        trackingNumber: `TRK-${Date.now()}`,
        carrier: 'FastShip',
        estimatedDelivery: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      },
    };

    await this.eventBus.publish(shippingEvent);
    this.logger.info('Shipping scheduled for order', { orderId });
  }

  /**
   * Step 4: Shipping Scheduled -> Complete Saga
   */
  private async handleShippingScheduled(event: ShippingScheduledEvent): Promise<void> {
    const { orderId } = event.payload;

    const sagaState = await this.getSagaStateByOrderId(orderId);
    if (!sagaState) return;

    // Complete saga
    await this.updateSagaState(sagaState.saga_id, 'COMPLETED', SagaStatus.COMPLETED);

    // Update order status
    await this.db.query(
      'UPDATE orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      ['CONFIRMED', orderId]
    );

    // Publish saga completed event
    const completedEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.SAGA_COMPLETED,
      timestamp: new Date(),
      correlationId: event.correlationId,
      causationId: event.id,
      version: 1,
      payload: {
        sagaId: sagaState.saga_id,
        orderId,
      },
    };

    await this.eventBus.publish(completedEvent);
    this.logger.info('Saga completed successfully', { orderId, sagaId: sagaState.saga_id });
  }

  /**
   * Compensation: Payment Failed -> Cancel Order
   */
  private async handlePaymentFailed(event: PaymentFailedEvent): Promise<void> {
    const { orderId, reason } = event.payload;

    const sagaState = await this.getSagaStateByOrderId(orderId);
    if (!sagaState) return;

    await this.compensateSaga(sagaState.saga_id, orderId, 'PAYMENT_FAILED', reason);
  }

  /**
   * Compensation: Inventory Reservation Failed -> Refund Payment
   */
  private async handleInventoryReservationFailed(event: InventoryReservationFailedEvent): Promise<void> {
    const { orderId, reason } = event.payload;

    const sagaState = await this.getSagaStateByOrderId(orderId);
    if (!sagaState) return;

    // Add compensation: Refund payment
    await this.addCompensation(sagaState.saga_id, {
      step: 'REFUND_PAYMENT',
      action: 'refund',
      payload: { orderId },
    });

    // Publish payment refund event
    const refundEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.PAYMENT_REFUNDED,
      timestamp: new Date(),
      correlationId: event.correlationId,
      causationId: event.id,
      version: 1,
      payload: {
        paymentId: uuidv4(),
        orderId,
        transactionId: 'COMPENSATE-' + Date.now(),
        amount: 0, // Get from order
      },
    };

    await this.eventBus.publish(refundEvent);
    await this.compensateSaga(sagaState.saga_id, orderId, 'INVENTORY_RESERVATION_FAILED', reason);
  }

  /**
   * Compensation: Shipping Failed -> Release Inventory + Refund Payment
   */
  private async handleShippingFailed(event: ShippingFailedEvent): Promise<void> {
    const { orderId, reason } = event.payload;

    const sagaState = await this.getSagaStateByOrderId(orderId);
    if (!sagaState) return;

    // Release inventory
    const releaseEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.INVENTORY_RELEASED,
      timestamp: new Date(),
      correlationId: event.correlationId,
      causationId: event.id,
      version: 1,
      payload: {
        reservationId: uuidv4(),
        orderId,
        items: [],
      },
    };

    await this.eventBus.publish(releaseEvent);
    await this.compensateSaga(sagaState.saga_id, orderId, 'SHIPPING_FAILED', reason);
  }

  // Helper methods
  private async createSagaState(
    sagaId: string,
    orderId: string,
    step: string,
    event: DomainEvent
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO saga_state (saga_id, order_id, current_step, status, payload, compensations)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [sagaId, orderId, step, SagaStatus.STARTED, JSON.stringify(event.payload), JSON.stringify([])]
    );
  }

  private async getSagaStateByOrderId(orderId: string): Promise<any> {
    const result = await this.db.query('SELECT * FROM saga_state WHERE order_id = $1', [orderId]);
    return result.rows[0];
  }

  private async updateSagaState(sagaId: string, step: string, status: SagaStatus): Promise<void> {
    await this.db.query(
      'UPDATE saga_state SET current_step = $1, status = $2, updated_at = CURRENT_TIMESTAMP WHERE saga_id = $3',
      [step, status, sagaId]
    );
  }

  private async addCompensation(sagaId: string, compensation: any): Promise<void> {
    await this.db.query(
      `UPDATE saga_state
       SET compensations = compensations || $1::jsonb,
           updated_at = CURRENT_TIMESTAMP
       WHERE saga_id = $2`,
      [JSON.stringify([compensation]), sagaId]
    );
  }

  private async compensateSaga(sagaId: string, orderId: string, failedStep: string, reason: string): Promise<void> {
    await this.updateSagaState(sagaId, failedStep, SagaStatus.COMPENSATING);

    // Update order status to FAILED
    await this.db.query(
      'UPDATE orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      ['FAILED', orderId]
    );

    // Publish saga failed event
    const failedEvent: DomainEvent = {
      id: uuidv4(),
      type: EventType.SAGA_FAILED,
      timestamp: new Date(),
      correlationId: orderId,
      version: 1,
      payload: {
        sagaId,
        orderId,
        reason,
        failedStep,
      },
    };

    await this.eventBus.publish(failedEvent);

    // Mark saga as compensated
    await this.updateSagaState(sagaId, failedStep, SagaStatus.COMPENSATED);

    this.logger.error('Saga failed and compensated', { sagaId, orderId, failedStep, reason });
  }
}
