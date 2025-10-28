# API Testing Guide

## Step 1: Register a Subscriber
```bash
curl -X POST http://localhost:3003/subscriber \
  -H "Content-Type: application/json" \
  -d '{
    "webhookUrl": "http://localhost:3005/receive-webhook",
    "events": ["user.created", "order.placed"]
  }'
```

---

## Step 2: Send Webhook to Main Server
```bash
curl -X POST http://localhost:3005/send-to-main \
  -H "Content-Type: application/json" \
  -d '{
    "event": "user.created",
    "data": {
      "userId": 456,
      "name": "Jane Smith",
      "email": "jane@example.com"
    }
  }'
```

---

## Step 3: Simulate an Event
```bash
curl -X POST http://localhost:3003/simulate-event \
  -H "Content-Type: application/json" \
  -d '{
    "event": "order.placed",
    "data": {
      "orderId": "ORD-789",
      "amount": 99.99,
      "items": ["product1", "product2"]
    }
  }'
```
