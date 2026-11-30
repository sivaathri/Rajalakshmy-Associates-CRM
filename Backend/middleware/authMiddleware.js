const jwt = require('jsonwebtoken');

const authMiddleware = (req, res, next) => {
  // 1. Extract token from Authorization header or query
  const authHeader = req.headers.authorization;
  let token = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  const secret = process.env.JWT_SECRET || 'rajalakshmy_crm_secret_key_2026';

  if (token) {
    try {
      const decoded = jwt.verify(token, secret);
      req.user = decoded; // { id, name, role }
      return next();
    } catch (err) {
      console.warn('[JWT Auth Middleware] Token invalid or expired:', err.message);
      return res.status(401).json({ success: false, message: 'Invalid or expired session token. Please log in again.' });
    }
  }

  // 2. Support fallback user headers for backward compatibility or initial handshakes
  const fallbackId = req.headers['x-user-id'] || req.query.userId;
  const fallbackRole = req.headers['x-user-role'] || req.query.userRole;
  const fallbackName = req.headers['x-user-name'] || req.query.userName;
  if (fallbackId) {
    req.user = { id: fallbackId, role: fallbackRole || 'RM', name: fallbackName || '' };
    return next();
  }

  req.user = null;
  next();
};

module.exports = authMiddleware;
