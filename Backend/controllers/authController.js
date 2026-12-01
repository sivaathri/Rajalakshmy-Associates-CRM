const userModel = require('../models/userModel');
const jwt = require('jsonwebtoken');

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

      // Default password check
      const expectedPassword = user.password || 'admin123';
      if (password && password !== expectedPassword) {
        return res.status(401).json({ success: false, message: 'Incorrect password. Please try again.' });
      }

      const secret = process.env.JWT_SECRET || 'rajalakshmy_crm_secret_key_2026';
      const token = jwt.sign(
        { id: user.id, name: user.name, role: user.role },
        secret,
        { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
      );

      const { password: _, ...userSafe } = user;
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
      const userId = req.user?.id || req.query.id;
      if (!userId) {
        return res.status(401).json({ success: false, message: 'Not authenticated' });
      }
      const user = await userModel.getById(userId);
      if (!user) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      if (user.status === 'Inactive') {
        return res.status(403).json({ success: false, message: 'Account is Inactive' });
      }
      const secret = process.env.JWT_SECRET || 'rajalakshmy_crm_secret_key_2026';
      const token = jwt.sign(
        { id: user.id, name: user.name, role: user.role },
        secret,
        { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
      );
      const { password: _, ...userSafe } = user;
      return res.json({ success: true, token, user: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = authController;
