/**
 * Event Types for Order System
 * Following Event-Driven Architecture patterns
 */

export enum EventType {
  // Order Events
  ORDER_CREATED = 'order.created',
  ORDER_CONFIRMED = 'order.confirmed',
  ORDER_CANCELLED = 'order.cancelled',
  ORDER_COMPLETED = 'order.completed',
  ORDER_FAILED = 'order.failed',

  // Payment Events
  PAYMENT_REQUESTED = 'payment.requested',
  PAYMENT_PROCESSED = 'payment.processed',
  PAYMENT_FAILED = 'payment.failed',
  PAYMENT_REFUNDED = 'payment.refunded',

  // Inventory Events
  INVENTORY_RESERVED = 'inventory.reserved',
  INVENTORY_RESERVATION_FAILED = 'inventory.reservation.failed',
  INVENTORY_RELEASED = 'inventory.released',
  INVENTORY_CONFIRMED = 'inventory.confirmed',

  // Shipping Events
  SHIPPING_SCHEDULED = 'shipping.scheduled',
  SHIPPING_FAILED = 'shipping.failed',
  SHIPPING_DISPATCHED = 'shipping.dispatched',
  SHIPPING_DELIVERED = 'shipping.delivered',

  // Saga Events
  SAGA_STARTED = 'saga.started',
  SAGA_COMPLETED = 'saga.completed',
  SAGA_FAILED = 'saga.failed',
  SAGA_COMPENSATING = 'saga.compensating',
  SAGA_COMPENSATED = 'saga.compensated',
}

export interface BaseEvent {
  id: string;
  type: EventType;
  timestamp: Date;
  correlationId: string;
  causationId?: string;
  version: number;
}

// Order Events
export interface OrderCreatedEvent extends BaseEvent {
  type: EventType.ORDER_CREATED;
  payload: {
    orderId: string;
    customerId: string;
    items: Array<{
      productId: string;
      quantity: number;
      price: number;
    }>;
    totalAmount: number;
    shippingAddress: {
      street: string;
      city: string;
      state: string;
      zipCode: string;
      country: string;
    };
  };
}

export interface OrderConfirmedEvent extends BaseEvent {
  type: EventType.ORDER_CONFIRMED;
  payload: {
    orderId: string;
    customerId: string;
  };
}

export interface OrderCancelledEvent extends BaseEvent {
  type: EventType.ORDER_CANCELLED;
  payload: {
    orderId: string;
    reason: string;
  };
}

export interface OrderFailedEvent extends BaseEvent {
  type: EventType.ORDER_FAILED;
  payload: {
    orderId: string;
    reason: string;
    step: string;
  };
}

// Payment Events
export interface PaymentRequestedEvent extends BaseEvent {
  type: EventType.PAYMENT_REQUESTED;
  payload: {
    paymentId: string;
    orderId: string;
    amount: number;
    customerId: string;
  };
}

export interface PaymentProcessedEvent extends BaseEvent {
  type: EventType.PAYMENT_PROCESSED;
  payload: {
    paymentId: string;
    orderId: string;
    transactionId: string;
    amount: number;
  };
}

export interface PaymentFailedEvent extends BaseEvent {
  type: EventType.PAYMENT_FAILED;
  payload: {
    paymentId: string;
    orderId: string;
    reason: string;
  };
}

export interface PaymentRefundedEvent extends BaseEvent {
  type: EventType.PAYMENT_REFUNDED;
  payload: {
    paymentId: string;
    orderId: string;
    transactionId: string;
    amount: number;
  };
}

// Inventory Events
export interface InventoryReservedEvent extends BaseEvent {
  type: EventType.INVENTORY_RESERVED;
  payload: {
    reservationId: string;
    orderId: string;
    items: Array<{
      productId: string;
      quantity: number;
    }>;
  };
}

export interface InventoryReservationFailedEvent extends BaseEvent {
  type: EventType.INVENTORY_RESERVATION_FAILED;
  payload: {
    orderId: string;
    reason: string;
    failedItems: Array<{
      productId: string;
      requestedQuantity: number;
      availableQuantity: number;
    }>;
  };
}

export interface InventoryReleasedEvent extends BaseEvent {
  type: EventType.INVENTORY_RELEASED;
  payload: {
    reservationId: string;
    orderId: string;
    items: Array<{
      productId: string;
      quantity: number;
    }>;
  };
}

// Shipping Events
export interface ShippingScheduledEvent extends BaseEvent {
  type: EventType.SHIPPING_SCHEDULED;
  payload: {
    shipmentId: string;
    orderId: string;
    trackingNumber: string;
    carrier: string;
    estimatedDelivery: Date;
  };
}

export interface ShippingFailedEvent extends BaseEvent {
  type: EventType.SHIPPING_FAILED;
  payload: {
    orderId: string;
    reason: string;
  };
}

// Saga Events
export interface SagaStartedEvent extends BaseEvent {
  type: EventType.SAGA_STARTED;
  payload: {
    sagaId: string;
    orderId: string;
    sagaType: string;
  };
}

export interface SagaCompletedEvent extends BaseEvent {
  type: EventType.SAGA_COMPLETED;
  payload: {
    sagaId: string;
    orderId: string;
  };
}

export interface SagaFailedEvent extends BaseEvent {
  type: EventType.SAGA_FAILED;
  payload: {
    sagaId: string;
    orderId: string;
    reason: string;
    failedStep: string;
  };
}

export type DomainEvent =
  | OrderCreatedEvent
  | OrderConfirmedEvent
  | OrderCancelledEvent
  | OrderFailedEvent
  | PaymentRequestedEvent
  | PaymentProcessedEvent
  | PaymentFailedEvent
  | PaymentRefundedEvent
  | InventoryReservedEvent
  | InventoryReservationFailedEvent
  | InventoryReleasedEvent
  | ShippingScheduledEvent
  | ShippingFailedEvent
  | SagaStartedEvent
  | SagaCompletedEvent
  | SagaFailedEvent;
