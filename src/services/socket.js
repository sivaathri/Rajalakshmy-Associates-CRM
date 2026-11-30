import { io } from 'socket.io-client';

const getSocketUrl = () => {
  const envUrl = import.meta.env.VITE_SOCKET_URL;
  if (typeof window !== 'undefined' && window.location && window.location.hostname) {
    const host = window.location.hostname;
    if (host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:5000`;
    }
  }
  return envUrl || 'http://localhost:5000';
};

const SOCKET_URL = getSocketUrl();

let socket = null;

export const initSocketClient = (currentUser = null) => {
  if (socket) return socket;

  try {
    socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
      timeout: 10000
    });

    socket.on('connect', () => {
      console.log(`[Socket.io Client] Connected to server at ${SOCKET_URL}`);
      if (currentUser?.id) {
        socket.emit('join_user', currentUser.id);
      }
      if (currentUser?.role) {
        socket.emit('join_role', currentUser.role);
      }
    });

    socket.on('disconnect', (reason) => {
      console.log(`[Socket.io Client] Disconnected:`, reason);
    });

    socket.on('connect_error', (err) => {
      console.warn(`[Socket.io Client] Connection error:`, err.message);
    });
  } catch (err) {
    console.warn(`[Socket.io Client] Failed to initialize socket:`, err.message);
  }

  return socket;
};

export const getSocket = () => socket;

export const joinUserRoom = (userId) => {
  if (socket && socket.connected && userId) {
    socket.emit('join_user', userId);
  }
};

export const joinRoleRoom = (role) => {
  if (socket && socket.connected && role) {
    socket.emit('join_role', role);
  }
};
