const resignationModel = require('../models/resignationModel');
const { query } = require('../config/db');
const { emitEvent, emitToRole, emitToUser } = require('../socket/socketHandler');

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
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async submit(req, res) {
    try {
      const item = await resignationModel.create(req.body);
      emitEvent('resignation:submitted', item);
      emitToRole('admin', 'notification:new', {
        type: 'approval',
        category: 'Resignation',
        title: `Resignation Notice: ${item.employeeName}`,
        message: `${item.resignationDate} - ${item.reason || 'Pending review'}`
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
      emitToUser(item.employeeId, 'notification:new', {
        type: status === 'Approved' ? 'status' : 'alert',
        category: 'Resignation',
        title: status === 'Approved' ? 'Resignation Accepted' : 'Resignation Declined',
        message: status === 'Approved'
          ? `Your resignation notice submitted on ${item.resignationDate} was accepted.`
          : `Your notice was declined.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`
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
      return res.json({ success: true, message: 'Resignation record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = resignationController;
