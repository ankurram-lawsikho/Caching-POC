const axios = require('axios');

const BASE_URL = 'http://localhost:3000';

async function testCaching() {
  console.log('🧪 Testing Multi-Level Caching Performance\n');
  
  try {
    // Test 1: First request (should be slow - cache miss)
    console.log('📊 Test 1: First request (cache miss)');
    const start1 = Date.now();
    const response1 = await axios.get(`${BASE_URL}/data`);
    const time1 = Date.now() - start1;
    
    console.log(`   Response time: ${time1}ms`);
    console.log(`   Source: ${response1.data.source}`);
    console.log(`   Cache stats:`, response1.data.stats);
    console.log('');

    // Test 2: Second request (should be fast - memory cache hit)
    console.log('📊 Test 2: Second request (memory cache hit)');
    const start2 = Date.now();
    const response2 = await axios.get(`${BASE_URL}/data`);
    const time2 = Date.now() - start2;
    
    console.log(`   Response time: ${time2}ms`);
    console.log(`   Source: ${response2.data.source}`);
    console.log(`   Cache stats:`, response2.data.stats);
    console.log('');

    // Test 3: Multiple concurrent requests
    console.log('📊 Test 3: 10 concurrent requests');
    const start3 = Date.now();
    const promises = Array.from({ length: 10 }, (_, i) => 
      axios.get(`${BASE_URL}/data`).then(res => ({
        id: i + 1,
        time: res.data.totalResponseTime,
        source: res.data.source
      }))
    );
    
    const results = await Promise.all(promises);
    const totalTime = Date.now() - start3;
    
    console.log(`   Total time for 10 requests: ${totalTime}ms`);
    console.log(`   Average response time: ${(results.reduce((sum, r) => sum + r.time, 0) / results.length).toFixed(2)}ms`);
    console.log(`   Sources:`, results.reduce((acc, r) => {
      acc[r.source] = (acc[r.source] || 0) + 1;
      return acc;
    }, {}));
    console.log('');

    // Test 4: Lock-and-populate cache stampede prevention
    console.log('📊 Test 4: Lock-and-populate cache stampede prevention');
    const start4 = Date.now();
    const refreshResponse = await axios.post(`${BASE_URL}/cache/lock-and-populate`, {
      key: 'posts',
      ttl: 300
    });
    const time4 = Date.now() - start4;
    
    console.log(`   Refresh time: ${time4}ms`);
    console.log(`   Source: ${refreshResponse.data.source}`);
    console.log(`   Message: ${refreshResponse.data.message}`);
    console.log('');

    // Test 5: Get final statistics
    console.log('📊 Test 5: Final cache statistics');
    const statsResponse = await axios.get(`${BASE_URL}/stats`);
    console.log('   Final stats:', JSON.stringify(statsResponse.data, null, 2));

    // Performance comparison
    console.log('\n🎯 Performance Summary:');
    console.log(`   First request (no cache): ${time1}ms`);
    console.log(`   Cached request: ${time2}ms`);
    console.log(`   Performance improvement: ${((time1 - time2) / time1 * 100).toFixed(1)}% faster`);
    console.log(`   Memory cache hit rate: ${statsResponse.data.cache.memoryHitRate}`);
    console.log(`   Redis cache hit rate: ${statsResponse.data.cache.redisHitRate}`);

  } catch (error) {
    console.error('❌ Test failed:', error.message);
    if (error.code === 'ECONNREFUSED') {
      console.log('💡 Make sure the server is running on http://localhost:3000');
    }
  }
}

// Run the test
testCaching();
