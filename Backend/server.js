const express = require('express');
const http = require('http');
const cors = require('cors');
const dotenv = require('dotenv');
const os = require('os');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '.env') });

const { testConnection } = require('./config/db');
const { getJwtSecret } = require('./config/jwt');
const { initSocket } = require('./socket/socketHandler');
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
app.use(cors({
  origin: true, // Dynamically allows requesting origins (localhost, 127.0.0.1, LAN IPs like 192.168.x.x, etc.)
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
  maxAge: 86400 // Cache CORS preflight for 24 hours so browser doesn't send duplicate OPTIONS requests
}));
app.options('*', cors({ origin: true, credentials: true, maxAge: 86400 }));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// JWT Authentication & User Session Middleware
const authMiddleware = require('./middleware/authMiddleware');
const { requireAuth } = authMiddleware;
app.use(authMiddleware);

const PUBLIC_API_EXACT = new Set(['/api/health', '/api/auth/login', '/api/auth/logout']);
app.use('/api', (req, res, next) => {
  const pathOnly = (req.originalUrl || req.url || '').split('?')[0];
  if (PUBLIC_API_EXACT.has(pathOnly)) return next();
  if (req.method === 'GET' && /^\/api\/users\/[^/]+\/avatar$/.test(pathOnly)) return next();
  return requireAuth(req, res, next);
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
    database: process.env.DB_NAME || 'rajalakshmy_crm',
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
  res.status(err.status || 500).json({ success: false, message: err.message || 'Internal Server Error' });
});

// Start Server
const startServer = async () => {
  getJwtSecret();
  await testConnection();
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

if (require.main === module) {
  process.on('unhandledRejection', (reason) => {
    console.error('[Server] Unhandled Promise Rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Server] Uncaught Exception:', err);
  });
  startServer();
}

module.exports = { app, server };
