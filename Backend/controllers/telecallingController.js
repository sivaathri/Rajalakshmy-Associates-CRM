const callModel = require('../models/callModel');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows } = require('../utils/pagination');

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
      const call = await callModel.create({
        ...req.body,
        callerId: req.user.id,
        callerName: req.user.name
      });
      emitEvent('call:logged', call);
      return res.status(201).json({ success: true, message: 'Call logged successfully', data: call });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = telecallingController;
