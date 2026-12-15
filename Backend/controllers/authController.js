const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const userModel = require('../models/userModel');
const { query } = require('../config/db');
const { emitToUser } = require('../socket/socketHandler');

const authController = {
  async login(req, res) {
    try {
      const { employeeId, password } = req.body;
      if (!employeeId) {
        return res.status(400).json({ success: false, message: 'Employee ID is required.' });
      }

      const user = await userModel.getByCredentials(employeeId);
      if (!user) {
        return res.status(401).json({ success: false, message: 'Invalid credentials or user not found.' });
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

      const secret = process.env.JWT_SECRET || 'rajalakshmy_crm_secret_key_2026';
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

      const secret = process.env.JWT_SECRET || 'rajalakshmy_crm_secret_key_2026';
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
