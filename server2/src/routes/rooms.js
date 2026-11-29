const express      = require('express');
const pool         = require('../config/database');
const { verifyToken } = require('../middleware/auth');

const router = express.Router();

// All room routes require a valid JWT
router.use(verifyToken);

// -------------------------------------------------------
// GET /api/rooms
// List all rooms with member count
// -------------------------------------------------------
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        r.id,
        r.name,
        r.created_at,
        u.username AS owner,
        COUNT(rm.user_id) AS member_count
      FROM rooms r
      JOIN users u ON u.id = r.owner_id
      LEFT JOIN room_members rm ON rm.room_id = r.id
      GROUP BY r.id, u.username
      ORDER BY r.created_at DESC
    `);
    return res.status(200).json({ rooms: result.rows });
  } catch (err) {
    console.error('[Rooms] List error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// -------------------------------------------------------
// POST /api/rooms
// Create a new room; creator is automatically a member
// -------------------------------------------------------
router.post('/', async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Room name is required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Insert room
    const roomResult = await client.query(
      `INSERT INTO rooms (name, owner_id)
       VALUES ($1, $2)
       RETURNING id, name, owner_id, created_at`,
      [name.trim(), req.user.id]
    );
    const room = roomResult.rows[0];

    // 2. Automatically join the creator
    await client.query(
      `INSERT INTO room_members (room_id, user_id) VALUES ($1, $2)`,
      [room.id, req.user.id]
    );

    await client.query('COMMIT');
    console.log(`[Rooms] Room "${room.name}" created by ${req.user.username}`);
    return res.status(201).json({ room });

  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A room with that name already exists' });
    }
    console.error('[Rooms] Create error:', err);
    return res.status(500).json({ error: 'Server error' });
  } finally {
    client.release();
  }
});

// -------------------------------------------------------
// POST /api/rooms/:roomId/join
// Join a room (adds entry to room_members)
// -------------------------------------------------------
router.post('/:roomId/join', async (req, res) => {
  const { roomId } = req.params;
  try {
    // Check room exists
    const roomResult = await pool.query('SELECT * FROM rooms WHERE id = $1', [roomId]);
    if (roomResult.rows.length === 0) {
      return res.status(404).json({ error: 'Room not found' });
    }

    // Upsert: ignore if already a member
    await pool.query(
      `INSERT INTO room_members (room_id, user_id)
       VALUES ($1, $2)
       ON CONFLICT (room_id, user_id) DO NOTHING`,
      [roomId, req.user.id]
    );

    console.log(`[Rooms] ${req.user.username} joined room ${roomId}`);
    return res.status(200).json({ message: 'Joined room successfully' });

  } catch (err) {
    console.error('[Rooms] Join error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// -------------------------------------------------------
// GET /api/rooms/:roomId/messages
// Fetch last 50 messages for a room (persisted in PostgreSQL)
// -------------------------------------------------------
router.get('/:roomId/messages', async (req, res) => {
  const { roomId } = req.params;
  try {
    const result = await pool.query(
      `SELECT
         m.id,
         m.content,
         m.created_at,
         u.username,
         u.id AS user_id
       FROM messages m
       JOIN users u ON u.id = m.user_id
       WHERE m.room_id = $1
       ORDER BY m.created_at ASC
       LIMIT 50`,
      [roomId]
    );
    return res.status(200).json({ messages: result.rows });
  } catch (err) {
    console.error('[Rooms] Messages fetch error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

// -------------------------------------------------------
// GET /api/rooms/:roomId/members
// List all members currently in a room
// -------------------------------------------------------
router.get('/:roomId/members', async (req, res) => {
  const { roomId } = req.params;
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, rm.joined_at
       FROM room_members rm
       JOIN users u ON u.id = rm.user_id
       WHERE rm.room_id = $1
       ORDER BY rm.joined_at ASC`,
      [roomId]
    );
    return res.status(200).json({ members: result.rows });
  } catch (err) {
    console.error('[Rooms] Members fetch error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
