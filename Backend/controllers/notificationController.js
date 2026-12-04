const notificationModel = require('../models/notificationModel');

const notificationController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      if (!user || !user.id) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }
      const sync = req.query?.sync !== 'false';
      const items = sync
        ? await notificationModel.syncForUser(user)
        : await notificationModel.getForUser(user.id, req.query?.limit);
      return res.json({ success: true, count: items.length, data: items });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async markAsRead(req, res) {
    try {
      const user = req.user;
      if (!user || !user.id) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }
      await notificationModel.markAsRead(user.id, req.params.id);
      return res.json({ success: true, message: 'Notification marked as read' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async markAllAsRead(req, res) {
    try {
      const user = req.user;
      if (!user || !user.id) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }
      await notificationModel.markAllAsRead(user.id);
      return res.json({ success: true, message: 'All notifications marked as read' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async resetRead(req, res) {
    try {
      const user = req.user;
      if (!user || !user.id) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }
      await notificationModel.resetRead(user.id);
      return res.json({ success: true, message: 'Notification read status reset' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async clearAll(req, res) {
    try {
      const user = req.user;
      if (!user || !user.id) {
        return res.status(401).json({ success: false, message: 'Unauthorized' });
      }
      await notificationModel.clearAllForUser(user.id);
      return res.json({ success: true, message: 'All notifications cleared' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = notificationController;
