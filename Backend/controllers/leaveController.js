const leaveModel = require('../models/leaveModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const leaveController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let leaves;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        leaves = await query(`SELECT * FROM leaves WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        leaves = await leaveModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        leaves = leaves.filter(l => l.status === status);
      }
      if (search) {
        leaves = leaves.filter(l => matchesTextQuery(l, search, ['id', 'employeeId', 'employeeName', 'employeeRole', 'leaveType', 'reason', 'status']));
      }
      return res.json(paginateRows(leaves, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async apply(req, res) {
    try {
      const leave = await leaveModel.create(req.body);
      emitEvent('leave:applied', leave);
      const leavePeriodText = leave.startDate
        ? (leave.endDate && leave.endDate !== leave.startDate
            ? `${notificationModel.formatDateDDMMYYYY(leave.startDate)} to ${notificationModel.formatDateDDMMYYYY(leave.endDate)}`
            : notificationModel.formatDateDDMMYYYY(leave.startDate))
        : (leave.duration || 'requested date');
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-leave-${leave.id}`,
        type: 'approval',
        category: 'Leave Approval',
        title: `Leave Application: ${leave.employeeName}`,
        message: `${leave.leaveType} (${leavePeriodText}) - ${leave.reason || 'Pending review'}`,
        link: '/approve-leaves',
        priority: 'medium',
        entityType: 'leave',
        entityId: leave.id,
        createdAt: leave.requestedAt || leave.createdAt || new Date().toISOString()
      });
      return res.status(201).json({ success: true, message: 'Leave application submitted for approval', data: leave });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const { status, actionedBy, actionRemarks } = req.body;
      const leave = await leaveModel.updateStatus(req.params.id, { status, actionedBy, actionRemarks });
      emitEvent('leave:status_updated', leave);
      await notificationModel.deleteByKey(`notif-leave-${leave.id}`);
      const isAppr = status === 'Approved';
      const nowIso = leave.actionedAt || new Date().toISOString();
      const leavePeriodText = leave.startDate
        ? (leave.endDate && leave.endDate !== leave.startDate
            ? `${notificationModel.formatDateDDMMYYYY(leave.startDate)} to ${notificationModel.formatDateDDMMYYYY(leave.endDate)}`
            : notificationModel.formatDateDDMMYYYY(leave.startDate))
        : (leave.duration || 'requested date');
      await notificationModel.upsertForUser(leave.employeeId, {
        notifKey: `notif-leave-status-${leave.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Leave Application',
        title: isAppr ? 'Leave Application Approved' : 'Leave Application Rejected',
        message: `Your leave application (${leave.leaveType}) was ${status.toLowerCase()} by ${actionedBy || 'Admin'}.${actionRemarks ? ` Remarks: "${actionRemarks}"` : ''}`,
        link: '/attendance',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'leave',
        entityId: leave.id,
        createdAt: nowIso
      });
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-admin-leave-${leave.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Leave Approval',
        title: isAppr ? `Leave Approved: ${leave.employeeName}` : `Leave Rejected: ${leave.employeeName}`,
        message: `${leave.leaveType} (${leavePeriodText}) • ${status} by ${actionedBy || 'Admin'}${actionRemarks ? ` — "${actionRemarks}"` : ''}`,
        link: '/approve-leaves',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'leave',
        entityId: leave.id,
        createdAt: nowIso
      });
      return res.json({ success: true, message: `Leave application marked as ${status}`, data: leave });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await leaveModel.delete(req.params.id);
      emitEvent('leave:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('leave', req.params.id);
      return res.json({ success: true, message: 'Leave record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = leaveController;
