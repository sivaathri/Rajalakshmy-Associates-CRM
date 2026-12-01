const dailyActivityModel = require('../models/dailyActivityModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows } = require('../utils/pagination');

const dailyActivityController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let activities;
      const selectSql = `
        SELECT *, 
          name AS customerName, 
          CONCAT('New Database - ', IF(customerType = 'unknown', 'Unknown', 'Known')) AS classifiedTo 
        FROM new_database
      `;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        activities = await query(`${selectSql} WHERE submittedBy = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        activities = await query(`${selectSql} ORDER BY createdAt DESC`);
      }

      const { source, customerType, dateFilterMode, startDate, endDate, submittedBy } = req.query || {};
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      const w = new Date(Date.now() + IST_OFFSET_MS);
      const todayIso = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;

      if (submittedBy && submittedBy !== 'All') {
        activities = activities.filter(a => a.submittedBy === submittedBy);
      }
      if (source && source !== 'All') {
        activities = activities.filter(a => a.source === source);
      }
      if (customerType && customerType !== 'All') {
        activities = activities.filter(a => (a.customerType || 'known') === customerType);
      }
      if (dateFilterMode === 'today') {
        activities = activities.filter(a => String(a.submissionDate || a.createdAt || '').slice(0, 10) === todayIso);
      } else if (dateFilterMode === 'month') {
        activities = activities.filter(a => String(a.submissionDate || a.createdAt || '').startsWith(todayIso.slice(0, 7)));
      } else if (dateFilterMode === 'range' && (startDate || endDate)) {
        activities = activities.filter(a => {
          const d = String(a.submissionDate || a.createdAt || '').slice(0, 10);
          if (!d) return false;
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          return true;
        });
      }

      return res.json(paginateRows(activities, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const payload = {
        ...req.body,
        submittedBy: req.user?.id || req.body.submittedBy || 'EMP005',
        submittedByName: req.user?.name || req.body.submittedByName || 'Staff'
      };
      const activity = await dailyActivityModel.create(payload);
      emitEvent('activity:created', activity);
      return res.status(201).json({ success: true, message: 'Daily activity submitted successfully', data: activity });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = dailyActivityController;
