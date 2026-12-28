const { query } = require('../config/db');
const customerModel = require('../models/customerModel');
const { getNextDatabaseId, clean10Digits, withIdLock } = require('../utils/idGenerator');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const filterDatabaseRows = (rows, { customerType, search, startDate, endDate, state, callingStatus, source } = {}) => {
  let list = rows;
  if (customerType && customerType !== 'all') {
    list = list.filter(r => (r.customerType || 'known') === customerType);
  }
  if (state && state !== 'All' && state !== 'all') {
    list = list.filter(r => r.state === state);
  }
  if (callingStatus && callingStatus !== 'All' && callingStatus !== 'all') {
    list = list.filter(r => (r.callingStatus || 'Pending') === callingStatus);
  }
  if (source && source !== 'All' && source !== 'all') {
    list = list.filter(r => r.source === source);
  }
  if (startDate || endDate) {
    list = list.filter(r => {
      const d = String(r.submissionDate || r.createdAt || '').slice(0, 10);
      if (!d) return false;
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    });
  }
  if (search) {
    list = list.filter(r =>
      matchesTextQuery(r, search, ['id', 'databaseId', 'customerId', 'name', 'mobile', 'business', 'city', 'location', 'source', 'referenceFrom'])
    );
  }
  return list;
};

const databaseController = {
  // Get all records from new_database table
  async getNewDatabase(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && !['admin', 'ops', 'operations', 'manager'].includes(String(user.role || '').toLowerCase().trim())) {
        records = await query(
          `SELECT n.*, n.id AS databaseId, c.customerId AS customerId,
                  IF(c.id IS NOT NULL AND c.isCustomer = 1 AND c.customerId LIKE 'RA-CUST-%', TRUE, FALSE) AS isCustomer
           FROM new_database n
           LEFT JOIN customers c ON c.databaseId = n.id
           WHERE n.submittedBy = ?
           ORDER BY n.createdAt DESC`,
          [user.id]
        );
      } else {
        records = await query(
          `SELECT n.*, n.id AS databaseId, c.customerId AS customerId,
                  IF(c.id IS NOT NULL AND c.isCustomer = 1 AND c.customerId LIKE 'RA-CUST-%', TRUE, FALSE) AS isCustomer
           FROM new_database n
           LEFT JOIN customers c ON c.databaseId = n.id
           ORDER BY n.createdAt DESC`
        );
      }
      const normalized = records.map(r => ({
        ...r,
        databaseId: r.databaseId || r.id,
        databaseType: 'new',
        customerId: r.customerId || null,
        isCustomer: Boolean(r.isCustomer)
      }));
      const filtered = filterDatabaseRows(normalized, req.query || {});
      return res.json(paginateRows(filtered, parsePagination(req)));
    } catch (error) {
      console.error('[New Database Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  // Get all records from old_database table (role-scoped for non-privileged roles)
  async getOldDatabase(req, res) {
    try {
      const user = req.user;
      if (!user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const roleLower = String(user.role || '').toLowerCase().trim();
      const isGlobal = ['admin', 'ops', 'operations', 'manager'].includes(roleLower);
      const isRM = roleLower === 'rm';

      const records = isGlobal
        ? await query(`SELECT *, id AS databaseId FROM old_database ORDER BY createdAt DESC`)
        : isRM
        ? await query(
            `SELECT *, id AS databaseId FROM old_database
             WHERE assignedTo = ? OR submittedBy = ? OR actionedBy = ? OR lastActionedBy = ?
                OR ((callingStatus IS NULL OR callingStatus = '' OR callingStatus = 'Pending') AND (assignedTo IS NULL OR assignedTo = ''))
                OR callingStatus IN ('Not Attend', 'No Need')
             ORDER BY createdAt DESC`,
            [user.id, user.id, user.id, user.id]
          )
        : await query(
            `SELECT *, id AS databaseId FROM old_database
             WHERE assignedTo = ? OR submittedBy = ?
             ORDER BY createdAt DESC`,
            [user.id, user.id]
          );

      const normalized = records.map(r => ({
        ...r,
        databaseId: r.databaseId || r.id,
        databaseType: 'old',
        customerId: (r.isCustomer && String(r.customerId || '').startsWith('RA-CUST-')) ? r.customerId : null,
        isCustomer: Boolean(r.isCustomer) && String(r.customerId || '').startsWith('RA-CUST-')
      }));
      const filtered = filterDatabaseRows(normalized, req.query || {});
      return res.json(paginateRows(filtered, parsePagination(req)));
    } catch (error) {
      console.error('[Old Database Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  // Insert directly into new_database table (sequential DB-X ID, no customerId until Bank Login)
  async createNewRecord(req, res) {
    try {
      const data = req.body;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return res.status(400).json({ success: false, message: 'Invalid request body' });
      }
      const now = new Date();
      const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const istToday = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
      const dateStr = data.submissionDate || istToday;
      const timeStr = data.submissionTime || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      const custType = (data.customerType === 'unknown') ? 'unknown' : 'known';
      const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';

      const mob10 = clean10Digits(data.mobile);
      if (!/^[6-9]\d{9}$/.test(mob10)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number (starting with 6-9).' });
      }

      const id = await withIdLock('DB', async () => {
        const [dupNew, dupOld, dupCust] = await Promise.all([
          query(`SELECT id FROM new_database WHERE mobile10 = ? LIMIT 1`, [mob10]),
          query(`SELECT id FROM old_database WHERE mobile10 = ? LIMIT 1`, [mob10]),
          query(`SELECT id FROM customers WHERE mobile10 = ? LIMIT 1`, [mob10])
        ]);
        if (dupNew.length > 0 || dupOld.length > 0 || dupCust.length > 0) {
          const err = new Error('Mobile number already exists in the database.');
          err.statusCode = 409;
          throw err;
        }
        const nextId = await getNextDatabaseId();
        await query(
          `INSERT INTO new_database (
            id, name, mobile, mobile10, business, customerType, contactType,
            source, referenceFrom, location,
            submittedBy, submittedByName, submissionDate, submissionTime
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            nextId,
            data.name || (custType === 'unknown' ? 'Unknown / Lead' : 'Customer'),
            data.mobile || '',
            clean10Digits(data.mobile) || null,
            data.business || null,
            custType,
            contactTypeLabel,
            data.source || 'Activities',
            data.referenceFrom || null,
            data.location || data.city || null,
            req.user?.id || 'admin',
            req.user?.name || 'Admin',
            dateStr,
            timeStr
          ]
        );
        return nextId;
      });

      const rows = await query(`SELECT *, id AS databaseId, NULL AS customerId, FALSE AS isCustomer FROM new_database WHERE id = ?`, [id]);
      emitScoped({ roles: ['admin', 'ops', 'operations', 'manager'], userIds: [req.user?.id].filter(Boolean) }, 'database:new_created', rows[0]);
      return res.status(201).json({ success: true, message: 'Saved to New Database', data: rows[0] });
    } catch (error) {
      console.error('[Create New Database Error]', error);
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  },

  // Insert directly into old_database table (sequential DB-X ID, no customerId until Bank Login)
  async createOldRecord(req, res) {
    try {
      const data = req.body;
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return res.status(400).json({ success: false, message: 'Invalid request body' });
      }
      const now = new Date();
      const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const istToday = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
      const dateStr = data.submissionDate || istToday;
      const timeStr = data.submissionTime || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      const custType = (data.customerType === 'unknown') ? 'unknown' : 'known';
      const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';

      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      const mob10 = clean10Digits(data.mobile);
      if (!/^[6-9]\d{9}$/.test(mob10)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number (starting with 6-9).' });
      }

      const id = await withIdLock('DB', async () => {
        const [dupNew, dupOld, dupCust] = await Promise.all([
          query(`SELECT id FROM new_database WHERE mobile10 = ? LIMIT 1`, [mob10]),
          query(`SELECT id FROM old_database WHERE mobile10 = ? LIMIT 1`, [mob10]),
          query(`SELECT id FROM customers WHERE mobile10 = ? LIMIT 1`, [mob10])
        ]);
        if (dupNew.length > 0 || dupOld.length > 0 || dupCust.length > 0) {
          const err = new Error('Mobile number already exists in the database.');
          err.statusCode = 409;
          throw err;
        }
        const nextId = await getNextDatabaseId();
        await query(
          `INSERT INTO old_database (
            id, customerId, isCustomer, name, mobile, mobile10, altMobile, dob, panNumber, business,
            city, state, address, customerType, contactType, databaseType, source, referenceFrom,
            location, submittedBy, submittedByName, submissionDate, submissionTime, assignedTo,
            assignedName, callingStatus, lastCallDate, nextCallDate, remarks, reminderRemark,
            reminderDate, reminderTime
          ) VALUES (?, NULL, FALSE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'old', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            nextId,
            data.name || (custType === 'unknown' ? 'Unknown / Lead' : 'Customer'),
            data.mobile || '',
            clean10Digits(data.mobile) || null,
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
            req.user?.id || null,
            req.user?.name || null,
            dateStr,
            timeStr,
            isGlobalRole ? (data.assignedTo || null) : null,
            isGlobalRole ? (data.assignedName || null) : null,
            isGlobalRole ? (data.callingStatus || 'Pending') : 'Pending',
            isGlobalRole ? (data.lastCallDate || null) : null,
            isGlobalRole ? (data.nextCallDate || null) : null,
            data.remarks || null,
            isGlobalRole ? (data.reminderRemark || null) : null,
            isGlobalRole ? (data.reminderDate || null) : null,
            isGlobalRole ? (data.reminderTime || null) : null
          ]
        );
        return nextId;
      });

      const rows = await query(`SELECT *, id AS databaseId FROM old_database WHERE id = ?`, [id]);
      emitScoped({ roles: ['admin', 'ops', 'operations', 'manager'], userIds: [req.user?.id].filter(Boolean) }, 'database:old_created', rows[0]);
      return res.status(201).json({ success: true, message: 'Saved to Old Database', data: rows[0] });
    } catch (error) {
      console.error('[Create Old Database Error]', error);
      return res.status(error.statusCode || 500).json({ success: false, message: error.message });
    }
  }
};

module.exports = databaseController;
