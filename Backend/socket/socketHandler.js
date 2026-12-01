const { Server } = require('socket.io');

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
    cors: {
      origin: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      credentials: true
    }
  });

  // Periodically sweep expired locks so abandoned selections reappear to other users
  setInterval(() => {
    if (pruneExpiredCallLocks()) {
      broadcastCallLocks();
    }
  }, 15000);

  io.on('connection', (socket) => {
    console.log(`[Socket.io] Client connected: ${socket.id}`);

    // Send active call locks immediately to newly connected client
    socket.emit('call:locks_updated', serializeCallLocks());

    // Join user-specific room (leave any previous user room first so account switches stay isolated)
    socket.on('join_user', (userId) => {
      for (const room of socket.rooms) {
        if (room.startsWith('user_')) socket.leave(room);
      }
      if (userId) {
        socket.join(`user_${userId}`);
        console.log(`[Socket.io] Socket ${socket.id} joined user_${userId}`);
      }
    });

    // Join role-specific room (e.g. role_admin, role_ops, role_rm)
    socket.on('join_role', (role) => {
      for (const room of socket.rooms) {
        if (room.startsWith('role_')) socket.leave(room);
      }
      if (role) {
        const roleLower = String(role).toLowerCase();
        socket.join(`role_${roleLower}`);
        console.log(`[Socket.io] Socket ${socket.id} joined role_${roleLower}`);
      }
    });

    // Real-time Telecalling Contact Locking
    socket.on('call:sync', () => {
      socket.emit('call:locks_updated', serializeCallLocks());
    });

    socket.on('call:lock', (payload = {}, ack) => {
      const { customerId, userId, userName, sessionId } = payload;
      if (!customerId || !userId) {
        if (typeof ack === 'function') ack({ ok: true });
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

      // Release any previous lock held by this socket/session before locking the new contact
      for (const [custId, lock] of activeCallLocks.entries()) {
        if (custId !== customerId && (lock.socketId === socket.id || (sessionId && lock.sessionId === sessionId))) {
          activeCallLocks.delete(custId);
        }
      }

      activeCallLocks.set(customerId, {
        customerId,
        userId,
        userName: userName || 'RM',
        sessionId: sessionId || socket.id,
        socketId: socket.id,
        lockedAt: Date.now()
      });

      broadcastCallLocks();
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('call:heartbeat', (payload = {}) => {
      const { customerId, userId, sessionId } = payload;
      const lock = customerId ? activeCallLocks.get(customerId) : null;
      if (lock && (lock.socketId === socket.id || lock.userId === userId || (sessionId && lock.sessionId === sessionId))) {
        lock.lockedAt = Date.now();
        lock.socketId = socket.id;
      }
    });

    socket.on('call:release', (payload = {}) => {
      const { customerId, userId, sessionId } = payload || {};
      let changed = pruneExpiredCallLocks();

      if (customerId) {
        const lock = activeCallLocks.get(customerId);
        if (lock && (lock.socketId === socket.id || (sessionId && lock.sessionId === sessionId) || (userId && lock.userId === userId))) {
          activeCallLocks.delete(customerId);
          changed = true;
        }
      } else {
        for (const [custId, lock] of activeCallLocks.entries()) {
          if (lock.socketId === socket.id || (sessionId && lock.sessionId === sessionId) || (userId && lock.userId === userId)) {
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

const emitToRole = (role, eventName, data) => {
  if (io && role) {
    io.to(`role_${String(role).toLowerCase()}`).emit(eventName, data);
  }
};

module.exports = {
  initSocket,
  getIO,
  emitEvent,
  emitToUser,
  emitToRole
};
