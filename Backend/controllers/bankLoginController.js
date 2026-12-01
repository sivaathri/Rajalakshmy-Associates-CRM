const bankLoginModel = require('../models/bankLoginModel');
const { query } = require('../config/db');
const { emitEvent, emitToRole, emitToUser } = require('../socket/socketHandler');

const parseJsonSafe = (val, fallback) => {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return fallback;
};

const bankLoginController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let logins;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        const rows = await query(
          `SELECT * FROM bank_logins WHERE assignedRMId = ? OR createdBy = ? OR submittedBy = ? ORDER BY createdAt DESC`,
          [user.id, user.id, user.id]
        );
        logins = rows.map(row => ({
          ...row,
          loginId: row.id,
          fileNumber: Number(row.fileNumber || 1),
          updates: parseJsonSafe(row.updates, []),
          disbursementDetails: parseJsonSafe(row.disbursementDetails, null)
        }));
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
      const payload = {
        ...req.body,
        createdBy: req.body.createdBy || req.user?.id,
        createdByName: req.body.createdByName || req.user?.name,
        createdByRole: req.body.createdByRole || req.user?.role,
        submittedBy: req.body.submittedBy || req.user?.id,
        submittedByName: req.body.submittedByName || req.user?.name
      };
      const result = await bankLoginModel.create(payload);
      const { mappedCustomer, ...item } = result;

      emitEvent('bankLogin:created', item);
      if (mappedCustomer && mappedCustomer.id) {
        emitEvent('customer:updated', mappedCustomer);
        emitEvent('customer:mapped', {
          customerId: item.customerId,
          databaseId: item.databaseId,
          mobile: item.mobile,
          customer: mappedCustomer
        });
      }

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
      return res.status(201).json({
        success: true,
        message: 'Bank login file created and mapped with Customer ID',
        data: item,
        mappedCustomer
      });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const item = await bankLoginModel.update(req.params.id, req.body);
      if (item && item.id) {
        emitEvent('bankLogin:updated', item);
        if (item.assignedRMId && ['Disbursed', 'Rejected'].includes(item.status)) {
          emitToUser(item.assignedRMId, 'notification:new', {
            type: item.status === 'Disbursed' ? 'status' : 'alert',
            category: 'Bank File',
            title: `Bank Login ${item.status}: ${item.customerName}`,
            message: `${item.bankName} (${item.loanType || 'Loan'}) marked as ${item.status}.`,
            link: '/bank-logins'
          });
        }
      }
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
