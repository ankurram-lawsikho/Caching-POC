const { memoryCache } = require('../config/cache');
const redisService = require('./redisService');
const dataService = require('./dataService');

class CacheService {
  constructor() {
    this.cacheStats = {
      memoryHits: 0,
      memoryMisses: 0,
      redisHits: 0,
      redisMisses: 0,
      sourceFetches: 0,
      memoryCacheFailures: 0
    };
    this.refreshLocks = new Map(); // For cache stampede prevention
    this.memoryCacheFailureRate = 0.3; // 30% chance of memory cache failure
  }

  // Multi-level cache strategy: Memory -> Redis -> Source
  async getData(key, ttl = 300) {
    const startTime = Date.now();
    
    try {
      // Level 1: Check in-memory cache (with simulated failure)
      const memoryData = memoryCache.get(key);
      const shouldSimulateMemoryFailure = Math.random() < this.memoryCacheFailureRate;
      
      if (memoryData && !shouldSimulateMemoryFailure) {
        this.cacheStats.memoryHits++;
        console.log(`🎯 Memory cache HIT for key: ${key}`);
        
        // Update the data source to reflect cache hit
        const cachedData = { ...memoryData };
        cachedData.source = 'memory cache';
        cachedData.cacheSource = 'memory';
        cachedData.cachedAt = new Date().toISOString();
        
        return {
          data: cachedData,
          source: 'memory',
          responseTime: Date.now() - startTime,
          stats: this.cacheStats
        };
      }
      
      if (memoryData && shouldSimulateMemoryFailure) {
        this.cacheStats.memoryCacheFailures++;
        console.log(`⚠️ Memory cache FAILURE simulated for key: ${key} - falling back to Redis`);
      } else {
        this.cacheStats.memoryMisses++;
        console.log(`❌ Memory cache MISS for key: ${key}`);
      }

      // Level 2: Check Redis cache
      const redisData = await redisService.get(key);
      if (redisData) {
        this.cacheStats.redisHits++;
        console.log(`🎯 Redis cache HIT for key: ${key}`);
        
        // Update the data source to reflect cache hit
        const cachedData = { ...redisData };
        cachedData.source = 'redis cache';
        cachedData.cacheSource = 'redis';
        cachedData.cachedAt = new Date().toISOString();
        
        // Populate memory cache with Redis data
        memoryCache.set(key, cachedData, ttl);
        
        return {
          data: cachedData,
          source: 'redis',
          responseTime: Date.now() - startTime,
          stats: this.cacheStats
        };
      }
      this.cacheStats.redisMisses++;
      console.log(`❌ Redis cache MISS for key: ${key}`);

      // Level 3: Fetch from source
      this.cacheStats.sourceFetches++;
      console.log(`🔄 Fetching from source for key: ${key}`);
      
      const sourceData = await this.fetchFromSource(key);
      
      // Add cache metadata to source data
      const dataWithCacheInfo = { ...sourceData };
      dataWithCacheInfo.source = 'external api';
      dataWithCacheInfo.cacheSource = 'source';
      dataWithCacheInfo.cachedAt = new Date().toISOString();
      
      // Store in both caches
      memoryCache.set(key, dataWithCacheInfo, ttl);
      await redisService.set(key, dataWithCacheInfo, ttl);
      
      return {
        data: dataWithCacheInfo,
        source: 'source',
        responseTime: Date.now() - startTime,
        stats: this.cacheStats
      };

    } catch (error) {
      console.error(`❌ Error in cache service for key ${key}:`, error);
      throw error;
    }
  }

  async fetchFromSource(key) {
    // Route to appropriate data source based on key
    switch (key) {
      case 'posts':
        return await dataService.fetchSlowData();
      case 'users':
        return await dataService.fetchUserData('123');
      default:
        return await dataService.fetchSlowData();
    }
  }

  // Cache invalidation with lock-and-populate stampede prevention
  async refreshData(key, ttl = 300) {
    const lockKey = `refresh_lock_${key}`;
    
    // Lock-and-populate: Check if refresh is already in progress
    if (this.refreshLocks.has(lockKey)) {
      console.log(`⏳ Lock-and-populate: Refresh already in progress for key: ${key}, waiting...`);
      
      // Wait for the ongoing refresh to complete (other requests wait)
      while (this.refreshLocks.has(lockKey)) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      
      // Return the fresh data from cache (populated by the first request)
      return await this.getData(key, ttl);
    }

    try {
      // Lock-and-populate: Set refresh lock (only one request proceeds)
      this.refreshLocks.set(lockKey, true);
      console.log(`🔄 Lock-and-populate: Starting refresh for key: ${key} (first request)`);

      // Fetch fresh data from source (only the first request does this)
      const freshData = await this.fetchFromSource(key);
      
      // Add cache metadata
      const dataWithCacheInfo = { ...freshData };
      dataWithCacheInfo.source = 'external api (refreshed)';
      dataWithCacheInfo.cacheSource = 'refreshed';
      dataWithCacheInfo.cachedAt = new Date().toISOString();
      
      // Populate both caches with fresh data
      memoryCache.set(key, dataWithCacheInfo, ttl);
      await redisService.set(key, dataWithCacheInfo, ttl);
      
      console.log(`✅ Lock-and-populate: Cache populated for key: ${key}`);
      
      return {
        data: dataWithCacheInfo,
        source: 'refreshed',
        message: 'Cache successfully refreshed using lock-and-populate',
        stats: this.cacheStats
      };

    } finally {
      // Always release the lock (allows waiting requests to proceed)
      this.refreshLocks.delete(lockKey);
      console.log(`🔓 Lock-and-populate: Lock released for key: ${key}`);
    }
  }

  // Stale-while-revalidate strategy
  async getDataWithStaleRevalidate(key, ttl = 300) {
    const startTime = Date.now();
    
    // Try to get data from memory cache first
    const memoryData = memoryCache.get(key);
    if (memoryData) {
      this.cacheStats.memoryHits++;
      
      // Check if data is stale (older than 80% of TTL)
      const dataAge = Date.now() - new Date(memoryData.timestamp).getTime();
      const staleThreshold = ttl * 1000 * 0.8; // 80% of TTL
      
      if (dataAge > staleThreshold) {
        console.log(`🔄 Data is stale, triggering background refresh for key: ${key}`);
        // Trigger background refresh without waiting
        this.refreshData(key, ttl).catch(err => 
          console.error(`Background refresh failed for ${key}:`, err)
        );
      }
      
      // Update cache metadata
      const cachedData = { ...memoryData };
      cachedData.source = 'memory cache (stale)';
      cachedData.cacheSource = 'memory_stale_revalidate';
      cachedData.cachedAt = new Date().toISOString();
      
      return {
        data: cachedData,
        source: 'memory_stale_revalidate',
        responseTime: Date.now() - startTime,
        stats: this.cacheStats
      };
    }

    // If not in memory, use normal multi-level strategy
    return await this.getData(key, ttl);
  }

  // Clear cache for specific key
  async clearCache(key) {
    memoryCache.del(key);
    await redisService.del(key);
    console.log(`🗑️ Cache cleared for key: ${key}`);
  }

  // Clear all caches
  async clearAllCaches() {
    memoryCache.flushAll();
    await redisService.flushAll();
    this.cacheStats = {
      memoryHits: 0,
      memoryMisses: 0,
      redisHits: 0,
      redisMisses: 0,
      sourceFetches: 0
    };
    console.log('🗑️ All caches cleared');
  }

  // Configure memory cache failure rate
  setMemoryCacheFailureRate(rate) {
    this.memoryCacheFailureRate = Math.max(0, Math.min(1, rate)); // Clamp between 0 and 1
    console.log(`🔧 Memory cache failure rate set to: ${(this.memoryCacheFailureRate * 100).toFixed(1)}%`);
  }

  // Get memory cache failure rate
  getMemoryCacheFailureRate() {
    return this.memoryCacheFailureRate;
  }

  // Get cache statistics
  getCacheStats() {
    const totalRequests = this.cacheStats.memoryHits + this.cacheStats.memoryMisses + this.cacheStats.memoryCacheFailures;
    const memoryHitRate = totalRequests > 0 ? (this.cacheStats.memoryHits / totalRequests * 100).toFixed(2) : 0;
    const redisOperations = this.cacheStats.redisHits + this.cacheStats.redisMisses;
    const redisHitRate = redisOperations > 0 ? (this.cacheStats.redisHits / redisOperations * 100).toFixed(2) : 0;
    const memoryFailureRate = totalRequests > 0 ? (this.cacheStats.memoryCacheFailures / totalRequests * 100).toFixed(2) : 0;

    return {
      ...this.cacheStats,
      memoryHitRate: `${memoryHitRate}%`,
      redisHitRate: `${redisHitRate}%`,
      memoryFailureRate: `${memoryFailureRate}%`,
      configuredFailureRate: `${(this.memoryCacheFailureRate * 100).toFixed(1)}%`,
      memoryCacheKeys: memoryCache.keys().length,
      memoryCacheStats: memoryCache.getStats()
    };
  }
}

module.exports = new CacheService();
