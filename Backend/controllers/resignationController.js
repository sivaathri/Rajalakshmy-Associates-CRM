const resignationModel = require('../models/resignationModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const resignationController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        records = await query(`SELECT * FROM resignations WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        records = await resignationModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        records = records.filter(r => r.status === status);
      }
      if (search) {
        records = records.filter(r => matchesTextQuery(r, search, ['id', 'employeeId', 'employeeName', 'department', 'reason', 'status']));
      }
      return res.json(paginateRows(records, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async submit(req, res) {
    try {
      const item = await resignationModel.create(req.body);
      emitEvent('resignation:submitted', item);
      await notificationModel.createForRoles(['admin'], {
        notifKey: `notif-res-${item.id}`,
        type: 'approval',
        category: 'Resignation',
        title: `Resignation Notice: ${item.employeeName}`,
        message: `${item.department || 'Operations'} - ${item.reason || 'Notice submitted'}`,
        link: '/resignation',
        priority: 'high',
        entityType: 'resignation',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      });
      return res.status(201).json({ success: true, message: 'Resignation notice submitted', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const { status, actionedBy, actionRemarks } = req.body;
      const item = await resignationModel.updateStatus(req.params.id, { status, actionedBy, actionRemarks });
      emitEvent('resignation:status_updated', item);
      await notificationModel.deleteByKey(`notif-res-${item.id}`);
      const isAppr = status === 'Approved';
      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-res-stat-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Resignation',
        title: isAppr ? 'Resignation Notice Accepted' : 'Resignation Notice Declined',
        message: isAppr
          ? `Your resignation notice submitted on ${item.resignationDate ? notificationModel.formatDateDDMMYYYY(item.resignationDate) : 'recent date'} has been accepted.`
          : `Your resignation notice was declined.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`,
        link: '/resignation',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'resignation',
        entityId: item.id,
        createdAt: item.actionedAt || new Date().toISOString()
      });
      return res.json({ success: true, message: `Resignation notice marked as ${status}`, data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await resignationModel.delete(req.params.id);
      emitEvent('resignation:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('resignation', req.params.id);
      return res.json({ success: true, message: 'Resignation record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = resignationController;
