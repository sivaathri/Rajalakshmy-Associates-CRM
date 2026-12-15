const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const { getJwtSecret } = require('../config/jwt');

const authMiddleware = async (req, res, next) => {
  // 1. Extract token from Authorization header or query
  const authHeader = req.headers.authorization;
  let token = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  const secret = getJwtSecret();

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

  req.user = null;
  return next();
};

const requireAuth = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in.'
    });
  }
  return next();
};

const hasAllowedRole = (userRole, allowedRoles) => {
  const normalizedUserRole = String(userRole || '').trim().toLowerCase();
  return allowedRoles.some(r => String(r || '').trim().toLowerCase() === normalizedUserRole);
};

const requireRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in.'
    });
  }
  if (!hasAllowedRole(req.user.role, allowedRoles)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: insufficient permissions for this action.'
    });
  }
  return next();
};

const requireSelfOrRole = (...allowedRoles) => (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required. Please log in.'
    });
  }
  const isSelf = req.params?.id && String(req.user.id) === String(req.params.id);
  if (!isSelf && !hasAllowedRole(req.user.role, allowedRoles)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: insufficient permissions for this action.'
    });
  }
  return next();
};

authMiddleware.requireAuth = requireAuth;
authMiddleware.requireRole = requireRole;
authMiddleware.requireSelfOrRole = requireSelfOrRole;

module.exports = authMiddleware;
