const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const { getJwtSecret } = require('../config/jwt');
const { corsOptions } = require('../config/cors');

let io = null;
const CALL_LOCK_TTL_MS = 45000;
const activeCallLocks = new Map(); // customerId -> { customerId, userId, userName, sessionId, socketId, lockedAt }

const pruneExpiredCallLocks = () => {
  const now = Date.now();
  let removed = false;
  for (const [custId, lock] of activeCallLocks.entries()) {
    if (!lock || !lock.userId || (now - lock.lockedAt) >= CALL_LOCK_TTL_MS) {
      activeCallLocks.delete(custId);
      removed = true;
    }
  }
  return removed;
};

const serializeCallLocks = () => {
  pruneExpiredCallLocks();
  const obj = {};
  for (const [custId, lock] of activeCallLocks.entries()) {
    obj[custId] = {
      userId: lock.userId,
      userName: lock.userName,
      sessionId: lock.sessionId,
      lockedAt: lock.lockedAt
    };
  }
  return obj;
};

const broadcastCallLocks = () => {
  if (io) {
    io.emit('call:locks_updated', serializeCallLocks());
  }
};

const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: corsOptions
  });

  // Verify JWT and active session on every Socket.IO handshake
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const token =
        socket.handshake.auth?.token ||
        (authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null) ||
        null;

      if (!token) {
        return next(new Error('Unauthorized: authentication token required'));
      }

      const decoded = jwt.verify(token, getJwtSecret());
      if (!decoded.jti || !decoded.id) {
        return next(new Error('Unauthorized: invalid session token'));
      }
      const rows = await query(
        `SELECT id, name, role, active_session_id, status FROM users WHERE id = ? LIMIT 1`,
        [decoded.id]
      );
      if (!rows || !rows[0]) {
        return next(new Error('Unauthorized: account no longer exists'));
      }
      if (rows[0].status === 'Inactive') {
        return next(new Error('Unauthorized: account is inactive'));
      }
      if (!rows[0].active_session_id || rows[0].active_session_id !== decoded.jti) {
        return next(new Error('Unauthorized: session expired or superseded'));
      }

      socket.user = {
        ...decoded,
        id: rows[0].id,
        name: rows[0].name,
        role: rows[0].role
      };
      return next();
    } catch (err) {
      return next(new Error('Unauthorized: invalid or expired token'));
    }
  });

  // Periodically sweep expired locks so abandoned selections reappear to other users
  setInterval(() => {
    if (pruneExpiredCallLocks()) {
      broadcastCallLocks();
    }
  }, 15000);

  io.on('connection', (socket) => {
    console.log(`[Socket.io] Client connected: ${socket.id} (${socket.user?.id || 'unknown'})`);

    // Auto-join verified user & role rooms from authenticated JWT
    if (socket.user?.id) {
      socket.join(`user_${socket.user.id}`);
    }
    if (socket.user?.role) {
      socket.join(`role_${String(socket.user.role).toLowerCase()}`);
    }

    // Send active call locks immediately to newly connected client
    socket.emit('call:locks_updated', serializeCallLocks());

    // Join user-specific room (restricted strictly to authenticated socket.user.id)
    socket.on('join_user', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('user_')) socket.leave(room);
      }
      if (socket.user?.id) {
        socket.join(`user_${socket.user.id}`);
      }
    });

    // Join role-specific room (restricted strictly to authenticated socket.user.role)
    socket.on('join_role', () => {
      for (const room of socket.rooms) {
        if (room.startsWith('role_')) socket.leave(room);
      }
      if (socket.user?.role) {
        const roleLower = String(socket.user.role).toLowerCase();
        socket.join(`role_${roleLower}`);
      }
    });

    // Real-time Telecalling Contact Locking
    socket.on('call:sync', () => {
      socket.emit('call:locks_updated', serializeCallLocks());
    });

    socket.on('call:lock', (payload = {}, ack) => {
      const { customerId, sessionId } = payload || {};
      const userId = socket.user?.id;
      const userName = socket.user?.name || userId || 'RM';
      if (!customerId || !userId) {
        if (typeof ack === 'function') ack({ ok: false, message: 'customerId is required' });
        return;
      }

      pruneExpiredCallLocks();
      const existing = activeCallLocks.get(customerId);
      if (existing && existing.userId !== userId) {
        socket.emit('call:locks_updated', serializeCallLocks());
        if (typeof ack === 'function') {
          ack({ ok: false, lockedByName: existing.userName || 'another user' });
        }
        return;
      }

      // Release any previous lock held by this socket before locking the new contact
      for (const [custId, lock] of activeCallLocks.entries()) {
        if (custId !== customerId && (lock.socketId === socket.id || (lock.userId === userId && sessionId && lock.sessionId === sessionId))) {
          activeCallLocks.delete(custId);
        }
      }

      activeCallLocks.set(customerId, {
        customerId,
        userId,
        userName,
        sessionId: sessionId || socket.id,
        socketId: socket.id,
        lockedAt: Date.now()
      });

      broadcastCallLocks();
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('call:heartbeat', (payload = {}) => {
      const { customerId } = payload || {};
      const userId = socket.user?.id;
      const lock = customerId ? activeCallLocks.get(customerId) : null;
      if (lock && (lock.socketId === socket.id || (userId && lock.userId === userId))) {
        lock.lockedAt = Date.now();
        lock.socketId = socket.id;
      }
    });

    socket.on('call:release', (payload = {}) => {
      const { customerId } = payload || {};
      const userId = socket.user?.id;
      let changed = pruneExpiredCallLocks();

      if (customerId) {
        const lock = activeCallLocks.get(customerId);
        if (lock && (lock.socketId === socket.id || (userId && lock.userId === userId))) {
          activeCallLocks.delete(customerId);
          changed = true;
        }
      } else {
        for (const [custId, lock] of activeCallLocks.entries()) {
          if (lock.socketId === socket.id || (userId && lock.userId === userId)) {
            activeCallLocks.delete(custId);
            changed = true;
          }
        }
      }

      if (changed) {
        broadcastCallLocks();
      }
    });

    socket.on('disconnect', () => {
      console.log(`[Socket.io] Client disconnected: ${socket.id}`);
      let changed = false;
      for (const [custId, lock] of activeCallLocks.entries()) {
        if (lock.socketId === socket.id) {
          activeCallLocks.delete(custId);
          changed = true;
        }
      }
      if (changed) {
        broadcastCallLocks();
      }
    });
  });

  return io;
};

const getIO = () => {
  return io;
};

const emitEvent = (eventName, data) => {
  if (io) {
    io.emit(eventName, data);
  }
};

const emitToUser = (userId, eventName, data) => {
  if (io && userId) {
    io.to(`user_${userId}`).emit(eventName, data);
  }
};

const emitToRole = (roles, eventName, data) => {
  if (!io) return;
  const list = Array.isArray(roles) ? roles : [roles];
  const rooms = list
    .map(r => String(r || '').trim().toLowerCase())
    .filter(Boolean)
    .map(r => `role_${r}`);
  if (rooms.length > 0) {
    io.to(rooms).emit(eventName, data);
  }
};

const emitScoped = ({ roles = [], userIds = [] }, eventName, data) => {
  if (!io) return;
  const rooms = new Set();
  (Array.isArray(roles) ? roles : [roles]).forEach(r => {
    const norm = String(r || '').trim().toLowerCase();
    if (norm) rooms.add(`role_${norm}`);
  });
  (Array.isArray(userIds) ? userIds : [userIds]).forEach(id => {
    const clean = String(id || '').trim();
    if (clean) rooms.add(`user_${clean}`);
  });
  if (rooms.size > 0) {
    io.to([...rooms]).emit(eventName, data);
  }
};

module.exports = {
  initSocket,
  getIO,
  emitEvent,
  emitToUser,
  emitToRole,
  emitScoped
};
