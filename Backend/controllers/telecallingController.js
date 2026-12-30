const callModel = require('../models/callModel');
const customerModel = require('../models/customerModel');
const customerController = require('./customerController');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows } = require('../utils/pagination');

const ALLOWED_CALL_OUTCOMES = new Set(['OK', 'Field Visit', 'Reminder', 'Not Attend', 'No Need']);

const telecallingController = {
  async getAllCalls(req, res) {
    try {
      let calls = await callModel.getAll(req.user?.id, req.user?.role);
      const { outcome, dateRange, startDate, endDate } = req.query || {};
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      const w = new Date(Date.now() + IST_OFFSET_MS);
      const todayIso = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;

      if (outcome && outcome !== 'All') {
        calls = calls.filter(c => c.outcome === outcome);
      }
      if (dateRange === 'today') {
        calls = calls.filter(c => String(c.callDate || c.calledAt || '').slice(0, 10) === todayIso);
      } else if (dateRange === 'this-month') {
        calls = calls.filter(c => String(c.callDate || c.calledAt || '').slice(0, 7) === todayIso.slice(0, 7));
      } else if (dateRange === 'range' && (startDate || endDate)) {
        calls = calls.filter(c => {
          const d = String(c.callDate || c.calledAt || '').slice(0, 10);
          if (!d) return false;
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          return true;
        });
      }

      return res.json(paginateRows(calls, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async logCall(req, res) {
    try {
      if (!req.user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const { outcome, databaseId, customerId, reminderDate } = req.body || {};
      if (outcome !== undefined && outcome !== null && String(outcome).trim() !== '') {
        if (!ALLOWED_CALL_OUTCOMES.has(String(outcome).trim())) {
          return res.status(400).json({
            success: false,
            message: 'Invalid call outcome. Must be OK, Field Visit, Reminder, Not Attend, or No Need.'
          });
        }
      }
      const normOutcome = String(outcome || '').trim();
      if (normOutcome === 'Reminder' || normOutcome === 'Follow Up') {
        const rd = String(reminderDate || '').trim().slice(0, 10);
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rd);
        const dt = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
        if (!m || !dt || dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3]) {
          return res.status(400).json({
            success: false,
            message: 'A valid reminderDate (YYYY-MM-DD) is required when outcome is Reminder.'
          });
        }
      }
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'manager'].includes(callerRole);
      const targetLookupId = databaseId || customerId;
      if (!isGlobalRole && targetLookupId) {
        const existingTarget = await customerModel.getById(targetLookupId);
        if (existingTarget) {
          const allowed = await customerController.canAccessCustomerRecord(req.user, existingTarget);
          if (!allowed) {
            return res.status(403).json({
              success: false,
              message: 'Forbidden: you do not have permission to log calls on this customer record.'
            });
          }
        }
      }
      const call = await callModel.create({
        ...req.body,
        callerId: req.user.id,
        callerName: req.user.name
      });
      emitScoped({ roles: ['admin', 'manager'], userIds: [req.user.id] }, 'call:logged', call);
      return res.status(201).json({ success: true, message: 'Call logged successfully', data: call });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = telecallingController;
