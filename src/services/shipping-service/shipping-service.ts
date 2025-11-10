import { v4 as uuidv4 } from 'uuid';
import { IEventBus } from '../../infrastructure/event-bus/event-bus.interface';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { Logger } from '../../infrastructure/logger/logger';
import {
  DomainEvent,
  EventType,
  ShippingScheduledEvent,
  ShippingFailedEvent,
} from '../../types/events';
import { ShipmentStatus } from '../../types/models';

/**
 * Shipping Service
 * Handles shipment scheduling and tracking
 */
export class ShippingService {
  private logger: Logger;

  constructor(
    private eventBus: IEventBus,
    private db: DatabaseClient
  ) {
    this.logger = new Logger('ShippingService');
  }

  /**
   * Start listening to shipping events
   */
  async start(): Promise<void> {
    await this.eventBus.subscribe(
      [EventType.SHIPPING_SCHEDULED, EventType.SHIPPING_DISPATCHED],
      this.handleEvent.bind(this),
      'shipping-service-group'
    );

    this.logger.info('Shipping Service started and listening to events');
  }

  /**
   * Handle incoming shipping events
   */
  private async handleEvent(event: DomainEvent): Promise<void> {
    try {
      switch (event.type) {
        case EventType.SHIPPING_SCHEDULED:
          await this.scheduleShipping(event as ShippingScheduledEvent);
          break;

        case EventType.SHIPPING_DISPATCHED:
          await this.dispatchShipment(event);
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
   * Schedule shipping for an order
   */
  private async scheduleShipping(event: ShippingScheduledEvent): Promise<void> {
    const { shipmentId, orderId, trackingNumber, carrier, estimatedDelivery } = event.payload;

    this.logger.info('Scheduling shipping', {
      shipmentId,
      orderId,
      trackingNumber,
      carrier,
    });

    try {
      // Get order details including shipping address
      const orderResult = await this.db.query('SELECT * FROM orders WHERE id = $1', [orderId]);

      if (orderResult.rows.length === 0) {
        throw new Error('Order not found');
      }

      const order = orderResult.rows[0];
      const shippingAddress = order.metadata?.shippingAddress;

      if (!shippingAddress) {
        throw new Error('Shipping address not found');
      }

      // Simulate carrier API integration
      const shipmentSuccess = await this.simulateCarrierIntegration(
        orderId,
        shippingAddress,
        carrier
      );

      if (shipmentSuccess) {
        // Create shipment record
        await this.db.query(
          `INSERT INTO shipments (id, order_id, status, tracking_number, carrier, shipping_address)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            shipmentId,
            orderId,
            ShipmentStatus.SCHEDULED,
            trackingNumber,
            carrier,
            JSON.stringify(shippingAddress),
          ]
        );

        // Update order status
        await this.db.query(
          `UPDATE orders
           SET status = 'SHIPPING_SCHEDULED', updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [orderId]
        );

        this.logger.info('Shipping scheduled successfully', {
          shipmentId,
          orderId,
          trackingNumber,
        });

        // Already published SHIPPING_SCHEDULED event from saga
        // In real implementation, we would publish a confirmation event here
      } else {
        throw new Error('Carrier integration failed');
      }
    } catch (error) {
      this.logger.error('Shipping scheduling failed', error);

      // Publish ShippingFailed event
      const failedEvent: ShippingFailedEvent = {
        id: uuidv4(),
        type: EventType.SHIPPING_FAILED,
        timestamp: new Date(),
        correlationId: event.correlationId,
        causationId: event.id,
        version: 1,
        payload: {
          orderId,
          reason: error instanceof Error ? error.message : 'Unknown error',
        },
      };

      await this.eventBus.publish(failedEvent);
    }
  }

  /**
   * Dispatch shipment (mark as in transit)
   */
  private async dispatchShipment(event: DomainEvent): Promise<void> {
    const { shipmentId, orderId } = event.payload;

    this.logger.info('Dispatching shipment', { shipmentId, orderId });

    try {
      await this.db.query(
        `UPDATE shipments
         SET status = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [ShipmentStatus.IN_TRANSIT, shipmentId]
      );

      // Update order status
      await this.db.query(
        `UPDATE orders
         SET status = 'SHIPPED', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [orderId]
      );

      this.logger.info('Shipment dispatched successfully', { shipmentId, orderId });
    } catch (error) {
      this.logger.error('Failed to dispatch shipment', error);
      throw error;
    }
  }

  /**
   * Simulate carrier API integration
   * In production, integrate with FedEx, UPS, DHL, etc.
   */
  private async simulateCarrierIntegration(
    orderId: string,
    shippingAddress: any,
    carrier: string
  ): Promise<boolean> {
    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 50));

    // Simulate 98% success rate
    return Math.random() > 0.02;
  }

  /**
   * Get shipment by order ID
   */
  async getShipmentByOrderId(orderId: string): Promise<any> {
    try {
      const result = await this.db.query(
        'SELECT * FROM shipments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
        [orderId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const shipment = result.rows[0];
      return {
        id: shipment.id,
        orderId: shipment.order_id,
        status: shipment.status,
        trackingNumber: shipment.tracking_number,
        carrier: shipment.carrier,
        shippingAddress: shipment.shipping_address,
        createdAt: shipment.created_at,
        updatedAt: shipment.updated_at,
      };
    } catch (error) {
      this.logger.error('Failed to get shipment', error);
      throw error;
    }
  }

  /**
   * Track shipment by tracking number
   */
  async trackShipment(trackingNumber: string): Promise<any> {
    try {
      const result = await this.db.query(
        'SELECT * FROM shipments WHERE tracking_number = $1',
        [trackingNumber]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const shipment = result.rows[0];
      return {
        trackingNumber: shipment.tracking_number,
        status: shipment.status,
        carrier: shipment.carrier,
        estimatedDelivery: shipment.estimated_delivery,
        updatedAt: shipment.updated_at,
      };
    } catch (error) {
      this.logger.error('Failed to track shipment', error);
      throw error;
    }
  }

  /**
   * Update shipment status (for simulation/testing)
   */
  async updateShipmentStatus(shipmentId: string, status: ShipmentStatus): Promise<void> {
    try {
      await this.db.query(
        `UPDATE shipments
         SET status = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2`,
        [status, shipmentId]
      );

      this.logger.info('Shipment status updated', { shipmentId, status });
    } catch (error) {
      this.logger.error('Failed to update shipment status', error);
      throw error;
    }
  }
}
