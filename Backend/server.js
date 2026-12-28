const express = require('express');
const http = require('http');
const cors = require('cors');
const dotenv = require('dotenv');
const os = require('os');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '.env') });

const { testConnection, pool } = require('./config/db');
const { getJwtSecret } = require('./config/jwt');
const { corsOptions } = require('./config/cors');
const { initSocket, getIO } = require('./socket/socketHandler');
const userModel = require('./models/userModel');
const { ensureSchemaUpgrades } = require('./utils/schemaUpgrade');

// Import modular routes
const authRoutes = require('./routes/authRoutes');
const customerRoutes = require('./routes/customerRoutes');
const bankLoginRoutes = require('./routes/bankLoginRoutes');
const leadRoutes = require('./routes/leadRoutes');
const telecallingRoutes = require('./routes/telecallingRoutes');
const dailyActivityRoutes = require('./routes/dailyActivityRoutes');
const attendanceRoutes = require('./routes/attendanceRoutes');
const leaveRoutes = require('./routes/leaveRoutes');
const regularizationRoutes = require('./routes/regularizationRoutes');
const advanceRoutes = require('./routes/advanceRoutes');
const resignationRoutes = require('./routes/resignationRoutes');
const performanceRoutes = require('./routes/performanceRoutes');
const holidayRoutes = require('./routes/holidayRoutes');
const userRoutes = require('./routes/userRoutes');
const initRoutes = require('./routes/initRoutes');
const databaseRoutes = require('./routes/databaseRoutes');
const notificationRoutes = require('./routes/notificationRoutes');

const app = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || '0.0.0.0';
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

// Initialize Socket.io
initSocket(server, CLIENT_URL);

// Middleware
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  next();
});
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Large 50 MB JSON parser only for bulk/binary-upload endpoints; 2 MB default everywhere else
const largeJsonParser = express.json({ limit: '50mb' });
app.use(['/api/customers', '/api/daily-activities/bulk', '/api/users'], (req, res, next) => {
  if (req.method === 'POST' || req.method === 'PUT') {
    return largeJsonParser(req, res, next);
  }
  return next();
});
app.use('/api/auth/login', express.json({ limit: '64kb' }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// JWT Authentication & User Session Middleware
const authMiddleware = require('./middleware/authMiddleware');
const { requireAuth } = authMiddleware;

// Route-scoped Authentication & Public Endpoint Exemption
const PUBLIC_API_EXACT = new Set(['/api/health', '/api/auth/login', '/api/auth/logout']);
app.use('/api', (req, res, next) => {
  const pathOnly = ((req.originalUrl || req.url || '').split('?')[0]).replace(/\/+$/, '') || '/';
  if (pathOnly === '/api/health' || pathOnly === '/api/auth/login') {
    return next();
  }
  if (pathOnly === '/api/auth/logout') {
    // Allow logout to clean up active session if Bearer token is valid, without failing on stale tokens
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return next();
    return authMiddleware.optionalAuth(req, res, next);
  }
  return authMiddleware(req, res, (err) => {
    if (err) return next(err);
    return requireAuth(req, res, next);
  });
});

// Detailed API Request & Response Logger Middleware
app.use((req, res, next) => {
  const startTime = Date.now();
  const timestamp = new Date().toLocaleTimeString('en-IN', { hour12: false });
  const method = req.method;
  const url = req.originalUrl || req.url;

  // Intercept json response to capture message/status
  const originalJson = res.json.bind(res);
  let capturedBody = null;

  res.json = (body) => {
    capturedBody = body;
    if (res.statusCode >= 500 && body && typeof body === 'object') {
      return originalJson({ ...body, message: 'Internal Server Error' });
    }
    return originalJson(body);
  };

  res.on('finish', () => {
    const duration = Date.now() - startTime;
    const statusCode = res.statusCode;
    const userTag = req.user ? `👤 [${req.user.name || req.user.employeeId || req.user.role}]` : '';

    if (statusCode >= 500) {
      console.error(`\x1b[31m[${timestamp}] ❌ ${method} ${url} → ${statusCode} (${duration}ms) ${userTag}\x1b[0m`);
      if (capturedBody) {
        console.error(`\x1b[31m   ↳ Error Response:\x1b[0m`, capturedBody.message || capturedBody);
      }
    } else if (statusCode >= 400) {
      console.warn(`\x1b[33m[${timestamp}] ⚠️ ${method} ${url} → ${statusCode} (${duration}ms) ${userTag}\x1b[0m`);
      if (capturedBody) {
        console.warn(`\x1b[33m   ↳ Warning:\x1b[0m`, capturedBody.message || capturedBody);
      }
    } else {
      console.log(`\x1b[32m[${timestamp}] ✔️ ${method} ${url} → ${statusCode} (${duration}ms) ${userTag}\x1b[0m`);
      if (capturedBody && typeof capturedBody === 'object') {
        let info = '';
        if (capturedBody.message) info = `message: "${capturedBody.message}"`;
        if (Array.isArray(capturedBody.data)) {
          info += (info ? ', ' : '') + `records: ${capturedBody.data.length}`;
        } else if (capturedBody.data && typeof capturedBody.data === 'object' && capturedBody.data.id) {
          info += (info ? ', ' : '') + `id: "${capturedBody.data.id}"`;
        }
        if (info) {
          console.log(`\x1b[90m   ↳ Response: { ${info} }\x1b[0m`);
        }
      }
    }
  });

  next();
});

// Health Check Endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    server: 'Rajalakshmy Associates CRM Backend',
    socket: 'Active',
    timestamp: new Date().toISOString()
  });
});

// Mount Modular API Routes
app.use('/api/init', initRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/bank-logins', bankLoginRoutes);
app.use('/api/leads', leadRoutes);
app.use('/api/telecalling', telecallingRoutes);
app.use('/api/daily-activities', dailyActivityRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/leaves', leaveRoutes);
app.use('/api/regularizations', regularizationRoutes);
app.use('/api/advances', advanceRoutes);
app.use('/api/resignations', resignationRoutes);
app.use('/api/performance', performanceRoutes);
app.use('/api/holidays', holidayRoutes);
app.use('/api/users', userRoutes);
app.use('/api/database', databaseRoutes);
app.use('/api/notifications', notificationRoutes);

// Optional static SPA hosting fallback when SERVE_FRONTEND=true
if (process.env.SERVE_FRONTEND === 'true') {
  const fs = require('fs');
  const distDir = path.join(__dirname, '../../Frontend/dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        return next();
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }
}

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Error Handler
app.use((err, req, res, next) => {
  const timestamp = new Date().toLocaleTimeString('en-IN', { hour12: false });
  console.error(`\x1b[41m\x1b[37m[ERROR ${timestamp}] Unhandled Server Error on ${req.method} ${req.originalUrl}\x1b[0m`);
  console.error(`\x1b[31mMessage:\x1b[0m ${err.message}`);
  if (err.stack) {
    console.error(`\x1b[31mStack Trace:\x1b[0m\n${err.stack}`);
  }
  let status = err.status || 500;
  if (err.code === 'LIMIT_FILE_SIZE') status = 413;
  else if (err.name === 'MulterError') status = 400;
  const clientMessage = status >= 500 ? 'Internal Server Error' : (err.message || 'Request failed');
  res.status(status).json({ success: false, message: clientMessage });
});

// Start Server
const startServer = async () => {
  getJwtSecret();
  const dbOk = await testConnection();
  if (!dbOk) {
    console.error('[Server] Exiting because initial MySQL connection failed.');
    process.exit(1);
  }
  await ensureSchemaUpgrades();
  await userModel.ensureDefaultAdmin();
  server.listen(PORT, HOST, () => {
    const lanIps = [];
    const nets = os.networkInterfaces();
    for (const ifaceList of Object.values(nets)) {
      for (const iface of ifaceList || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          lanIps.push(iface.address);
        }
      }
    }
    console.log(`\n========================================================`);
    console.log(`  RAJALAKSHMY CRM BACKEND SERVER LISTENING ON ${HOST}:${PORT}`);
    console.log(`  - Local API:       http://localhost:${PORT}/api`);
    lanIps.forEach((ip) => {
      console.log(`  - Network IP API:  http://${ip}:${PORT}/api`);
    });
    console.log(`  - Socket.io:       http://${lanIps[0] || 'localhost'}:${PORT}`);
    console.log(`  - Database:        MySQL (${process.env.DB_NAME || 'rajalakshmy_crm'})`);
    console.log(`  - Allowed Origin:  ${CLIENT_URL}`);
    console.log(`========================================================\n`);
  });
};

const gracefulShutdown = (signal) => {
  console.log(`\n[Server] Received ${signal}, shutting down gracefully...`);
  try {
    const io = getIO();
    io?.close();
  } catch {
    // ignore if socket not initialized
  }
  server.close(async () => {
    try {
      await pool.end();
    } catch {
      // ignore pool end errors
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
};

if (require.main === module) {
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[Server] Unhandled Promise Rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Server] Uncaught Exception:', err);
    gracefulShutdown('uncaughtException');
  });
  startServer();
}

module.exports = { app, server };
