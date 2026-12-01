const regularizationModel = require('../models/regularizationModel');
const { query } = require('../config/db');
const { emitEvent, emitToRole, emitToUser } = require('../socket/socketHandler');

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
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async request(req, res) {
    try {
      const item = await regularizationModel.create(req.body);
      emitEvent('regularization:requested', item);
      const notifPayload = {
        type: 'approval',
        category: 'Attendance Regularization',
        title: `Regularization Request: ${item.employeeName}`,
        message: `${item.formattedDate || item.missedDate} • ${item.reason} - Pending review`,
        link: '/attendance'
      };
      emitToRole('admin', 'notification:new', notifPayload);
      emitToRole('manager', 'notification:new', notifPayload);
      return res.status(201).json({ success: true, message: 'Regularization request submitted to Admin', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const { status, actionedBy, actionRemarks } = req.body;
      const item = await regularizationModel.updateStatus(req.params.id, { status, actionedBy, actionRemarks });
      emitEvent('regularization:status_updated', item);
      if (status === 'Approved') {
        emitEvent('attendance:punched', { employeeId: item.employeeId, date: item.missedDate, status: 'Present' });
      }
      emitToUser(item.employeeId, 'notification:new', {
        type: status === 'Approved' ? 'status' : 'alert',
        category: 'Attendance Regularization',
        title: status === 'Approved' ? 'Attendance Regularized & Marked Present!' : 'Regularization Request Rejected',
        message: status === 'Approved'
          ? `Your missed punch for ${item.formattedDate || item.missedDate} (${item.reason}) was approved by Admin. You are marked Present!`
          : `Your request was rejected.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`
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
      return res.json({ success: true, message: 'Regularization request removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = regularizationController;
