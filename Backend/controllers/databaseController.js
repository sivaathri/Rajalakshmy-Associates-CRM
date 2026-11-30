const { query } = require('../config/db');
const customerModel = require('../models/customerModel');
const { emitEvent } = require('../socket/socketHandler');

const databaseController = {
  // Get all records from new_database table
  async getNewDatabase(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        records = await query(`SELECT * FROM new_database WHERE submittedBy = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        records = await query(`SELECT * FROM new_database ORDER BY createdAt DESC`);
      }
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      console.error('[New Database Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  // Get all records from old_database table
  async getOldDatabase(req, res) {
    try {
      const records = await query(`SELECT * FROM old_database ORDER BY createdAt DESC`);
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      console.error('[Old Database Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  // Insert directly into new_database table
  async createNewRecord(req, res) {
    try {
      const data = req.body;
      const id = data.id || `ACT-${Date.now().toString().slice(-4)}`;
      const now = new Date();
      const dateStr = data.submissionDate || now.toISOString().split('T')[0];
      const timeStr = data.submissionTime || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      const custType = (data.customerType === 'unknown') ? 'unknown' : 'known';
      const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';

      await query(
        `INSERT INTO new_database (
          id, name, mobile, business, customerType, contactType,
          source, referenceFrom, location,
          submittedBy, submittedByName, submissionDate, submissionTime
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          name = VALUES(name),
          business = VALUES(business),
          customerType = VALUES(customerType),
          contactType = VALUES(contactType),
          source = VALUES(source),
          referenceFrom = VALUES(referenceFrom),
          location = VALUES(location),
          updatedAt = CURRENT_TIMESTAMP`,
        [
          id,
          data.name || (custType === 'unknown' ? 'Unknown / Lead' : 'Customer'),
          data.mobile || '',
          data.business || null,
          custType,
          contactTypeLabel,
          data.source || 'Activities',
          data.referenceFrom || null,
          data.location || data.city || null,
          data.submittedBy || 'EMP005',
          data.submittedByName || 'Murugan Velu',
          dateStr,
          timeStr
        ]
      );

      const rows = await query(`SELECT * FROM new_database WHERE id = ?`, [id]);
      emitEvent('database:new_created', rows[0]);
      return res.status(201).json({ success: true, message: 'Saved to New Database', data: rows[0] });
    } catch (error) {
      console.error('[Create New Database Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  // Insert directly into old_database table
  async createOldRecord(req, res) {
    try {
      const data = req.body;
      const nextId = data.customerId || data.id || (await customerModel.getNextCustomerId());
      const id = data.id || nextId;
      const now = new Date();
      const dateStr = data.submissionDate || now.toISOString().split('T')[0];
      const timeStr = data.submissionTime || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      const custType = (data.customerType === 'unknown') ? 'unknown' : 'known';
      const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';

      await query(
        `INSERT INTO old_database (
          id, customerId, isCustomer, name, mobile, altMobile, dob, panNumber, business,
          city, state, address, customerType, contactType, databaseType, source, referenceFrom,
          location, submittedBy, submittedByName, submissionDate, submissionTime, assignedTo,
          assignedName, callingStatus, lastCallDate, nextCallDate, remarks, reminderRemark,
          reminderDate, reminderTime
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'old', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          name = VALUES(name),
          business = VALUES(business),
          customerType = VALUES(customerType),
          contactType = VALUES(contactType),
          source = VALUES(source),
          referenceFrom = VALUES(referenceFrom),
          updatedAt = CURRENT_TIMESTAMP`,
        [
          id,
          nextId,
          Boolean(data.isCustomer),
          data.name || (custType === 'unknown' ? 'Unknown / Lead' : 'Customer'),
          data.mobile || '',
          data.altMobile || null,
          data.dob || null,
          data.panNumber || null,
          data.business || 'General Business',
          data.city || data.location || null,
          data.state || 'Tamil Nadu',
          data.address || null,
          custType,
          contactTypeLabel,
          data.source || 'Database',
          data.referenceFrom || null,
          data.location || data.city || null,
          data.submittedBy || null,
          data.submittedByName || null,
          dateStr,
          timeStr,
          data.assignedTo || null,
          data.assignedName || null,
          data.callingStatus || 'Pending',
          data.lastCallDate || null,
          data.nextCallDate || null,
          data.remarks || null,
          data.reminderRemark || null,
          data.reminderDate || null,
          data.reminderTime || null
        ]
      );

      // Sync to customers table for unified access
      await customerModel.create({
        ...data,
        id,
        customerId: nextId,
        databaseType: 'old',
        customerType: custType
      }).catch(() => {});

      const rows = await query(`SELECT * FROM old_database WHERE id = ?`, [id]);
      emitEvent('database:old_created', rows[0]);
      return res.status(201).json({ success: true, message: 'Saved to Old Database', data: rows[0] });
    } catch (error) {
      console.error('[Create Old Database Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = databaseController;
