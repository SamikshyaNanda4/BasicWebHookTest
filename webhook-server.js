const express = require('express')
const axios = require('axios')
const crypto = require('crypto')

const app = express()

const PORT = 3005

let receivedEvents = []
let eventStats = {
  totalReceived: 0,
  byEventType: {},
  bySource: {},
  successCount: 0,
  failureCount: 0
}

// Retry queue for failed webhook deliveries
let retryQueue = []

app.use(express.json())

// Signature verification function
function verifySignature(payload, signature, secret = 'your-webhook-secret') {
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(JSON.stringify(payload))
    .digest('hex');
  return signature === expectedSignature;
}

// Enhanced webhook processing with validation and analytics
function processWebhook(event, data, metadata = {}) {
  console.log(`🔄 Processing webhook: ${event}`);

  // Update statistics
  eventStats.totalReceived++;
  eventStats.byEventType[event] = (eventStats.byEventType[event] || 0) + 1;

  if (metadata.source) {
    eventStats.bySource[metadata.source] = (eventStats.bySource[metadata.source] || 0) + 1;
  }

  // Process different event types with enriched data
  switch (event) {
    case 'user.created':
      console.log(`👤 New user registered:`, {
        ...data,
        processedAt: new Date().toISOString(),
        lifecycle: 'onboarding'
      });
      // Simulate business logic
      if (data.email) {
        console.log(`📧 Sending welcome email to ${data.email}`);
      }
      break;

    case 'order.placed':
      console.log(`🛒 Order received:`, data);
      if (data.amount) {
        console.log(`💰 Total amount: $${data.amount}`);
        console.log(`📊 Order value tier: ${getOrderTier(data.amount)}`);
      }
      break;

    case 'payment.success':
      console.log(`💳 Payment processed:`, data);
      console.log(`✅ Transaction ID: ${data.transactionId || 'N/A'}`);
      break;

    case 'inventory.low':
      console.log(`⚠️ Low inventory alert:`, data);
      console.log(`📦 Stock level: ${data.quantity} (Threshold: ${data.threshold})`);
      break;

    case 'user.subscription.renewed':
      console.log(`🔄 Subscription renewed:`, data);
      console.log(`📅 Next billing date: ${data.nextBillingDate}`);
      break;

    default:
      console.log(`📦 Processing ${event}:`, data);
  }

  eventStats.successCount++;
  return { processed: true, timestamp: new Date().toISOString() };
}

function getOrderTier(amount) {
  if (amount >= 1000) return 'Premium';
  if (amount >= 500) return 'Gold';
  if (amount >= 100) return 'Silver';
  return 'Standard';
}

app.post('/receive-webhook', (req, res) => {
  console.log(`📨 External Service Received webhook!`)

  const { event, data, timestamp, source, signature } = req.body;

  // Optional: Verify webhook signature (uncomment to enable)
  // if (signature && !verifySignature({ event, data, timestamp, source }, signature)) {
  //   console.log('❌ Invalid webhook signature');
  //   return res.status(401).json({
  //     success: false,
  //     message: 'Invalid signature'
  //   });
  // }

  // Validate required fields
  if (!event) {
    return res.status(400).json({
      success: false,
      message: 'Event type is required'
    });
  }

  const receivedEvent = {
    id: receivedEvents.length + 1,
    event,
    data,
    timestamp,
    source,
    receivedAt: new Date().toISOString(),
    processed: false,
    processingTime: null
  }

  const startTime = Date.now();

  try {
    // Process the webhook
    const result = processWebhook(event, data, { source });

    receivedEvent.processed = true;
    receivedEvent.processingTime = Date.now() - startTime;
    receivedEvent.result = result;

    receivedEvents.push(receivedEvent);
    console.log(`✅ External Service stored ${event} (ID: ${receivedEvent.id}, Processing time: ${receivedEvent.processingTime}ms)`);

    res.status(200).json({
      success: true,
      message: `Webhook processed by external service.`,
      eventId: receivedEvent.id,
      processingTime: `${receivedEvent.processingTime}ms`
    });
  } catch (error) {
    console.error(`❌ Error processing webhook:`, error.message);
    receivedEvent.processed = false;
    receivedEvent.error = error.message;
    receivedEvents.push(receivedEvent);
    eventStats.failureCount++;

    res.status(500).json({
      success: false,
      message: 'Failed to process webhook',
      error: error.message,
      eventId: receivedEvent.id
    });
  }
})

app.post("/send-to-main", async (req, res) => {
  const {
    event = 'user.created',
    data = { userId: 123, name: 'John Doe' },
    mainServerUrl = 'http://localhost:3003/webhook',
    includeSignature = false,
    metadata = {}
  } = req.body;

  try {
    console.log(`📤 Sending webhook to main server: ${event}`)
    const payload = {
      event,
      data,
      timestamp: new Date().toISOString(),
      source: 'webhook-server',
      metadata: {
        ...metadata,
        deliveryAttempt: 1,
        webhookId: crypto.randomUUID()
      }
    }

    // Add signature if requested
    if (includeSignature) {
      payload.signature = crypto
        .createHmac('sha256', 'your-webhook-secret')
        .update(JSON.stringify({ event, data, timestamp: payload.timestamp, source: payload.source }))
        .digest('hex');
    }

    // ACTUAL AXIOS CALL TO MAIN SERVER
    const response = await axios.post(mainServerUrl, payload, {
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-ID': payload.metadata.webhookId,
        'X-Webhook-Source': 'webhook-server'
      }
    })

    console.log('✅ Webhook sent successfully to main server.')
    res.status(200).json({
      success: true,
      message: `Webhook '${event}' sent to main server.`,
      webhookId: payload.metadata.webhookId,
      response: response.data
    })
  } catch (error) {
    console.error('❌ Failed to send webhook:', error.message);

    // Add to retry queue
    retryQueue.push({
      event,
      data,
      mainServerUrl,
      failedAt: new Date().toISOString(),
      error: error.message,
      retryCount: 0
    });

    res.status(500).json({
      error: 'Failed to send webhook',
      details: error.message,
      success: false,
      addedToRetryQueue: true
    });
  }
})

// Retry failed webhooks
app.post("/retry-failed", async (req, res) => {
  const { maxRetries = 3 } = req.body;

  if (retryQueue.length === 0) {
    return res.json({
      success: true,
      message: 'No failed webhooks to retry',
      retryQueue: []
    });
  }

  const results = [];
  const remainingQueue = [];

  for (const item of retryQueue) {
    if (item.retryCount >= maxRetries) {
      console.log(`⏭️ Skipping webhook (max retries reached): ${item.event}`);
      remainingQueue.push(item);
      results.push({
        event: item.event,
        status: 'max_retries_exceeded',
        retryCount: item.retryCount
      });
      continue;
    }

    try {
      console.log(`🔄 Retrying webhook: ${item.event} (Attempt ${item.retryCount + 1})`);

      const payload = {
        event: item.event,
        data: item.data,
        timestamp: new Date().toISOString(),
        source: 'webhook-server',
        metadata: {
          isRetry: true,
          originalFailureTime: item.failedAt,
          retryCount: item.retryCount + 1
        }
      };

      await axios.post(item.mainServerUrl, payload, {
        timeout: 5000,
        headers: { 'Content-Type': 'application/json' }
      });

      console.log(`✅ Retry successful for: ${item.event}`);
      results.push({
        event: item.event,
        status: 'success',
        retryCount: item.retryCount + 1
      });
    } catch (error) {
      console.error(`❌ Retry failed for ${item.event}:`, error.message);
      item.retryCount++;
      remainingQueue.push(item);
      results.push({
        event: item.event,
        status: 'failed',
        retryCount: item.retryCount,
        error: error.message
      });
    }
  }

  retryQueue = remainingQueue;

  res.json({
    success: true,
    message: 'Retry process completed',
    results,
    remainingInQueue: retryQueue.length
  });
})

// View received events with filtering and pagination
app.get('/events', (req, res) => {
  const { eventType, source, limit = 50, offset = 0 } = req.query;

  let filteredEvents = receivedEvents;

  if (eventType) {
    filteredEvents = filteredEvents.filter(e => e.event === eventType);
  }

  if (source) {
    filteredEvents = filteredEvents.filter(e => e.source === source);
  }

  const paginatedEvents = filteredEvents.slice(
    parseInt(offset),
    parseInt(offset) + parseInt(limit)
  );

  res.json({
    total: receivedEvents.length,
    filtered: filteredEvents.length,
    showing: paginatedEvents.length,
    offset: parseInt(offset),
    limit: parseInt(limit),
    events: paginatedEvents
  });
});

// Get webhook statistics and analytics
app.get('/stats', (req, res) => {
  const avgProcessingTime = receivedEvents.length > 0
    ? receivedEvents
        .filter(e => e.processingTime)
        .reduce((sum, e) => sum + e.processingTime, 0) / receivedEvents.filter(e => e.processingTime).length
    : 0;

  res.json({
    totalEvents: eventStats.totalReceived,
    successfulEvents: eventStats.successCount,
    failedEvents: eventStats.failureCount,
    successRate: eventStats.totalReceived > 0
      ? ((eventStats.successCount / eventStats.totalReceived) * 100).toFixed(2) + '%'
      : '0%',
    averageProcessingTime: avgProcessingTime.toFixed(2) + 'ms',
    eventsByType: eventStats.byEventType,
    eventsBySource: eventStats.bySource,
    retryQueueSize: retryQueue.length,
    uptime: process.uptime() + 's'
  });
});

// Get retry queue status
app.get('/retry-queue', (req, res) => {
  res.json({
    queueSize: retryQueue.length,
    queue: retryQueue.map(item => ({
      event: item.event,
      failedAt: item.failedAt,
      retryCount: item.retryCount,
      error: item.error
    }))
  });
});

// Clear all events (for testing)
app.post('/clear-events', (req, res) => {
  const clearedCount = receivedEvents.length;
  receivedEvents = [];

  res.json({
    success: true,
    message: `Cleared ${clearedCount} events`,
    remainingEvents: receivedEvents.length
  });
});

// Clear retry queue
app.post('/clear-retry-queue', (req, res) => {
  const clearedCount = retryQueue.length;
  retryQueue = [];

  res.json({
    success: true,
    message: `Cleared ${clearedCount} items from retry queue`,
    remainingItems: retryQueue.length
  });
});

// Batch webhook sending
app.post('/send-batch', async (req, res) => {
  const { webhooks = [], mainServerUrl = 'http://localhost:3003/webhook' } = req.body;

  if (!Array.isArray(webhooks) || webhooks.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Please provide an array of webhooks to send'
    });
  }

  const results = await Promise.allSettled(
    webhooks.map(async ({ event, data }) => {
      const payload = {
        event,
        data,
        timestamp: new Date().toISOString(),
        source: 'webhook-server',
        metadata: {
          batchId: crypto.randomUUID(),
          webhookId: crypto.randomUUID()
        }
      };

      return axios.post(mainServerUrl, payload, {
        timeout: 5000,
        headers: { 'Content-Type': 'application/json' }
      });
    })
  );

  const summary = {
    total: webhooks.length,
    successful: results.filter(r => r.status === 'fulfilled').length,
    failed: results.filter(r => r.status === 'rejected').length,
    results: results.map((result, index) => ({
      event: webhooks[index].event,
      status: result.status,
      error: result.status === 'rejected' ? result.reason.message : null
    }))
  };

  res.json({
    success: true,
    message: 'Batch processing completed',
    summary
  });
});


app.listen(PORT, () => {
  console.log(`🌐 Webhook server running on http://localhost:${PORT}`);
});