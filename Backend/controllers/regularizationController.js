const regularizationModel = require('../models/regularizationModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const regularizationController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        records = await query(`SELECT * FROM attendance_regularizations WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        records = await regularizationModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        records = records.filter(r => r.status === status);
      }
      if (search) {
        records = records.filter(r => matchesTextQuery(r, search, ['id', 'employeeId', 'employeeName', 'employeeRole', 'reason', 'remarks', 'missedDate', 'formattedDate']));
      }
      return res.json(paginateRows(records, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async request(req, res) {
    try {
      if (!req.user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const item = await regularizationModel.create({
        ...req.body,
        employeeId: req.user.id,
        employeeName: req.user.name,
        employeeRole: req.user.role
      });
      emitEvent('regularization:requested', item);
      const regDateDisplay = item.formattedDate ? notificationModel.formatDateDDMMYYYY(item.formattedDate) : notificationModel.formatDateDDMMYYYY(item.missedDate);
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-reg-${item.id}`,
        type: 'approval',
        category: 'Attendance Regularization',
        title: `Regularization Request: ${item.employeeName}`,
        message: `${regDateDisplay} • ${item.reason}${item.remarks ? ` — "${item.remarks}"` : ''}`,
        link: '/approve-leaves',
        priority: 'high',
        entityType: 'regularization',
        entityId: item.id,
        createdAt: item.requestedAt || item.createdAt || new Date().toISOString()
      });
      return res.status(201).json({ success: true, message: 'Regularization request submitted to Admin', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const { status, actionedBy, actionRemarks } = req.body;
      const cleanRemarks = actionRemarks ? String(actionRemarks).trim() : '';
      const item = await regularizationModel.updateStatus(req.params.id, { status, actionedBy, actionRemarks: cleanRemarks || null });
      emitEvent('regularization:status_updated', item);
      await notificationModel.deleteByKey(`notif-reg-${item.id}`);
      if (status === 'Approved') {
        emitEvent('attendance:punched', { employeeId: item.employeeId, date: item.missedDate, status: 'Present' });
      }
      const isAppr = status === 'Approved';
      const nowIso = item.actionedAt || new Date().toISOString();
      const regDateDisplay = item.formattedDate ? notificationModel.formatDateDDMMYYYY(item.formattedDate) : notificationModel.formatDateDDMMYYYY(item.missedDate);
      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-reg-status-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Attendance Regularization',
        title: isAppr ? 'Attendance Regularized & Marked Present!' : 'Regularization Request Rejected',
        message: isAppr
          ? `Your missed punch for ${regDateDisplay} (${item.reason}) was approved by ${actionedBy || 'Admin'}. You are marked Present!`
          : `Your regularization request for ${regDateDisplay} was rejected by ${actionedBy || 'Admin'}. Remarks: ${cleanRemarks || 'Declined'}`,
        link: '/attendance',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'regularization',
        entityId: item.id,
        createdAt: nowIso
      });
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-admin-reg-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Attendance Regularization',
        title: isAppr ? `Regularization Approved: ${item.employeeName}` : `Regularization Rejected: ${item.employeeName}`,
        message: `${regDateDisplay} (${item.reason}) • Marked ${isAppr ? 'Present' : 'Rejected'} by ${actionedBy || 'Admin'}${cleanRemarks ? ` — "${cleanRemarks}"` : ''}`,
        link: '/approve-leaves',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'regularization',
        entityId: item.id,
        createdAt: nowIso
      });
      return res.json({ success: true, message: `Regularization marked as ${status}`, data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await regularizationModel.delete(req.params.id);
      emitEvent('regularization:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('regularization', req.params.id);
      return res.json({ success: true, message: 'Regularization request removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = regularizationController;
