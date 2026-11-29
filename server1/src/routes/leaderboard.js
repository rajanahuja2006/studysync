const express         = require('express');
const pool            = require('../config/database');
const { redisClient } = require('../config/redis');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();
router.use(verifyToken);

// -------------------------------------------------------
// GET /api/leaderboard
// Returns top 10 users ranked by total focus minutes
// Redis caches this for 60 seconds to reduce DB load
// -------------------------------------------------------
router.get('/', async (req, res) => {
  const CACHE_KEY = 'leaderboard:global';
  const TTL       = 60; // seconds

  try {
    // 1. Try Redis cache first
    const cached = await redisClient.get(CACHE_KEY);
    if (cached) {
      console.log('[Leaderboard] Served from Redis cache');
      return res.status(200).json({ leaderboard: JSON.parse(cached), cached: true });
    }

    // 2. Cache miss - query PostgreSQL
    const result = await pool.query(`
      SELECT
        u.id,
        u.username,
        COALESCE(SUM(fs.minutes), 0) AS total_minutes
      FROM users u
      LEFT JOIN focus_sessions fs ON fs.user_id = u.id
      GROUP BY u.id, u.username
      ORDER BY total_minutes DESC
      LIMIT 10
    `);

    const leaderboard = result.rows;

    // 3. Store in Redis with TTL
    await redisClient.setex(CACHE_KEY, TTL, JSON.stringify(leaderboard));

    console.log('[Leaderboard] Fetched from PostgreSQL and cached');
    return res.status(200).json({ leaderboard, cached: false });

  } catch (err) {
    console.error('[Leaderboard] Error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
