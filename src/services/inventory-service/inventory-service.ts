import { v4 as uuidv4 } from 'uuid';
import { IEventBus } from '../../infrastructure/event-bus/event-bus.interface';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { Logger } from '../../infrastructure/logger/logger';
import {
  DomainEvent,
  EventType,
  InventoryReservedEvent,
  InventoryReservationFailedEvent,
  InventoryReleasedEvent,
} from '../../types/events';
import { InventoryReservationStatus } from '../../types/models';

/**
 * Inventory Service
 * Handles inventory management and reservations
 */
export class InventoryService {
  private logger: Logger;

  constructor(
    private eventBus: IEventBus,
    private db: DatabaseClient
  ) {
    this.logger = new Logger('InventoryService');
  }

  /**
   * Start listening to inventory events
   */
  async start(): Promise<void> {
    await this.eventBus.subscribe(
      [EventType.INVENTORY_RESERVED, EventType.INVENTORY_RELEASED],
      this.handleEvent.bind(this),
      'inventory-service-group'
    );

    this.logger.info('Inventory Service started and listening to events');
  }

  /**
   * Handle incoming inventory events
   */
  private async handleEvent(event: DomainEvent): Promise<void> {
    try {
      switch (event.type) {
        case EventType.INVENTORY_RESERVED:
          await this.reserveInventory(event as InventoryReservedEvent);
          break;

        case EventType.INVENTORY_RELEASED:
          await this.releaseInventory(event as InventoryReleasedEvent);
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
   * Reserve inventory for an order
   */
  private async reserveInventory(event: InventoryReservedEvent): Promise<void> {
    const { reservationId, orderId, items } = event.payload;

    this.logger.info('Reserving inventory', { reservationId, orderId, items });

    try {
      const failedItems: Array<{
        productId: string;
        requestedQuantity: number;
        availableQuantity: number;
      }> = [];

      // Use database transaction for atomic inventory reservation
      await this.db.transaction(async (client) => {
        for (const item of items) {
          // Check available inventory with row-level lock
          const inventoryResult = await client.query(
            `SELECT available_quantity, reserved_quantity
             FROM inventory
             WHERE product_id = $1
             FOR UPDATE`,
            [item.productId]
          );

          if (inventoryResult.rows.length === 0) {
            failedItems.push({
              productId: item.productId,
              requestedQuantity: item.quantity,
              availableQuantity: 0,
            });
            continue;
          }

          const inventory = inventoryResult.rows[0];
          const availableQuantity = inventory.available_quantity;

          if (availableQuantity < item.quantity) {
            failedItems.push({
              productId: item.productId,
              requestedQuantity: item.quantity,
              availableQuantity,
            });
            continue;
          }

          // Reserve inventory
          await client.query(
            `UPDATE inventory
             SET available_quantity = available_quantity - $1,
                 reserved_quantity = reserved_quantity + $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE product_id = $2`,
            [item.quantity, item.productId]
          );

          // Create reservation record
          await client.query(
            `INSERT INTO inventory_reservations
             (id, order_id, product_id, quantity, status, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              uuidv4(),
              orderId,
              item.productId,
              item.quantity,
              InventoryReservationStatus.RESERVED,
              new Date(Date.now() + 15 * 60 * 1000), // 15 minutes expiry
            ]
          );
        }

        if (failedItems.length > 0) {
          throw new Error('Insufficient inventory');
        }
      });

      // All items reserved successfully
      this.logger.info('Inventory reserved successfully', {
        reservationId,
        orderId,
      });

      // Already published the INVENTORY_RESERVED event from saga orchestrator
      // In real implementation, we would publish a confirmation event here
    } catch (error) {
      this.logger.error('Inventory reservation failed', error);

      // Publish InventoryReservationFailed event
      const failedEvent: InventoryReservationFailedEvent = {
        id: uuidv4(),
        type: EventType.INVENTORY_RESERVATION_FAILED,
        timestamp: new Date(),
        correlationId: event.correlationId,
        causationId: event.id,
        version: 1,
        payload: {
          orderId,
          reason: 'Insufficient inventory',
          failedItems: [],
        },
      };

      await this.eventBus.publish(failedEvent);
    }
  }

  /**
   * Release inventory (compensation transaction)
   */
  private async releaseInventory(event: InventoryReleasedEvent): Promise<void> {
    const { reservationId, orderId, items } = event.payload;

    this.logger.info('Releasing inventory', { reservationId, orderId });

    try {
      await this.db.transaction(async (client) => {
        // Get all reservations for this order
        const reservationsResult = await client.query(
          `SELECT * FROM inventory_reservations
           WHERE order_id = $1 AND status = $2`,
          [orderId, InventoryReservationStatus.RESERVED]
        );

        for (const reservation of reservationsResult.rows) {
          // Release inventory back to available
          await client.query(
            `UPDATE inventory
             SET available_quantity = available_quantity + $1,
                 reserved_quantity = reserved_quantity - $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE product_id = $2`,
            [reservation.quantity, reservation.product_id]
          );

          // Update reservation status
          await client.query(
            `UPDATE inventory_reservations
             SET status = $1
             WHERE id = $2`,
            [InventoryReservationStatus.RELEASED, reservation.id]
          );
        }
      });

      this.logger.info('Inventory released successfully', { orderId });
    } catch (error) {
      this.logger.error('Failed to release inventory', error);
      throw error;
    }
  }

  /**
   * Confirm inventory (convert reservation to permanent deduction)
   */
  async confirmInventory(orderId: string): Promise<void> {
    this.logger.info('Confirming inventory', { orderId });

    try {
      await this.db.transaction(async (client) => {
        // Update reservation status
        await client.query(
          `UPDATE inventory_reservations
           SET status = $1
           WHERE order_id = $2 AND status = $3`,
          [InventoryReservationStatus.CONFIRMED, orderId, InventoryReservationStatus.RESERVED]
        );

        // Reserved quantity is already deducted, so no need to update inventory
      });

      this.logger.info('Inventory confirmed successfully', { orderId });
    } catch (error) {
      this.logger.error('Failed to confirm inventory', error);
      throw error;
    }
  }

  /**
   * Get inventory for a product
   */
  async getInventory(productId: string): Promise<any> {
    try {
      const result = await this.db.query(
        'SELECT * FROM inventory WHERE product_id = $1',
        [productId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const inventory = result.rows[0];
      return {
        productId: inventory.product_id,
        availableQuantity: inventory.available_quantity,
        reservedQuantity: inventory.reserved_quantity,
        updatedAt: inventory.updated_at,
      };
    } catch (error) {
      this.logger.error('Failed to get inventory', error);
      throw error;
    }
  }

  /**
   * Update inventory quantity (admin operation)
   */
  async updateInventory(productId: string, quantity: number): Promise<void> {
    try {
      await this.db.query(
        `INSERT INTO inventory (product_id, available_quantity)
         VALUES ($1, $2)
         ON CONFLICT (product_id)
         DO UPDATE SET
           available_quantity = $2,
           updated_at = CURRENT_TIMESTAMP`,
        [productId, quantity]
      );

      this.logger.info('Inventory updated', { productId, quantity });
    } catch (error) {
      this.logger.error('Failed to update inventory', error);
      throw error;
    }
  }
}
