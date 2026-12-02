const advanceModel = require('../models/advanceModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const advanceController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        records = await query(`SELECT * FROM advance_amounts WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        records = await advanceModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        records = records.filter(a => a.status === status);
      }
      if (search) {
        records = records.filter(a => matchesTextQuery(a, search, ['id', 'employeeId', 'employeeName', 'reason', 'status', 'requestDate']));
      }
      return res.json(paginateRows(records, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async request(req, res) {
    try {
      const item = await advanceModel.create(req.body);
      emitEvent('advance:requested', item);
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-adv-${item.id}`,
        type: 'approval',
        category: 'Advance Request',
        title: `Advance Request: ${item.employeeName}`,
        message: `₹${Number(item.requestedAmount).toLocaleString('en-IN')} - ${item.reason || 'Pending'}`,
        link: '/advance-requests',
        priority: 'medium',
        entityType: 'advance',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      });
      return res.status(201).json({ success: true, message: 'Advance request submitted for approval', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const { status, actionedBy, actionRemarks } = req.body;
      const item = await advanceModel.updateStatus(req.params.id, { status, actionedBy, actionRemarks });
      emitEvent('advance:status_updated', item);
      await notificationModel.deleteByKey(`notif-adv-${item.id}`);
      const isAppr = status === 'Approved';
      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-adv-stat-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Advance Request',
        title: isAppr
          ? `Advance Request Approved: ₹${Number(item.requestedAmount || 0).toLocaleString('en-IN')}`
          : 'Advance Request Rejected',
        message: isAppr
          ? `Your advance request for ₹${Number(item.requestedAmount || 0).toLocaleString('en-IN')} has been approved!`
          : `Your advance request was rejected.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`,
        link: '/advance',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'advance',
        entityId: item.id,
        createdAt: item.actionedAt || new Date().toISOString()
      });
      return res.json({ success: true, message: `Advance request marked as ${status}`, data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await advanceModel.delete(req.params.id);
      emitEvent('advance:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Advance request removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = advanceController;
