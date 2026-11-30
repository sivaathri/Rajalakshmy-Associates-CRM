const dailyActivityModel = require('../models/dailyActivityModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');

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
      return res.json({ success: true, count: activities.length, data: activities });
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
