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
      const { name, date } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ success: false, message: 'Please enter a valid holiday title.' });
      }
      if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(String(date).trim())) {
        return res.status(400).json({ success: false, message: 'Please provide a valid holiday date.' });
      }
      const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const todayIso = istNow.toISOString().slice(0, 10);
      if (String(date).trim() < todayIso) {
        return res.status(400).json({ success: false, message: 'Past dates cannot be declared as holidays.' });
      }

      const item = await holidayModel.create({
        ...req.body,
        name: String(name).trim(),
        date: String(date).trim(),
        createdBy: req.user?.name || req.user?.id || 'Admin',
        declaredBy: req.user?.name || req.user?.id || 'Admin'
      });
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
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      const deleted = await holidayModel.delete(req.params.id);
      if (!deleted) {
        return res.status(404).json({ success: false, message: 'Holiday not found' });
      }
      await notificationModel.deleteByKey(`notif-holiday-${req.params.id}`);
      emitEvent('holiday:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Holiday deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = holidayController;
