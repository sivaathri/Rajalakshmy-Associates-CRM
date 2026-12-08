const jwt = require('jsonwebtoken');
const { query } = require('../config/db');

const authMiddleware = async (req, res, next) => {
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

      // Verify session is still active (invalidated on logout or superseded by a newer login token)
      if (decoded.jti && decoded.id) {
        const rows = await query(
          `SELECT active_session_id, status FROM users WHERE id = ? LIMIT 1`,
          [decoded.id]
        ).catch(() => null);
        if (rows && rows[0]) {
          if (rows[0].status === 'Inactive') {
            return res.status(401).json({ success: false, message: 'Account is Inactive. Please contact Admin.' });
          }
          if (rows[0].active_session_id && rows[0].active_session_id !== decoded.jti) {
            return res.status(401).json({
              success: false,
              message: 'Logged out: Your account was signed in from another browser or device.'
            });
          }
          if (!rows[0].active_session_id) {
            return res.status(401).json({ success: false, message: 'Session expired. Please log in again.' });
          }
        }
      }

      req.user = decoded; // { id, name, role, jti }
      return next();
    } catch (err) {
      console.warn('[JWT Auth Middleware] Token invalid or expired:', err.message);
      return res.status(401).json({ success: false, message: 'Invalid or expired session token. Please log in again.' });
    }
  }

  // 2. Support fallback user headers for initial compatibility
  const fallbackId = req.headers['x-user-id'] || req.query.userId;
  const fallbackRole = req.headers['x-user-role'] || req.query.userRole;
  const fallbackName = req.headers['x-user-name'] || req.query.userName;
  if (fallbackId) {
    req.user = { id: fallbackId, role: fallbackRole || 'RM', name: fallbackName || '' };
    return next();
  }

  req.user = null;
  return next();
};

module.exports = authMiddleware;
