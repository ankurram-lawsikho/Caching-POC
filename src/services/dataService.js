const axios = require('axios');

class DataService {
  constructor() {
    this.externalApiUrl = 'https://jsonplaceholder.typicode.com/posts';
    this.requestCount = 0;
  }

  // Simulate slow data source with artificial delay
  async fetchSlowData() {
    console.log('🔄 Fetching data from slow source...');
    
    // Simulate 2-3 second delay
    const delay = Math.random() * 1000 + 2000; // 2000-3000ms
    await new Promise(resolve => setTimeout(resolve, delay));

    try {
      // Fetch from external API
      const response = await axios.get(this.externalApiUrl);
      this.requestCount++;
      
      const data = {
        id: `data_${Date.now()}`,
        timestamp: new Date().toISOString(),
        source: 'external_api',
        requestCount: this.requestCount,
        posts: response.data.slice(0, 5), // Limit to 5 posts for demo
        metadata: {
          totalPosts: response.data.length,
          fetchTime: `${delay.toFixed(0)}ms`
        }
      };

      console.log(`✅ Data fetched successfully in ${delay.toFixed(0)}ms`);
      return data;
    } catch (error) {
      console.error('❌ Error fetching data:', error.message);
      throw new Error('Failed to fetch data from external source');
    }
  }

  // Simulate different types of data
  async fetchUserData(userId) {
    const delay = Math.random() * 1000 + 1500; // 1.5-2.5s
    await new Promise(resolve => setTimeout(resolve, delay));

    return {
      id: userId,
      name: `User ${userId}`,
      email: `user${userId}@example.com`,
      timestamp: new Date().toISOString(),
      source: 'user_service'
    };
  }

  getRequestCount() {
    return this.requestCount;
  }

  resetRequestCount() {
    this.requestCount = 0;
  }
}

module.exports = new DataService();
