const { Server } = require('socket.io');

let io = null;

const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: true,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
      credentials: true
    }
  });

  io.on('connection', (socket) => {
    console.log(`[Socket.io] Client connected: ${socket.id}`);

    // Join user-specific room
    socket.on('join_user', (userId) => {
      if (userId) {
        socket.join(`user_${userId}`);
        console.log(`[Socket.io] Socket ${socket.id} joined user_${userId}`);
      }
    });

    // Join role-specific room (e.g. role_admin, role_ops, role_rm)
    socket.on('join_role', (role) => {
      if (role) {
        const roleLower = String(role).toLowerCase();
        socket.join(`role_${roleLower}`);
        console.log(`[Socket.io] Socket ${socket.id} joined role_${roleLower}`);
      }
    });

    socket.on('disconnect', () => {
      console.log(`[Socket.io] Client disconnected: ${socket.id}`);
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
