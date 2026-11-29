/**
 * Socket.IO handler - the heart of StudySync real-time features.
 *
 * Key design principle (from the architecture):
 * - Each Node server has its own Socket.IO instance.
 * - Servers talk to each other via Redis pub/sub.
 * - So User A on Server 1 can message User B on Server 2.
 *
 * Events handled:
 *   join_room  → user joins a Socket.IO room
 *   send_message → save to PG, publish to Redis
 *   timer_start / timer_stop → broadcast timer state via Redis
 *   disconnect → mark user offline in Redis
 */

const jwt             = require('jsonwebtoken');
const pool            = require('../config/database');
const { publisher, subscriber, redisClient } = require('../config/redis');

// Redis pub/sub channel names
const CHANNEL_CHAT  = 'studysync:chat';
const CHANNEL_TIMER = 'studysync:timer';
const CHANNEL_RTC   = 'studysync:rtc';
const CHANNEL_FILES = 'studysync:files';

/**
 * Initialise Socket.IO on the given HTTP server.
 * @param {import('http').Server} httpServer
 */
function initSocket(httpServer) {
  const { Server } = require('socket.io');

  const io = new Server(httpServer, {
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  // ---------------------------------------------------------
  // STEP 1: Authenticate every Socket.IO connection with JWT
  // ---------------------------------------------------------
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      return next(new Error('Authentication error: no token'));
    }
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.user = decoded; // attach user info to socket
      next();
    } catch (err) {
      next(new Error('Authentication error: invalid token'));
    }
  });

  // ---------------------------------------------------------
  // STEP 2: Subscribe to Redis channels ONCE (server-level)
  // When another server publishes, we re-emit to local clients.
  // ---------------------------------------------------------
  subscriber.subscribe(CHANNEL_CHAT, CHANNEL_TIMER, CHANNEL_RTC, CHANNEL_FILES, (err) => {
    if (err) console.error('[Socket] Redis subscribe error:', err);
    else console.log('[Socket] Subscribed to Redis channels:', CHANNEL_CHAT, CHANNEL_TIMER);
  });

  subscriber.on('message', (channel, rawMessage) => {
    const data = JSON.parse(rawMessage);

    if (channel === CHANNEL_CHAT) {
      // Deliver message to all clients in that room on THIS server
      // (clients on OTHER servers get it via their own subscriber)
      io.to(data.roomId).emit('new_message', data);
    }

    if (channel === CHANNEL_TIMER) {
      io.to(data.roomId).emit('timer_update', data);
    }

    if (channel === CHANNEL_RTC) {
      if (data.type === 'peer_joined' || data.type === 'peer_left') {
        io.to(data.roomId).except(data.peerId).emit(`rtc_${data.type}`, data);
        return;
      }

      const target = io.sockets.sockets.get(data.targetSocketId);
      if (target) {
        target.emit(`rtc_${data.type}`, data);
      }
    }

    if (channel === CHANNEL_FILES) {
      io.to(data.roomId).except(data.socketId).emit('room_files_changed', { roomId: data.roomId });
    }
  });

  // ---------------------------------------------------------
  // STEP 3: Per-connection event handlers
  // ---------------------------------------------------------
  io.on('connection', (socket) => {
    const { id: userId, username } = socket.user;
    const serverId = process.env.SERVER_ID || 'server1';

    console.log(`[Socket] ${username} connected on ${serverId} (socket: ${socket.id})`);

    // Mark user online in Redis (key = user:<userId>:online)
    redisClient.setex(`user:${userId}:online`, 300, serverId); // 5-min TTL, refreshed on activity

    // -------------------------------------------------------
    // join_room: client wants to join a room's socket channel
    // -------------------------------------------------------
    socket.on('join_room', async ({ roomId }) => {
      if (!roomId) return;

      try {
        const membership = await pool.query(
          'SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2',
          [roomId, userId]
        );
        if (membership.rows.length === 0) {
          socket.emit('room_error', { message: 'Join this study room before opening it.' });
          return;
        }
      } catch (err) {
        console.error('[Socket] Room membership check error:', err);
        socket.emit('room_error', { message: 'Could not verify your study room membership.' });
        return;
      }

      if (socket.currentRoom && socket.currentRoom !== roomId) {
        if (socket.rtcCallRoom) await leaveCall(socket);
        socket.leave(socket.currentRoom);
        await redisClient.srem(`room:${socket.currentRoom}:online`, userId);
      }
      socket.join(roomId); // join the Socket.IO room for this server

      // Track which room this socket is in (for disconnect cleanup)
      socket.currentRoom = roomId;

      // Add to Redis set of online users in this room
      await redisClient.sadd(`room:${roomId}:online`, userId);
      await redisClient.expire(`room:${roomId}:online`, 60 * 60); // 1h TTL

      // Notify everyone in the room
      const onlineUsers = await redisClient.smembers(`room:${roomId}:online`);
      io.to(roomId).emit('user_joined', { userId, username, onlineUsers });

      // Notify joining user if a call is already active in this room
      const participantsKey = `room:${roomId}:call:members`;
      const callMembers = await redisClient.hgetall(participantsKey);
      if (callMembers && Object.keys(callMembers).length > 0) {
        socket.emit('rtc_active_call', {
          roomId,
          activeUsers: Object.values(callMembers),
          count: Object.keys(callMembers).length,
        });
      }

      console.log(`[Socket] ${username} joined room ${roomId}`);
    });

    socket.on('leave_room', async ({ roomId }) => {
      if (!roomId || socket.currentRoom !== roomId) return;
      socket.leave(roomId);
      socket.currentRoom = null;
      if (socket.rtcCallRoom === roomId) await leaveCall(socket);
      await redisClient.srem(`room:${roomId}:online`, userId);
      const onlineUsers = await redisClient.smembers(`room:${roomId}:online`);
      io.to(roomId).emit('user_left', { userId, username, onlineUsers });
    });

    socket.on('room_file_shared', async ({ roomId }) => {
      if (!roomId || socket.currentRoom !== roomId) return;
      try {
        const membership = await pool.query(
          'SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2',
          [roomId, userId]
        );
        if (membership.rows.length === 0) return;
        await publisher.publish(CHANNEL_FILES, JSON.stringify({ roomId, socketId: socket.id }));
      } catch (err) {
        console.error('[Socket] Shared file notification error:', err);
        socket.emit('room_files_error', { message: 'File shared, but room members may need to refresh.' });
      }
    });

    socket.on('rtc_join', async ({ roomId, mode }) => {
      if (!roomId || socket.currentRoom !== roomId || !['audio', 'video'].includes(mode)) return;

      try {
        const membership = await pool.query(
          'SELECT 1 FROM room_members WHERE room_id = $1 AND user_id = $2',
          [roomId, userId]
        );
        if (membership.rows.length === 0) {
          socket.emit('rtc_error', { message: 'Join this study room before starting a call.' });
          return;
        }

        if (socket.rtcCallRoom && socket.rtcCallRoom !== roomId) await leaveCall(socket);

        const participantsKey = `room:${roomId}:call:members`;
        const peers = await redisClient.hgetall(participantsKey);
        socket.emit('rtc_peers', {
          peers: Object.entries(peers).map(([peerId, peerUsername]) => ({ peerId, username: peerUsername })),
        });
        await redisClient.hset(participantsKey, socket.id, username);
        await redisClient.expire(participantsKey, 60 * 60);
        socket.rtcCallRoom = roomId;
        await publisher.publish(CHANNEL_RTC, JSON.stringify({
          type: 'peer_joined', roomId, peerId: socket.id, username, mode,
        }));
      } catch (err) {
        console.error('[Socket] RTC join error:', err);
        socket.emit('rtc_error', { message: 'Could not join the room call. Please try again.' });
      }
    });

    socket.on('rtc_signal', async ({ roomId, targetSocketId, type, sdp, candidate }) => {
      if (!roomId || socket.rtcCallRoom !== roomId || socket.currentRoom !== roomId ||
          !targetSocketId || targetSocketId === socket.id ||
          !['offer', 'answer', 'ice_candidate'].includes(type)) return;

      try {
        const targetIsInCall = await redisClient.hexists(`room:${roomId}:call:members`, targetSocketId);
        if (!targetIsInCall) return;

        const signal = { type, roomId, targetSocketId, senderSocketId: socket.id, username };
        if (type === 'offer' || type === 'answer') signal.sdp = sdp;
        if (type === 'ice_candidate') signal.candidate = candidate;
        await publisher.publish(CHANNEL_RTC, JSON.stringify(signal));
      } catch (err) {
        console.error('[Socket] RTC signaling error:', err);
        socket.emit('rtc_error', { message: 'A call connection could not be established.' });
      }
    });

    socket.on('rtc_leave', async () => {
      await leaveCall(socket);
    });

    async function leaveCall(activeSocket, roomId = activeSocket.rtcCallRoom) {
      if (!roomId || activeSocket.rtcCallRoom !== roomId) return;
      activeSocket.rtcCallRoom = null;
      await redisClient.hdel(`room:${roomId}:call:members`, activeSocket.id);
      await publisher.publish(CHANNEL_RTC, JSON.stringify({
        type: 'peer_left', roomId, peerId: activeSocket.id, username,
      }));
    }

    // -------------------------------------------------------
    // send_message: core message flow (matches Figure 2 in PDF)
    //
    //  User A → Node 1 → saves in PG → publishes to Redis
    //           → Redis delivers → Node 2 → User B
    // -------------------------------------------------------
    socket.on('send_message', async ({ roomId, content }) => {
      if (!roomId || !content?.trim()) return;

      try {
        // 1. SAVE in PostgreSQL first (message is never lost)
        const result = await pool.query(
          `INSERT INTO messages (room_id, user_id, content)
           VALUES ($1, $2, $3)
           RETURNING id, content, created_at`,
          [roomId, userId, content.trim()]
        );
        const message = result.rows[0];

        // 2. Build the event payload
        const payload = {
          id:        message.id,
          roomId,
          userId,
          username,
          content:   message.content,
          createdAt: message.created_at,
          serverId,  // shows which server the message originated from
        };

        // 3. PUBLISH to Redis (all servers receive this via subscriber above)
        await publisher.publish(CHANNEL_CHAT, JSON.stringify(payload));

        console.log(`[Socket] Message from ${username} in room ${roomId} published to Redis`);

      } catch (err) {
        console.error('[Socket] send_message error:', err);
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // -------------------------------------------------------
    // timer_start: broadcast a shared focus timer to all users
    //              in the same room (across all servers)
    // -------------------------------------------------------
    socket.on('timer_start', async ({ roomId, durationMinutes }) => {
      if (!roomId) return;

      const timerState = {
        type:            'start',
        roomId,
        startedBy:       username,
        durationMinutes: durationMinutes || 25,
        startedAt:       new Date().toISOString(),
        serverId,
      };

      // Store in Redis so late-joiners can see the timer state
      await redisClient.setex(
        `timer:${roomId}`,
        durationMinutes * 60,
        JSON.stringify(timerState)
      );

      // Broadcast via Redis pub/sub so all servers are notified
      await publisher.publish(CHANNEL_TIMER, JSON.stringify(timerState));
      console.log(`[Socket] Timer started in room ${roomId} by ${username}`);
    });

    // -------------------------------------------------------
    // timer_stop: stop the shared focus timer
    // -------------------------------------------------------
    socket.on('timer_stop', async ({ roomId }) => {
      if (!roomId) return;

      await redisClient.del(`timer:${roomId}`);

      const payload = { type: 'stop', roomId, stoppedBy: username, serverId };
      await publisher.publish(CHANNEL_TIMER, JSON.stringify(payload));
      console.log(`[Socket] Timer stopped in room ${roomId} by ${username}`);
    });

    // -------------------------------------------------------
    // get_timer: client asks for the current timer state
    // -------------------------------------------------------
    socket.on('get_timer', async ({ roomId }) => {
      const timerData = await redisClient.get(`timer:${roomId}`);
      socket.emit('timer_update', timerData ? JSON.parse(timerData) : { type: 'none' });
    });

    // -------------------------------------------------------
    // disconnect: clean up Redis presence data
    // -------------------------------------------------------
    socket.on('disconnect', async () => {
      console.log(`[Socket] ${username} disconnected`);

      await leaveCall(socket);
      await redisClient.del(`user:${userId}:online`);

      if (socket.currentRoom) {
        await redisClient.srem(`room:${socket.currentRoom}:online`, userId);

        // Notify remaining room members
        const onlineUsers = await redisClient.smembers(`room:${socket.currentRoom}:online`);
        io.to(socket.currentRoom).emit('user_left', { userId, username, onlineUsers });
      }
    });
  });

  return io;
}

module.exports = { initSocket };
