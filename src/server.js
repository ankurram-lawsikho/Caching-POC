const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yamljs');
const path = require('path');
const redisService = require('./services/redisService');
const cacheService = require('./services/cacheService');
const dataService = require('./services/dataService');

const app = express();
const PORT = process.env.PORT || 3000;

// Load Swagger documentation
const swaggerDocument = YAML.load(path.join(__dirname, '../swagger.yaml'));

// Custom logging middleware for cache hits
app.use((req, res, next) => {
  const start = Date.now();
  const originalSend = res.send;
  
  res.send = function(data) {
    const duration = Date.now() - start;
    const timestamp = new Date().toISOString();
    
    // Log cache-related requests
    if (req.path === '/data' || req.path === '/data/stale-revalidate') {
      try {
        const responseData = JSON.parse(data);
        const cacheSource = responseData.source || 'unknown';
        const responseTime = responseData.totalResponseTime || duration;
        
        console.log(`📊 ${req.method} ${req.path} | Source: ${cacheSource} | Time: ${responseTime}ms | ${timestamp}`);
      } catch (e) {
        console.log(`📊 ${req.method} ${req.path} | Time: ${duration}ms | ${timestamp}`);
      }
    } else {
      console.log(`📊 ${req.method} ${req.path} | Time: ${duration}ms | ${timestamp}`);
    }
    
    originalSend.call(this, data);
  };
  
  next();
});

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Swagger UI
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument, {
  customCss: '.swagger-ui .topbar { display: none }',
  customSiteTitle: 'Caching POC API Documentation'
}));

// Health check endpoint
app.get('/health', async (req, res) => {
  try {
    const health = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      redis: {
        connected: redisService.isConnected,
        status: 'unknown'
      }
    };

    // Test Redis connection if it's supposed to be connected
    if (redisService.isConnected) {
      try {
        // Test Redis with a simple ping
        const testKey = 'health_check_test';
        await redisService.set(testKey, 'test_value', 10);
        const testValue = await redisService.get(testKey);
        await redisService.del(testKey);
        
        if (testValue === 'test_value') {
          health.redis.status = 'working';
        } else {
          health.redis.status = 'error';
          health.redis.error = 'Redis read/write test failed';
        }
      } catch (error) {
        health.redis.status = 'error';
        health.redis.error = error.message;
        health.redis.connected = false;
      }
    } else {
      health.redis.status = 'disconnected';
    }

    res.json(health);
  } catch (error) {
    res.status(500).json({
      status: 'unhealthy',
      timestamp: new Date().toISOString(),
      error: error.message
    });
  }
});

// Main data endpoint with multi-level caching
app.get('/data', async (req, res) => {
  try {
    const startTime = Date.now();
    const result = await cacheService.getData('posts', 300); // 5 minutes TTL
    
    res.json({
      ...result,
      totalResponseTime: Date.now() - startTime,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error in /data endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Stale-while-revalidate cache stampede prevention endpoint
app.get('/data/stale-while-revalidate', async (req, res) => {
  try {
    const startTime = Date.now();
    const result = await cacheService.getDataWithStaleRevalidate('posts', 300);
    
    res.json({
      ...result,
      totalResponseTime: Date.now() - startTime,
      timestamp: new Date().toISOString(),
      strategy: 'stale-while-revalidate'
    });
  } catch (error) {
    console.error('Error in /data/stale-revalidate endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Lock-and-populate cache stampede prevention endpoint
app.post('/cache/lock-and-populate', async (req, res) => {
  try {
    const { key = 'posts', ttl = 300 } = req.body;
    const result = await cacheService.refreshData(key, ttl);
    
    res.json({
      ...result,
      timestamp: new Date().toISOString(),
      message: 'Cache refresh completed'
    });
  } catch (error) {
    console.error('Error in /refresh endpoint:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Clear specific cache
app.delete('/cache/:key', async (req, res) => {
  try {
    const { key } = req.params;
    await cacheService.clearCache(key);
    
    res.json({
      message: `Cache cleared for key: ${key}`,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error clearing cache:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Clear all caches
app.delete('/cache', async (req, res) => {
  try {
    await cacheService.clearAllCaches();
    
    res.json({
      message: 'All caches cleared',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error clearing all caches:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Cache statistics endpoint
app.get('/stats', (req, res) => {
  try {
    const stats = cacheService.getCacheStats();
    const dataServiceStats = {
      totalRequests: dataService.getRequestCount()
    };
    
    res.json({
      cache: stats,
      dataService: dataServiceStats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error getting stats:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Configure memory cache failure rate
app.post('/config/memory-failure-rate', (req, res) => {
  try {
    const { rate } = req.body;
    
    if (typeof rate !== 'number' || rate < 0 || rate > 1) {
      return res.status(400).json({
        error: 'Invalid rate',
        message: 'Rate must be a number between 0 and 1',
        timestamp: new Date().toISOString()
      });
    }
    
    cacheService.setMemoryCacheFailureRate(rate);
    
    res.json({
      message: `Memory cache failure rate set to ${(rate * 100).toFixed(1)}%`,
      currentRate: cacheService.getMemoryCacheFailureRate(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error setting memory failure rate:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Performance test endpoint
app.get('/test/performance', async (req, res) => {
  try {
    const { requests = 10, concurrent = 5 } = req.query;
    const results = [];
    
    console.log(`🧪 Running performance test: ${requests} requests, ${concurrent} concurrent`);
    
    const startTime = Date.now();
    
    // Run concurrent requests
    const promises = [];
    for (let i = 0; i < parseInt(requests); i++) {
      promises.push(
        fetch(`http://localhost:${PORT}/data`)
          .then(response => response.json())
          .then(data => ({
            requestId: i + 1,
            responseTime: data.totalResponseTime,
            source: data.source,
            success: true
          }))
          .catch(error => ({
            requestId: i + 1,
            error: error.message,
            success: false
          }))
      );
      
      // Limit concurrent requests
      if (promises.length >= parseInt(concurrent)) {
        const batchResults = await Promise.all(promises);
        results.push(...batchResults);
        promises.length = 0; // Clear array
      }
    }
    
    // Process remaining promises
    if (promises.length > 0) {
      const batchResults = await Promise.all(promises);
      results.push(...batchResults);
    }
    
    const totalTime = Date.now() - startTime;
    const successfulRequests = results.filter(r => r.success);
    const avgResponseTime = successfulRequests.reduce((sum, r) => sum + r.responseTime, 0) / successfulRequests.length;
    
    // Count sources
    const sourceCounts = successfulRequests.reduce((acc, r) => {
      acc[r.source] = (acc[r.source] || 0) + 1;
      return acc;
    }, {});
    
    res.json({
      testResults: {
        totalRequests: parseInt(requests),
        successfulRequests: successfulRequests.length,
        failedRequests: results.length - successfulRequests.length,
        totalTime: `${totalTime}ms`,
        avgResponseTime: `${avgResponseTime.toFixed(2)}ms`,
        requestsPerSecond: (successfulRequests.length / (totalTime / 1000)).toFixed(2),
        sourceDistribution: sourceCounts
      },
      individualResults: results,
      cacheStats: cacheService.getCacheStats(),
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('Error in performance test:', error);
    res.status(500).json({
      error: 'Internal server error',
      message: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({
    error: 'Internal server error',
    message: err.message,
    timestamp: new Date().toISOString()
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    message: `Route ${req.method} ${req.path} not found`,
    timestamp: new Date().toISOString()
  });
});

// Initialize Redis connection and start server
async function startServer() {
  try {
    console.log('🚀 Starting Caching POC Server...');
    
    // Connect to Redis (optional - server will work without it)
    const redisConnected = await redisService.connect();
    if (!redisConnected) {
      console.log('⚠️ Redis connection failed - running with memory cache only');
    }
    
    app.listen(PORT, () => {
      console.log(`✅ Server running on http://localhost:${PORT}`);
      console.log(`📚 API Documentation: http://localhost:${PORT}/api-docs`);
      console.log('📊 Available endpoints:');
      console.log('  GET  /health - Health check');
      console.log('  GET  /data - Get data with multi-level caching');
      console.log('  GET  /data/stale-while-revalidate - Stale-while-revalidate cache stampede prevention');
      console.log('  POST /cache/lock-and-populate - Lock-and-populate cache stampede prevention');
      console.log('  GET  /stats - Cache statistics');
      console.log('  POST /config/memory-failure-rate - Configure memory cache failure rate');
      console.log('  GET  /test/performance?requests=10&concurrent=5 - Performance test');
      console.log('  DELETE /cache/:key - Clear specific cache');
      console.log('  DELETE /cache - Clear all caches');
      console.log(`\n🔧 Memory cache failure simulation: ${(cacheService.getMemoryCacheFailureRate() * 100).toFixed(1)}%`);
    });
    
  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down server...');
  await redisService.disconnect();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Shutting down server...');
  await redisService.disconnect();
  process.exit(0);
});

startServer();
