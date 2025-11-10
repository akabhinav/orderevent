# API Examples

Complete examples for testing the Order Management System.

## Environment

```bash
BASE_URL=http://localhost:3000
```

## 1. Create Order

### Request
```bash
curl -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customerId": "CUST-12345",
    "items": [
      {
        "productId": "PROD-001",
        "quantity": 2,
        "price": 99.99
      },
      {
        "productId": "PROD-002",
        "quantity": 1,
        "price": 149.99
      }
    ],
    "shippingAddress": {
      "street": "123 Main Street",
      "city": "San Francisco",
      "state": "CA",
      "zipCode": "94102",
      "country": "USA"
    }
  }'
```

### Response (201 Created)
```json
{
  "success": true,
  "data": {
    "orderId": "550e8400-e29b-41d4-a716-446655440000",
    "status": "PENDING",
    "message": "Order created successfully and being processed"
  }
}
```

## 2. Get Order by ID

### Request
```bash
ORDER_ID="550e8400-e29b-41d4-a716-446655440000"
curl http://localhost:3000/api/orders/$ORDER_ID
```

### Response (200 OK)
```json
{
  "success": true,
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "customerId": "CUST-12345",
    "status": "CONFIRMED",
    "totalAmount": 349.97,
    "items": [
      {
        "productId": "PROD-001",
        "quantity": 2,
        "price": 99.99
      },
      {
        "productId": "PROD-002",
        "quantity": 1,
        "price": 149.99
      }
    ],
    "shippingAddress": {
      "street": "123 Main Street",
      "city": "San Francisco",
      "state": "CA",
      "zipCode": "94102",
      "country": "USA"
    },
    "createdAt": "2024-01-15T10:30:00.000Z",
    "updatedAt": "2024-01-15T10:30:15.000Z"
  }
}
```

## 3. Get Customer Orders

### Request
```bash
CUSTOMER_ID="CUST-12345"
curl "http://localhost:3000/api/orders/customer/$CUSTOMER_ID?limit=50"
```

### Response (200 OK)
```json
{
  "success": true,
  "data": [
    {
      "id": "550e8400-e29b-41d4-a716-446655440000",
      "customerId": "CUST-12345",
      "status": "CONFIRMED",
      "totalAmount": 349.97,
      "createdAt": "2024-01-15T10:30:00.000Z",
      "updatedAt": "2024-01-15T10:30:15.000Z"
    },
    {
      "id": "660f9511-f29c-52e5-b827-557766551111",
      "customerId": "CUST-12345",
      "status": "SHIPPED",
      "totalAmount": 199.99,
      "createdAt": "2024-01-14T15:20:00.000Z",
      "updatedAt": "2024-01-14T15:22:30.000Z"
    }
  ],
  "count": 2
}
```

## 4. Cancel Order

### Request
```bash
ORDER_ID="550e8400-e29b-41d4-a716-446655440000"
curl -X POST http://localhost:3000/api/orders/$ORDER_ID/cancel \
  -H "Content-Type: application/json" \
  -d '{
    "reason": "Customer changed their mind"
  }'
```

### Response (200 OK)
```json
{
  "success": true,
  "message": "Order cancelled successfully"
}
```

### Error Response (400 Bad Request)
```json
{
  "success": false,
  "error": "Failed to cancel order",
  "message": "Cannot cancel order in status: SHIPPED"
}
```

## 5. Health Check

### Request
```bash
curl http://localhost:3000/health
```

### Response (200 OK)
```json
{
  "status": "healthy",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "service": "order-system-api"
}
```

## 6. Readiness Check

### Request
```bash
curl http://localhost:3000/health/ready
```

### Response (200 OK)
```json
{
  "status": "ready",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "dependencies": {
    "database": "connected",
    "redis": "connected",
    "eventBus": "connected"
  }
}
```

## 7. Metrics (Prometheus Format)

### Request
```bash
curl http://localhost:3000/metrics
```

### Response (200 OK)
```
# HELP order_system_http_requests_total Total number of HTTP requests
# TYPE order_system_http_requests_total counter
order_system_http_requests_total{method="POST",route="/api/orders",status="201"} 1543

# HELP order_system_http_request_duration_seconds Duration of HTTP requests in seconds
# TYPE order_system_http_request_duration_seconds histogram
order_system_http_request_duration_seconds_bucket{le="0.005",method="POST",route="/api/orders",status="201"} 1200
order_system_http_request_duration_seconds_bucket{le="0.01",method="POST",route="/api/orders",status="201"} 1450
...
```

## Error Responses

### 400 Bad Request - Validation Error
```json
{
  "success": false,
  "error": "Validation error",
  "details": [
    "\"items\" is required",
    "\"customerId\" must be a string"
  ]
}
```

### 404 Not Found
```json
{
  "success": false,
  "error": "Order not found"
}
```

### 429 Too Many Requests
```json
{
  "success": false,
  "error": "Too many requests",
  "message": "Rate limit exceeded. Max 10000 requests per 60 seconds"
}
```

### 500 Internal Server Error
```json
{
  "success": false,
  "error": "Failed to create order",
  "message": "Database connection error"
}
```

## Testing Multiple Orders

### Bash Script
```bash
#!/bin/bash

for i in {1..100}
do
  curl -X POST http://localhost:3000/api/orders \
    -H "Content-Type: application/json" \
    -d "{
      \"customerId\": \"CUST-$i\",
      \"items\": [
        {
          \"productId\": \"PROD-001\",
          \"quantity\": 1,
          \"price\": 99.99
        }
      ],
      \"shippingAddress\": {
        \"street\": \"$i Main St\",
        \"city\": \"San Francisco\",
        \"state\": \"CA\",
        \"zipCode\": \"94102\",
        \"country\": \"USA\"
      }
    }"
  echo ""
  sleep 0.1
done
```

## JavaScript/Node.js Example

```javascript
const axios = require('axios');

const BASE_URL = 'http://localhost:3000';

async function createOrder() {
  try {
    const response = await axios.post(`${BASE_URL}/api/orders`, {
      customerId: 'CUST-12345',
      items: [
        {
          productId: 'PROD-001',
          quantity: 2,
          price: 99.99
        }
      ],
      shippingAddress: {
        street: '123 Main Street',
        city: 'San Francisco',
        state: 'CA',
        zipCode: '94102',
        country: 'USA'
      }
    });

    console.log('Order created:', response.data);
    return response.data.data.orderId;
  } catch (error) {
    console.error('Error creating order:', error.response?.data || error.message);
  }
}

async function getOrder(orderId) {
  try {
    const response = await axios.get(`${BASE_URL}/api/orders/${orderId}`);
    console.log('Order details:', response.data);
  } catch (error) {
    console.error('Error getting order:', error.response?.data || error.message);
  }
}

// Usage
(async () => {
  const orderId = await createOrder();
  if (orderId) {
    // Wait a bit for processing
    await new Promise(resolve => setTimeout(resolve, 2000));
    await getOrder(orderId);
  }
})();
```

## Python Example

```python
import requests
import json
import time

BASE_URL = 'http://localhost:3000'

def create_order():
    url = f'{BASE_URL}/api/orders'
    payload = {
        'customerId': 'CUST-12345',
        'items': [
            {
                'productId': 'PROD-001',
                'quantity': 2,
                'price': 99.99
            }
        ],
        'shippingAddress': {
            'street': '123 Main Street',
            'city': 'San Francisco',
            'state': 'CA',
            'zipCode': '94102',
            'country': 'USA'
        }
    }

    response = requests.post(url, json=payload)
    response.raise_for_status()

    data = response.json()
    print('Order created:', json.dumps(data, indent=2))
    return data['data']['orderId']

def get_order(order_id):
    url = f'{BASE_URL}/api/orders/{order_id}'
    response = requests.get(url)
    response.raise_for_status()

    data = response.json()
    print('Order details:', json.dumps(data, indent=2))

if __name__ == '__main__':
    order_id = create_order()
    time.sleep(2)  # Wait for processing
    get_order(order_id)
```
