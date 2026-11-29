const express         = require('express');
const pool            = require('../config/database');
const { redisClient } = require('../config/redis');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();
router.use(verifyToken);

// -------------------------------------------------------
// POST /api/focus/start
// Starts a focus session for the logged-in user in a room.
// Stores the start time in Redis for fast access.
// -------------------------------------------------------
router.post('/start', async (req, res) => {
  const { roomId } = req.body;
  if (!roomId) {
    return res.status(400).json({ error: 'roomId is required' });
  }

  try {
    // Record session start in PostgreSQL
    const result = await pool.query(
      `INSERT INTO focus_sessions (user_id, room_id, minutes)
       VALUES ($1, $2, 0)
       RETURNING id, started_at`,
      [req.user.id, roomId]
    );
    const session = result.rows[0];

    // Also store start time in Redis (for live timer sync)
    const redisKey = `focus:${req.user.id}:${session.id}`;
    await redisClient.hset(redisKey, {
      sessionId: session.id,
      userId:    req.user.id,
      roomId,
      startedAt: session.started_at.toISOString(),
    });
    await redisClient.expire(redisKey, 60 * 60 * 24); // 24h TTL

    console.log(`[Focus] Session started: ${req.user.username} in room ${roomId}`);
    return res.status(201).json({ sessionId: session.id, startedAt: session.started_at });

  } catch (err) {
    console.error('[Focus] Start error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// -------------------------------------------------------
// POST /api/focus/stop
// Ends a focus session and writes the elapsed minutes to PostgreSQL.
// -------------------------------------------------------
router.post('/stop', async (req, res) => {
  const { sessionId } = req.body;
  if (!sessionId) {
    return res.status(400).json({ error: 'sessionId is required' });
  }

  try {
    // Fetch session to compute duration
    const sessionResult = await pool.query(
      'SELECT * FROM focus_sessions WHERE id = $1 AND user_id = $2',
      [sessionId, req.user.id]
    );

    if (sessionResult.rows.length === 0) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const session  = sessionResult.rows[0];
    const now      = new Date();
    const elapsed  = Math.floor((now - new Date(session.started_at)) / 60000); // ms → minutes

    // Update in PostgreSQL
    await pool.query(
      `UPDATE focus_sessions
       SET minutes = $1, ended_at = $2
       WHERE id = $3`,
      [elapsed, now.toISOString(), sessionId]
    );

    // Remove from Redis (no longer a live session)
    await redisClient.del(`focus:${req.user.id}:${sessionId}`);

    // Invalidate leaderboard cache so next request reflects new minutes
    await redisClient.del('leaderboard:global');

    console.log(`[Focus] Session stopped: ${req.user.username}, ${elapsed} minutes`);
    return res.status(200).json({ minutes: elapsed, endedAt: now });

  } catch (err) {
    console.error('[Focus] Stop error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// -------------------------------------------------------
// GET /api/focus/history
// Fetch this user's past focus sessions
// -------------------------------------------------------
router.get('/history', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT fs.id, fs.minutes, fs.started_at, fs.ended_at, r.name AS room_name
       FROM focus_sessions fs
       JOIN rooms r ON r.id = fs.room_id
       WHERE fs.user_id = $1
       ORDER BY fs.started_at DESC
       LIMIT 20`,
      [req.user.id]
    );
    return res.status(200).json({ sessions: result.rows });
  } catch (err) {
    console.error('[Focus] History error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
