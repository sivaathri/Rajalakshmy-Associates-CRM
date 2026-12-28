const jwt = require('jsonwebtoken');
const { query } = require('../config/db');
const { getJwtSecret } = require('../config/jwt');

const authMiddleware = async (req, res, next) => {
  // 1. Extract token strictly from Authorization Bearer header (never URL query strings)
  const authHeader = req.headers.authorization;
  let token = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  }

  if (token) {
    try {
      const secret = getJwtSecret();
      const decoded = jwt.verify(token, secret);

      // Verify user still exists, is active, and session is still valid (fail closed on missing row or DB error)
      if (!decoded.jti || !decoded.id) {
        return res.status(401).json({ success: false, message: 'Invalid session token. Please log in again.' });
      }
      const rows = await query(
        `SELECT id, name, role, active_session_id, status FROM users WHERE id = ? LIMIT 1`,
        [decoded.id]
      );
      if (!rows || !rows[0]) {
        return res.status(401).json({ success: false, message: 'Account no longer exists or session invalidated.' });
      }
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

      // Bind live identity & role from DB so role changes/demotions take effect immediately
      req.user = {
        ...decoded,
        id: rows[0].id,
        name: rows[0].name,
        role: rows[0].role
      };
      return next();
    } catch (err) {
      console.warn('[JWT Auth Middleware] Token invalid or expired:', err.message);
      return res.status(401).json({ success: false, message: 'Invalid or expired session token. Please log in again.' });
    }
  }

  req.user = null;
  return next();
};

authMiddleware.optionalAuth = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, getJwtSecret());
      req.user = decoded;
    } catch {
      req.user = null;
    }
  }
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
  const isSelf =
    Boolean(req.params?.id) &&
    String(req.user.id || '').trim().toLowerCase() === String(req.params.id || '').trim().toLowerCase();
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
