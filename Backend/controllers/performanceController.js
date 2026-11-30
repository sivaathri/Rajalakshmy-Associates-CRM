const performanceModel = require('../models/performanceModel');
const { query } = require('../config/db');
const { emitEvent, emitToRole, emitToUser } = require('../socket/socketHandler');

const performanceController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let cases;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        cases = await query(`SELECT * FROM performance_cases WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        cases = await performanceModel.getAll();
      }
      return res.json({ success: true, count: cases.length, data: cases });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const item = await performanceModel.create(req.body);
      emitEvent('performance:created', item);
      emitToRole('admin', 'notification:new', {
        type: 'approval',
        category: 'Performance',
        title: `Case Proposal: ${item.customerName || 'Client'}`,
        message: `₹${Number(item.caseAmount || 0).toLocaleString('en-IN')} (${item.caseType}) submitted by ${item.employeeName}`
      });
      return res.status(201).json({ success: true, message: 'Case proposal submitted for approval', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const { status, actionedBy, approvalDate, remarks } = req.body;
      const item = await performanceModel.updateStatus(req.params.id, { status, actionedBy, approvalDate, remarks });
      emitEvent('performance:status_updated', item);
      emitToUser(item.employeeId, 'notification:new', {
        type: status === 'Approved' ? 'status' : 'alert',
        category: 'Performance',
        title: `Proposal ${status}: ${item.customerName}`,
        message: status === 'Approved'
          ? `Your case proposal for ₹${Number(item.caseAmount || 0).toLocaleString('en-IN')} was approved by Admin!`
          : `Your case proposal was declined.${remarks ? ` Feedback: ${remarks}` : ''}`
      });
      return res.json({ success: true, message: `Proposal marked as ${status}`, data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await performanceModel.delete(req.params.id);
      emitEvent('performance:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Proposal record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = performanceController;
