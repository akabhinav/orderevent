import { Router, Request, Response } from 'express';
import { OrderService } from '../../services/order-service/order-service';
import { validateRequest, createOrderSchema } from '../middleware/validation';
import { Logger } from '../../infrastructure/logger/logger';

/**
 * Order API Routes
 */
export function createOrderRoutes(orderService: OrderService): Router {
  const router = Router();
  const logger = new Logger('OrderRoutes');

  /**
   * POST /api/orders - Create a new order
   */
  router.post('/', validateRequest(createOrderSchema), async (req: Request, res: Response) => {
    try {
      const orderId = await orderService.createOrder(req.body);

      logger.info('Order created via API', { orderId });

      res.status(201).json({
        success: true,
        data: {
          orderId,
          status: 'PENDING',
          message: 'Order created successfully and being processed',
        },
      });
    } catch (error) {
      logger.error('Error creating order via API', error);

      res.status(500).json({
        success: false,
        error: 'Failed to create order',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  /**
   * GET /api/orders/:orderId - Get order by ID
   */
  router.get('/:orderId', async (req: Request, res: Response) => {
    try {
      const { orderId } = req.params;
      const order = await orderService.getOrder(orderId);

      if (!order) {
        return res.status(404).json({
          success: false,
          error: 'Order not found',
        });
      }

      res.status(200).json({
        success: true,
        data: order,
      });
    } catch (error) {
      logger.error('Error getting order', error);

      res.status(500).json({
        success: false,
        error: 'Failed to get order',
      });
    }
  });

  /**
   * GET /api/orders/customer/:customerId - Get orders by customer
   */
  router.get('/customer/:customerId', async (req: Request, res: Response) => {
    try {
      const { customerId } = req.params;
      const limit = parseInt(req.query.limit as string) || 50;

      const orders = await orderService.getOrdersByCustomer(customerId, limit);

      res.status(200).json({
        success: true,
        data: orders,
        count: orders.length,
      });
    } catch (error) {
      logger.error('Error getting customer orders', error);

      res.status(500).json({
        success: false,
        error: 'Failed to get customer orders',
      });
    }
  });

  /**
   * POST /api/orders/:orderId/cancel - Cancel an order
   */
  router.post('/:orderId/cancel', async (req: Request, res: Response) => {
    try {
      const { orderId } = req.params;
      const { reason } = req.body;

      await orderService.cancelOrder(orderId, reason || 'Customer requested cancellation');

      res.status(200).json({
        success: true,
        message: 'Order cancelled successfully',
      });
    } catch (error) {
      logger.error('Error cancelling order', error);

      res.status(500).json({
        success: false,
        error: 'Failed to cancel order',
        message: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  });

  return router;
}
