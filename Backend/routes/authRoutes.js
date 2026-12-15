const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_MAX_ATTEMPTS = 15;
const loginAttempts = new Map(); // key -> { count, resetAt }

const loginRateLimiter = (req, res, next) => {
  const now = Date.now();
  if (loginAttempts.size > 500) {
    for (const [k, entry] of loginAttempts.entries()) {
      if (entry.resetAt <= now) loginAttempts.delete(k);
    }
  }

  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const empId = String(req.body?.employeeId || '').trim().toLowerCase();
  const key = `${ip}:${empId}`;
  const current = loginAttempts.get(key);

  if (current && current.resetAt > now) {
    if (current.count >= LOGIN_MAX_ATTEMPTS) {
      const retryAfterSec = Math.ceil((current.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        success: false,
        message: 'Too many login attempts. Please try again in a few minutes.'
      });
    }
    current.count += 1;
  } else {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  }

  res.on('finish', () => {
    if (res.statusCode === 200) {
      loginAttempts.delete(key);
    }
  });
  return next();
};

router.post('/login', loginRateLimiter, authController.login);
router.post('/logout', authController.logout);
router.get('/me', authController.getCurrentUser);

module.exports = router;
