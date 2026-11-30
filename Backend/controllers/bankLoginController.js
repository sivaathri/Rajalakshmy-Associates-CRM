const bankLoginModel = require('../models/bankLoginModel');
const { query } = require('../config/db');
const { emitEvent, emitToRole } = require('../socket/socketHandler');

const bankLoginController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let logins;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        logins = await query(
          `SELECT * FROM bank_logins WHERE assignedRMId = ? OR createdBy = ? OR submittedBy = ? ORDER BY createdAt DESC`,
          [user.id, user.id, user.id]
        );
      } else {
        logins = await bankLoginModel.getAll();
      }
      return res.json({ success: true, count: logins.length, data: logins });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const item = await bankLoginModel.getById(req.params.id);
      if (!item) return res.status(404).json({ success: false, message: 'Bank login not found' });
      return res.json({ success: true, data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const item = await bankLoginModel.create(req.body);
      emitEvent('bankLogin:created', item);
      emitToRole('admin', 'notification:new', {
        type: 'new_login',
        title: `New Login: ${item.customerName}`,
        message: `${item.bankName} (${item.loanType}) created by ${item.createdByName || 'RM'}`
      });
      emitToRole('ops', 'notification:new', {
        type: 'new_login',
        title: `New Login: ${item.customerName}`,
        message: `${item.bankName} (${item.loanType}) created by ${item.createdByName || 'RM'}`
      });
      return res.status(201).json({ success: true, message: 'Bank login file created', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const item = await bankLoginModel.update(req.params.id, req.body);
      emitEvent('bankLogin:updated', item);
      return res.json({ success: true, message: 'Bank login updated', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await bankLoginModel.delete(req.params.id);
      emitEvent('bankLogin:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Bank login deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = bankLoginController;
