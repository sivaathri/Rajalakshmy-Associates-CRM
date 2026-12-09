const holidayModel = require('../models/holidayModel');
const notificationModel = require('../models/notificationModel');
const { emitEvent } = require('../socket/socketHandler');

const holidayController = {
  async getAll(req, res) {
    try {
      const holidays = await holidayModel.getAll();
      return res.json({ success: true, count: holidays.length, data: holidays });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const item = await holidayModel.create(req.body);
      emitEvent('holiday:published', item);
      await notificationModel.createForAllActiveUsers({
        notifKey: `notif-holiday-${item.id}`,
        type: 'holiday',
        category: 'Company Holiday',
        title: `Official Holiday Declared: ${item.name}`,
        message: `${notificationModel.formatDateDDMMYYYY(item.date)} (${item.type || 'Holiday'}) • Declared by ${item.declaredBy || 'Admin'}${item.notes ? ` — ${item.notes}` : ''} • Office closed`,
        link: '/attendance',
        priority: 'high',
        entityType: 'holiday',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      });
      return res.status(201).json({ success: true, message: 'Company holiday published to all users', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await holidayModel.delete(req.params.id);
      await notificationModel.deleteByKey(`notif-holiday-${req.params.id}`);
      emitEvent('holiday:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Holiday deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = holidayController;
