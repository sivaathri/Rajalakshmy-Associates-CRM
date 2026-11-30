const userModel = require('../models/userModel');
const { emitEvent } = require('../socket/socketHandler');

const userController = {
  async getAll(req, res) {
    try {
      const users = await userModel.getAll();
      return res.json({ success: true, count: users.length, data: users });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const user = await userModel.getById(req.params.id);
      if (!user) return res.status(404).json({ success: false, message: 'User not found' });
      const { password: _, ...userSafe } = user;
      return res.json({ success: true, data: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getAvatar(req, res) {
    try {
      const user = await userModel.getAvatar(req.params.id);
      if (!user || (!user.avatar_data && !user.avatar)) {
        return res.status(404).json({ success: false, message: 'No avatar found for user' });
      }

      if (user.avatar_data) {
        res.setHeader('Content-Type', user.avatar_mimetype || 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(user.avatar_data);
      }

      if (typeof user.avatar === 'string' && user.avatar.startsWith('data:image/')) {
        const match = user.avatar.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const buf = Buffer.from(match[2], 'base64');
          res.setHeader('Content-Type', match[1]);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return res.send(buf);
        }
      }

      return res.status(404).json({ success: false, message: 'Avatar image could not be loaded' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async uploadAvatar(req, res) {
    try {
      const { id } = req.params;
      const { avatar } = req.body;
      let buffer = null;
      let mimetype = 'image/jpeg';
      let dataUrl = avatar || '';

      if (avatar && typeof avatar === 'string' && avatar.startsWith('data:image/')) {
        const match = avatar.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          mimetype = match[1];
          buffer = Buffer.from(match[2], 'base64');
        }
      } else if (avatar === '' || avatar === null) {
        buffer = null;
        mimetype = null;
        dataUrl = null;
      }

      const updatedUser = await userModel.updateAvatar(id, buffer, mimetype, dataUrl);
      if (!updatedUser) return res.status(404).json({ success: false, message: 'User not found' });

      const { password: _, ...userSafe } = updatedUser;
      emitEvent('user:updated', userSafe);
      return res.json({
        success: true,
        message: 'Profile image saved in database as binary successfully',
        data: userSafe
      });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const user = await userModel.create(req.body);
      const { password: _, ...userSafe } = user;
      emitEvent('user:created', userSafe);
      return res.status(201).json({ success: true, message: 'User account created', data: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const user = await userModel.update(req.params.id, req.body);
      const { password: _, ...userSafe } = user;
      emitEvent('user:updated', userSafe);
      return res.json({ success: true, message: 'User updated successfully', data: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await userModel.delete(req.params.id);
      emitEvent('user:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'User account deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = userController;
