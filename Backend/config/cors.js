const buildAllowedOrigins = () => {
  const list = [
    process.env.CLIENT_URL,
    ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : [])
  ];
  return new Set(list.map(s => String(s || '').trim()).filter(Boolean));
};

const isOriginAllowed = (origin) => {
  // Allow server-to-server requests with no Origin header, or Electron file:// origins
  if (!origin || String(origin).startsWith('file://')) {
    return true;
  }
  if (origin === 'null') {
    return process.env.NODE_ENV !== 'production' || process.env.ALLOW_NULL_ORIGIN === 'true';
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
