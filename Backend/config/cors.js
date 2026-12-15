const buildAllowedOrigins = () => {
  const list = [
    process.env.CLIENT_URL || 'http://localhost:5173',
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : []),
    'http://localhost:5173',
    'http://127.0.0.1:5173'
  ];
  return new Set(list.map(s => String(s || '').trim()).filter(Boolean));
};

const isOriginAllowed = (origin) => {
  // Allow same-origin / server-to-server / Electron file:// requests
  if (!origin || origin === 'null' || String(origin).startsWith('file://')) {
    return true;
  }

  const allowedOrigins = buildAllowedOrigins();
  if (allowedOrigins.has(origin)) {
    return true;
  }

  // In development, allow local network / localhost dev origins
  if (process.env.NODE_ENV !== 'production') {
    if (/^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i.test(origin)) {
      return true;
    }
  }

  return false;
};

const corsOptions = {
  origin: (origin, callback) => {
    if (isOriginAllowed(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS policy: Origin "${origin}" is not allowed.`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  maxAge: 86400
};

module.exports = { isOriginAllowed, corsOptions };
