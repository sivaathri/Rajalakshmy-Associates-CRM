const dailyActivityModel = require('../models/dailyActivityModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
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
      if (user && !['admin', 'ops', 'operations', 'manager'].includes(String(user.role || '').toLowerCase().trim())) {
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
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const payload = {
        ...req.body,
        submittedBy: req.user?.id || req.body.submittedBy || null,
        submittedByName: req.user?.name || req.body.submittedByName || 'Staff'
      };
      const activity = await dailyActivityModel.create(payload);
      emitScoped({ roles: ['admin', 'manager'], userIds: [payload.submittedBy] }, 'activity:created', activity);
      return res.status(201).json({ success: true, message: 'Daily activity submitted successfully', data: activity });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async createBulk(req, res) {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : (Array.isArray(req.body) ? req.body : []);
      if (items.length === 0) {
        return res.status(400).json({ success: false, message: 'No items provided for bulk import' });
      }
      const inserted = await dailyActivityModel.createBulk(items, {
        submittedBy: req.user?.id || 'admin',
        submittedByName: req.user?.name || 'Admin'
      });
      emitScoped({ roles: ['admin', 'manager'], userIds: [req.user?.id] }, 'activities:bulk_created', { bulkCount: inserted.length });
      return res.status(201).json({
        success: true,
        message: `Saved ${inserted.length} records to New Database`,
        data: inserted,
        insertedCount: inserted.length
      });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async checkBulkDuplicates(req, res) {
    try {
      const mobiles = Array.isArray(req.body?.mobiles) ? req.body.mobiles : [];
      const duplicateMobiles = await dailyActivityModel.findExistingMobiles(mobiles);
      return res.json({ success: true, duplicateMobiles });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  }
};

module.exports = dailyActivityController;
