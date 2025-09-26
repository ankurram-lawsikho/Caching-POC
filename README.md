# Multi-Level Caching POC

A comprehensive demonstration of how caching improves performance and scalability by implementing a multi-level caching strategy for a Node.js/Express API service.

## 🏗️ Architecture

This project implements a **3-tier caching strategy**:

1. **Level 1: In-Memory Cache** (node-cache) - Fastest access
2. **Level 2: Distributed Cache** (Redis) - Shared across instances
3. **Level 3: Data Source** - Slow external API with 2-3 second delay

## 🚀 Features

### Core Caching Features
- ✅ **Multi-level caching** with fallback strategy
- ✅ **TTL (Time To Live)** configuration
- ✅ **Cache hit/miss logging** with detailed statistics
- ✅ **Distributed caching** with Redis
- ✅ **Cache invalidation** with `/refresh` endpoint

### Advanced Features
- ✅ **Cache stampede prevention** using "lock and populate" technique
- ✅ **Stale-while-revalidate** strategy for background updates
- ✅ **Performance testing** endpoint
- ✅ **Comprehensive statistics** and monitoring
- ✅ **Graceful Redis fallback** (works without Redis)

## 📦 Installation

1. **Clone and install dependencies:**
```bash
npm install
```

2. **Start Redis (optional but recommended):**
```bash
# Using Docker
docker run -d -p 6379:6379 redis:alpine

# Or install Redis locally
# Windows: Download from https://github.com/microsoftarchive/redis/releases
# macOS: brew install redis && brew services start redis
# Linux: sudo apt-get install redis-server
```

3. **Start the server:**
```bash
# Development mode with auto-restart
npm run dev

# Production mode
npm start
```

## 🔧 Configuration

Environment variables (optional):
```bash
PORT=3000                    # Server port (default: 3000)
REDIS_HOST=localhost         # Redis host (default: localhost)
REDIS_PORT=6379             # Redis port (default: 6379)
REDIS_PASSWORD=your_password # Redis password (optional)
```

## 📡 API Endpoints

### Core Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/health` | Health check and Redis status |
| `GET` | `/data` | Get data with multi-level caching |
| `GET` | `/data/stale-while-revalidate` | Stale-while-revalidate cache stampede prevention |
| `POST` | `/cache/lock-and-populate` | Lock-and-populate cache stampede prevention |
| `GET` | `/stats` | Cache statistics and performance metrics |
| `DELETE` | `/cache/:key` | Clear specific cache entry |
| `DELETE` | `/cache` | Clear all caches |

### Testing Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/test/performance` | Run performance tests |

## 🧪 Usage Examples

### 1. Basic Data Fetching
```bash
# First request - will fetch from source (slow)
curl http://localhost:3000/data

# Subsequent requests - served from cache (fast)
curl http://localhost:3000/data
```

### 2. Cache Refresh with Stampede Prevention
```bash
# Lock-and-populate cache stampede prevention
curl -X POST http://localhost:3000/cache/lock-and-populate \
  -H "Content-Type: application/json" \
  -d '{"key": "posts", "ttl": 300}'
```

### 3. Performance Testing
```bash
# Run performance test with 20 requests, 5 concurrent
curl "http://localhost:3000/test/performance?requests=20&concurrent=5"
```

### 4. Cache Statistics
```bash
# Get detailed cache statistics
curl http://localhost:3000/stats
```

### 5. Cache Management
```bash
# Clear specific cache
curl -X DELETE http://localhost:3000/cache/posts

# Clear all caches
curl -X DELETE http://localhost:3000/cache
```

## 📊 Performance Comparison

### Without Caching
- **Response Time**: 2000-3000ms (simulated slow source)
- **Throughput**: ~0.3 requests/second
- **Resource Usage**: High (every request hits external API)

### With Multi-Level Caching
- **Memory Cache Hit**: ~1-5ms
- **Redis Cache Hit**: ~10-50ms
- **Source Fetch**: 2000-3000ms (only on cache miss)
- **Throughput**: 100+ requests/second (for cached data)

### Cache Hit Rates (Typical)
- **Memory Cache**: 80-90% (after warm-up)
- **Redis Cache**: 70-80% (when memory cache misses)
- **Source Fetch**: 5-10% (only when both caches miss)

## 🔄 Caching Strategies Implemented

### 1. Multi-Level Caching
```
Request → Memory Cache → Redis Cache → Data Source
         (1-5ms)      (10-50ms)    (2000-3000ms)
```

### 2. Cache Stampede Prevention (Two Techniques)

#### **A. Lock-and-Populate**
- Only one request fetches fresh data while others wait
- Prevents multiple simultaneous expensive operations
- Used in `/cache/lock-and-populate` endpoint for manual cache invalidation
- Ensures data consistency but may cause slight delays

#### **B. Stale-While-Revalidate**
- Serves stale data immediately if available
- Triggers background refresh when data is stale (>80% of TTL)
- Used in `/data/stale-while-revalidate` endpoint
- Improves perceived performance with eventual consistency

### 3. Comparison: Lock-and-Populate vs Stale-While-Revalidate

| Aspect | Lock-and-Populate | Stale-While-Revalidate |
|--------|------------------|----------------------|
| **Response Time** | May have delays (waiting for lock) | Always fast (immediate response) |
| **Data Consistency** | Immediate consistency (always fresh) | Eventual consistency (potentially stale) |
| **Use Case** | Critical updates, manual invalidation | High-traffic scenarios, performance-critical |
| **Complexity** | Higher (coordination required) | Lower (background refresh) |
| **User Experience** | Consistent but potentially slower | Fast but potentially stale |
| **Resource Usage** | Lower (one request fetches data) | Higher (background refresh) |
| **Failure Handling** | Robust (waits for success) | Graceful (serves stale if refresh fails) |
| **Best For** | Data accuracy critical | Performance critical |

#### **When to Use Each:**

**Use Lock-and-Populate when:**
- Data accuracy is more important than speed
- Manual cache invalidation is needed
- Critical updates must be consistent
- You can tolerate slight delays

**Use Stale-While-Revalidate when:**
- Performance is more important than immediate accuracy
- High-traffic scenarios with many concurrent users
- Data changes infrequently
- You need maximum response speed

#### **Practical Examples:**

**Lock-and-Populate Example:**
```bash
# User updates their profile - all subsequent requests should see the new data
curl -X POST http://localhost:3000/cache/lock-and-populate \
  -H "Content-Type: application/json" \
  -d '{"key": "user-profile-123", "ttl": 300}'
```
- **Scenario**: User profile update
- **Why**: All users must see the updated profile immediately
- **Trade-off**: Slight delay for data consistency

**Stale-While-Revalidate Example:**
```bash
# High-traffic product catalog - serve cached data while refreshing
curl http://localhost:3000/data/stale-while-revalidate
```
- **Scenario**: E-commerce product catalog
- **Why**: Thousands of users browsing, performance critical
- **Trade-off**: May show slightly outdated prices for a few seconds

## 📈 Monitoring and Statistics

The `/stats` endpoint provides comprehensive metrics:

```json
{
  "cache": {
    "memoryHits": 45,
    "memoryMisses": 5,
    "redisHits": 3,
    "redisMisses": 2,
    "sourceFetches": 2,
    "memoryHitRate": "90.00%",
    "redisHitRate": "60.00%",
    "memoryCacheKeys": 2,
    "memoryCacheStats": { ... }
  },
  "dataService": {
    "totalRequests": 2
  }
}
```

## 🏃‍♂️ Performance Testing

Run the built-in performance test to see caching in action:

```bash
# Test with different parameters
curl "http://localhost:3000/test/performance?requests=50&concurrent=10"
```

Expected results:
- **First few requests**: Source fetch (slow)
- **Subsequent requests**: Cache hits (fast)
- **Overall throughput**: Dramatically improved

## 🔧 Development

### Project Structure
```
src/
├── config/
│   └── cache.js          # Cache configuration
├── services/
│   ├── cacheService.js   # Multi-level cache logic
│   ├── dataService.js    # Simulated data source
│   └── redisService.js   # Redis client wrapper
└── server.js             # Express server and routes
```

### Key Components

1. **CacheService**: Orchestrates the multi-level caching strategy
2. **RedisService**: Handles Redis connection and operations
3. **DataService**: Simulates slow external data source
4. **Express Server**: REST API with comprehensive endpoints

## 🐳 Docker Support

Run with Docker Compose (includes Redis):

```yaml
# docker-compose.yml
version: '3.8'
services:
  redis:
    image: redis:alpine
    ports:
      - "6379:6379"
  
  app:
    build: .
    ports:
      - "3000:3000"
    depends_on:
      - redis
    environment:
      - REDIS_HOST=redis
```

## 🎯 Key Learnings

1. **Caching dramatically improves performance** - from 2-3 seconds to milliseconds
2. **Multi-level caching** provides both speed and scalability
3. **Cache stampede prevention** is crucial for high-traffic scenarios
4. **Stale-while-revalidate** improves user experience
5. **Proper monitoring** is essential for cache optimization

## 🔍 Troubleshooting

### Redis Connection Issues
- Server works without Redis (memory cache only)
- Check Redis is running: `redis-cli ping`
- Verify connection settings in environment variables

### Performance Issues
- Monitor cache hit rates via `/stats`
- Adjust TTL values based on data freshness requirements
- Consider cache warming strategies for critical data

## 📝 License

MIT License - feel free to use this POC for learning and development purposes.
