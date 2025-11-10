import { v4 as uuidv4 } from 'uuid';
import { IEventBus } from '../../infrastructure/event-bus/event-bus.interface';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { Logger } from '../../infrastructure/logger/logger';
import { CreateOrderRequest, OrderStatus } from '../../types/models';
import { DomainEvent, EventType, OrderCreatedEvent } from '../../types/events';

/**
 * Order Service
 * Handles order creation and management
 */
export class OrderService {
  private logger: Logger;

  constructor(
    private eventBus: IEventBus,
    private db: DatabaseClient
  ) {
    this.logger = new Logger('OrderService');
  }

  /**
   * Create a new order
   */
  async createOrder(request: CreateOrderRequest): Promise<string> {
    const orderId = uuidv4();
    const correlationId = uuidv4();

    this.logger.info('Creating new order', { orderId, customerId: request.customerId });

    try {
      // Calculate total amount
      const totalAmount = request.items.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
      );

      // Store order in database using transaction
      await this.db.transaction(async (client) => {
        // Insert order
        await client.query(
          `INSERT INTO orders (id, customer_id, status, total_amount, metadata)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            orderId,
            request.customerId,
            OrderStatus.PENDING,
            totalAmount,
            JSON.stringify({ shippingAddress: request.shippingAddress }),
          ]
        );

        // Insert order items
        for (const item of request.items) {
          await client.query(
            `INSERT INTO order_items (id, order_id, product_id, quantity, price)
             VALUES ($1, $2, $3, $4, $5)`,
            [uuidv4(), orderId, item.productId, item.quantity, item.price]
          );
        }
      });

      // Publish OrderCreated event
      const orderCreatedEvent: OrderCreatedEvent = {
        id: uuidv4(),
        type: EventType.ORDER_CREATED,
        timestamp: new Date(),
        correlationId,
        version: 1,
        payload: {
          orderId,
          customerId: request.customerId,
          items: request.items,
          totalAmount,
          shippingAddress: request.shippingAddress,
        },
      };

      await this.eventBus.publish(orderCreatedEvent);

      this.logger.info('Order created successfully', { orderId, correlationId });

      return orderId;
    } catch (error) {
      this.logger.error('Failed to create order', error);
      throw error;
    }
  }

  /**
   * Get order by ID
   */
  async getOrder(orderId: string): Promise<any> {
    try {
      const result = await this.db.query(
        `SELECT o.*,
                json_agg(
                  json_build_object(
                    'productId', oi.product_id,
                    'quantity', oi.quantity,
                    'price', oi.price
                  )
                ) as items
         FROM orders o
         LEFT JOIN order_items oi ON o.id = oi.order_id
         WHERE o.id = $1
         GROUP BY o.id`,
        [orderId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const order = result.rows[0];
      return {
        id: order.id,
        customerId: order.customer_id,
        status: order.status,
        totalAmount: parseFloat(order.total_amount),
        items: order.items,
        shippingAddress: order.metadata?.shippingAddress,
        createdAt: order.created_at,
        updatedAt: order.updated_at,
      };
    } catch (error) {
      this.logger.error('Failed to get order', error);
      throw error;
    }
  }

  /**
   * Get orders by customer ID
   */
  async getOrdersByCustomer(customerId: string, limit: number = 50): Promise<any[]> {
    try {
      const result = await this.db.query(
        `SELECT * FROM orders
         WHERE customer_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [customerId, limit]
      );

      return result.rows.map(order => ({
        id: order.id,
        customerId: order.customer_id,
        status: order.status,
        totalAmount: parseFloat(order.total_amount),
        createdAt: order.created_at,
        updatedAt: order.updated_at,
      }));
    } catch (error) {
      this.logger.error('Failed to get customer orders', error);
      throw error;
    }
  }

  /**
   * Cancel an order (if possible)
   */
  async cancelOrder(orderId: string, reason: string): Promise<boolean> {
    try {
      const order = await this.getOrder(orderId);

      if (!order) {
        throw new Error('Order not found');
      }

      // Only allow cancellation of pending orders
      if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.PAYMENT_PROCESSING) {
        throw new Error(`Cannot cancel order in status: ${order.status}`);
      }

      // Update order status
      await this.db.query(
        'UPDATE orders SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
        [OrderStatus.CANCELLED, orderId]
      );

      // Publish OrderCancelled event
      const cancelledEvent: DomainEvent = {
        id: uuidv4(),
        type: EventType.ORDER_CANCELLED,
        timestamp: new Date(),
        correlationId: orderId,
        version: 1,
        payload: {
          orderId,
          reason,
        },
      };

      await this.eventBus.publish(cancelledEvent);

      this.logger.info('Order cancelled', { orderId, reason });

      return true;
    } catch (error) {
      this.logger.error('Failed to cancel order', error);
      throw error;
    }
  }
}
