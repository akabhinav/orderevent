import { v4 as uuidv4 } from 'uuid';
import { IEventBus } from '../../infrastructure/event-bus/event-bus.interface';
import { DatabaseClient } from '../../infrastructure/database/db-client';
import { Logger } from '../../infrastructure/logger/logger';
import {
  DomainEvent,
  EventType,
  PaymentRequestedEvent,
  PaymentProcessedEvent,
  PaymentFailedEvent,
} from '../../types/events';
import { PaymentStatus } from '../../types/models';

/**
 * Payment Service
 * Handles payment processing with event-driven architecture
 */
export class PaymentService {
  private logger: Logger;

  constructor(
    private eventBus: IEventBus,
    private db: DatabaseClient
  ) {
    this.logger = new Logger('PaymentService');
  }

  /**
   * Start listening to payment events
   */
  async start(): Promise<void> {
    await this.eventBus.subscribe(
      [EventType.PAYMENT_REQUESTED, EventType.PAYMENT_REFUNDED],
      this.handleEvent.bind(this),
      'payment-service-group'
    );

    this.logger.info('Payment Service started and listening to events');
  }

  /**
   * Handle incoming payment events
   */
  private async handleEvent(event: DomainEvent): Promise<void> {
    try {
      switch (event.type) {
        case EventType.PAYMENT_REQUESTED:
          await this.processPayment(event as PaymentRequestedEvent);
          break;

        case EventType.PAYMENT_REFUNDED:
          await this.processRefund(event);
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
   * Process payment for an order
   */
  private async processPayment(event: PaymentRequestedEvent): Promise<void> {
    const { paymentId, orderId, amount, customerId } = event.payload;

    this.logger.info('Processing payment', { paymentId, orderId, amount });

    try {
      // Store payment record
      await this.db.query(
        `INSERT INTO payments (id, order_id, amount, status, payment_method)
         VALUES ($1, $2, $3, $4, $5)`,
        [paymentId, orderId, amount, PaymentStatus.PROCESSING, 'CREDIT_CARD']
      );

      // Simulate payment processing (in production, integrate with payment gateway)
      const paymentSuccess = await this.simulatePaymentGateway(amount, customerId);

      if (paymentSuccess) {
        // Payment successful
        const transactionId = `TXN-${Date.now()}-${uuidv4().substring(0, 8)}`;

        await this.db.query(
          `UPDATE payments
           SET status = $1, transaction_id = $2, updated_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [PaymentStatus.COMPLETED, transactionId, paymentId]
        );

        // Update order status
        await this.db.query(
          `UPDATE orders
           SET status = 'PAYMENT_PROCESSING', updated_at = CURRENT_TIMESTAMP
           WHERE id = $1`,
          [orderId]
        );

        // Publish PaymentProcessed event
        const processedEvent: PaymentProcessedEvent = {
          id: uuidv4(),
          type: EventType.PAYMENT_PROCESSED,
          timestamp: new Date(),
          correlationId: event.correlationId,
          causationId: event.id,
          version: 1,
          payload: {
            paymentId,
            orderId,
            transactionId,
            amount,
          },
        };

        await this.eventBus.publish(processedEvent);

        this.logger.info('Payment processed successfully', {
          paymentId,
          orderId,
          transactionId,
        });
      } else {
        // Payment failed
        await this.handlePaymentFailure(paymentId, orderId, event, 'Payment gateway declined');
      }
    } catch (error) {
      this.logger.error('Payment processing error', error);
      await this.handlePaymentFailure(
        paymentId,
        orderId,
        event,
        'Payment processing exception'
      );
    }
  }

  /**
   * Handle payment failure
   */
  private async handlePaymentFailure(
    paymentId: string,
    orderId: string,
    originalEvent: DomainEvent,
    reason: string
  ): Promise<void> {
    // Update payment status
    await this.db.query(
      `UPDATE payments
       SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [PaymentStatus.FAILED, paymentId]
    );

    // Publish PaymentFailed event
    const failedEvent: PaymentFailedEvent = {
      id: uuidv4(),
      type: EventType.PAYMENT_FAILED,
      timestamp: new Date(),
      correlationId: originalEvent.correlationId,
      causationId: originalEvent.id,
      version: 1,
      payload: {
        paymentId,
        orderId,
        reason,
      },
    };

    await this.eventBus.publish(failedEvent);

    this.logger.error('Payment failed', { paymentId, orderId, reason });
  }

  /**
   * Process refund (compensation transaction)
   */
  private async processRefund(event: DomainEvent): Promise<void> {
    const { paymentId, orderId, amount } = event.payload;

    this.logger.info('Processing refund', { paymentId, orderId, amount });

    try {
      // Find original payment
      const result = await this.db.query(
        'SELECT * FROM payments WHERE order_id = $1 AND status = $2',
        [orderId, PaymentStatus.COMPLETED]
      );

      if (result.rows.length > 0) {
        const payment = result.rows[0];

        // Update payment status to refunded
        await this.db.query(
          `UPDATE payments
           SET status = $1, updated_at = CURRENT_TIMESTAMP
           WHERE id = $2`,
          [PaymentStatus.REFUNDED, payment.id]
        );

        this.logger.info('Refund processed successfully', {
          paymentId: payment.id,
          orderId,
        });
      } else {
        this.logger.warn('No payment found to refund', { orderId });
      }
    } catch (error) {
      this.logger.error('Refund processing error', error);
      throw error;
    }
  }

  /**
   * Simulate payment gateway interaction
   * In production, integrate with Stripe, PayPal, etc.
   */
  private async simulatePaymentGateway(amount: number, customerId: string): Promise<boolean> {
    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 100));

    // Simulate 95% success rate for demonstration
    // In production, this would be actual payment gateway integration
    return Math.random() > 0.05;
  }

  /**
   * Get payment by order ID
   */
  async getPaymentByOrderId(orderId: string): Promise<any> {
    try {
      const result = await this.db.query(
        'SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1',
        [orderId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      const payment = result.rows[0];
      return {
        id: payment.id,
        orderId: payment.order_id,
        amount: parseFloat(payment.amount),
        status: payment.status,
        transactionId: payment.transaction_id,
        paymentMethod: payment.payment_method,
        createdAt: payment.created_at,
        updatedAt: payment.updated_at,
      };
    } catch (error) {
      this.logger.error('Failed to get payment', error);
      throw error;
    }
  }
}
