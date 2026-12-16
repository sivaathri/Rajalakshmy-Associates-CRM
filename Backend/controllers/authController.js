const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const userModel = require('../models/userModel');
const { getJwtSecret } = require('../config/jwt');
const { query } = require('../config/db');
const { emitToUser } = require('../socket/socketHandler');

const authController = {
  async login(req, res) {
    try {
      const { employeeId, password } = req.body;
      const cleanEmployeeId = typeof employeeId === 'string' ? employeeId.trim() : '';
      if (!cleanEmployeeId) {
        return res.status(400).json({ success: false, message: 'Employee ID is required.' });
      }
      if (cleanEmployeeId.includes('@') || /\s/.test(cleanEmployeeId) || !/^[A-Za-z][A-Za-z0-9_-]{1,29}$/.test(cleanEmployeeId)) {
        return res.status(400).json({ success: false, message: 'Only Employee ID and password are allowed to log in.' });
      }

      const user = await userModel.getByCredentials(cleanEmployeeId);
      if (!user) {
        return res.status(401).json({ success: false, message: 'Invalid Employee ID or credentials.' });
      }

      if (user.status === 'Inactive') {
        return res.status(403).json({ success: false, message: `Account ${user.id} (${user.name}) is Inactive. Please contact Admin.` });
      }

      if (typeof password !== 'string' || !password) {
        return res.status(400).json({ success: false, message: 'Password is required.' });
      }

      if (!user.password) {
        return res.status(401).json({ success: false, message: 'Incorrect password. Please try again.' });
      }

      const isBcryptHash = /^\$2[aby]\$\d{2}\$.{53}$/.test(user.password);
      const isPasswordValid = isBcryptHash
        ? await bcrypt.compare(password, user.password)
        : password === user.password;

      if (!isPasswordValid) {
        return res.status(401).json({ success: false, message: 'Incorrect password. Please try again.' });
      }

      // Transparently migrate legacy plaintext passwords to bcrypt on successful login
      if (!isBcryptHash) {
        await userModel.update(user.id, { password }, { allowPrivileged: false }).catch(() => {});
      }

      // Generate a brand-new unique session ID (jti) so any previous token expires immediately
      const sessionId = crypto.randomUUID();
      await query(`UPDATE users SET active_session_id = ? WHERE id = ?`, [sessionId, user.id]).catch(() => {});

      // Immediately notify any other open device/browser logged in as this user
      emitToUser(user.id, 'auth:session_superseded', {
        userId: user.id,
        activeSessionId: sessionId,
        message: 'Logged out: Your account was signed in from another browser or device.'
      });

      const secret = getJwtSecret();
      const token = jwt.sign(
        { id: user.id, name: user.name, role: user.role, jti: sessionId },
        secret,
        { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
      );

      const { password: _, active_session_id: __, ...userSafe } = user;
      return res.json({
        success: true,
        message: `Welcome back, ${user.name} (${user.role})`,
        token,
        user: userSafe
      });
    } catch (error) {
      console.error('[Auth Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getCurrentUser(req, res) {
    try {
      const userId = req.user?.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Session expired or not authenticated. Please log in.' });
      }
      const user = await userModel.getById(userId);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      if (user.status === 'Inactive') {
        return res.status(403).json({ success: false, message: 'Account is Inactive' });
      }

      const secret = getJwtSecret();
      const sessionId = req.user?.jti || crypto.randomUUID();
      if (!req.user?.jti) {
        await query(`UPDATE users SET active_session_id = ? WHERE id = ?`, [sessionId, user.id]).catch(() => {});
      }
      const token = jwt.sign(
        { id: user.id, name: user.name, role: user.role, jti: sessionId },
        secret,
        { expiresIn: process.env.JWT_EXPIRES_IN || '8h' }
      );

      const { password: _, active_session_id: __, ...userSafe } = user;
      return res.json({ success: true, token, user: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async logout(req, res) {
    try {
      const userId = req.user?.id;
      if (userId) {
        await query(`UPDATE users SET active_session_id = NULL WHERE id = ?`, [userId]).catch(() => {});
      }
      return res.json({ success: true, message: 'Logged out and session token invalidated.' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = authController;
