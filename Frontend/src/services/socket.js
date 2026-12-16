import { io } from 'socket.io-client';

const getSocketUrl = () => {
  const envUrl = import.meta.env.VITE_SOCKET_URL;
  if (envUrl !== undefined && envUrl !== '') {
    return String(envUrl).trim().replace(/\/api\/?$/i, '');
  }
  return undefined; // Connects to same-origin host via Vite proxy (zero CORS / zero OPTIONS)
};

const SOCKET_URL = getSocketUrl();

let socket = null;
let activeSocketUser = null;
let activeSocketToken = null;

const getStoredToken = () => {
  try {
    return sessionStorage.getItem('rajalakshmy_token') || '';
  } catch {
    return '';
  }
};

export const initSocketClient = (currentUser = null) => {
  const token = getStoredToken();
  activeSocketUser = currentUser || null;

  // Disconnect and skip connecting when logged out or missing JWT
  if (!currentUser || !token) {
    activeSocketToken = null;
    if (socket) {
      try { socket.disconnect(); } catch {}
      socket = null;
    }
    return null;
  }

  if (socket) {
    if (activeSocketToken !== token) {
      activeSocketToken = token;
      socket.auth = { token };
      if (socket.connected) {
        socket.disconnect();
      }
      socket.connect();
    } else if (socket.connected) {
      socket.emit('join_user', activeSocketUser?.id || null);
      socket.emit('join_role', activeSocketUser?.role || null);
    }
    return socket;
  }

  try {
    activeSocketToken = token;
    socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      auth: (cb) => cb({ token: getStoredToken() }),
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
      timeout: 10000
    });

    socket.on('connect', () => {
      console.log(`[Socket.io Client] Connected to server at ${SOCKET_URL || 'same-origin'}`);
      socket.emit('join_user', activeSocketUser?.id || null);
      socket.emit('join_role', activeSocketUser?.role || null);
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
