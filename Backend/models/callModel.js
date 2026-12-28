const { query } = require('../config/db');
const { getNextSequentialId, clean10Digits, withIdLock } = require('../utils/idGenerator');

const toISTDateStr = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return s.slice(0, 10);
  const w = new Date(parsed.getTime() + 5.5 * 60 * 60 * 1000);
  return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
};

const normalizeCallRow = (row) => {
  if (!row) return row;
  const calledAtStr = row.calledAt || row.createdAt || '';
  const callDate = toISTDateStr(calledAtStr);
  return {
    ...row,
    employeeId: row.callerId || row.employeeId || '',
    employeeName: row.callerName || row.employeeName || '',
    callDate
  };
};

const callModel = {
  async getAll(userId = null, userRole = null) {
    const roleLower = String(userRole || '').toLowerCase().trim();
    if (roleLower === 'ops' || roleLower === 'operations') {
      return [];
    }
    const isStaff = userId && !['admin', 'manager'].includes(roleLower);
    const rows = isStaff
      ? await query(`SELECT * FROM calls WHERE callerId = ? ORDER BY createdAt DESC, calledAt DESC`, [userId])
      : await query(`SELECT * FROM calls ORDER BY createdAt DESC, calledAt DESC`);
    return rows.map(normalizeCallRow);
  },

  async create(call) {
    // Resolve databaseId and official customerId:
    // customerId MUST remain NULL unless the contact has already logged in (isCustomer & RA-CUST-*)!
    let resolvedDatabaseId = call.databaseId || null;
    let resolvedCustomerId = null;

    if (call.customerId && String(call.customerId).startsWith('RA-CUST-')) {
      const custRows = await query(
        `SELECT id, customerId, databaseId, isCustomer FROM customers WHERE (id = ? OR customerId = ?) AND isCustomer = 1 LIMIT 1`,
        [call.customerId, call.customerId]
      ).catch(() => []);
      if (custRows[0]) {
        resolvedCustomerId = custRows[0].customerId || custRows[0].id;
        resolvedDatabaseId = resolvedDatabaseId || custRows[0].databaseId || null;
      }
    } else if (call.customerId && !resolvedDatabaseId) {
      // If caller passed a database record ID (e.g. DB-1 / ACT-1) under customerId field, treat it strictly as databaseId
      resolvedDatabaseId = call.customerId;
    }

    // Also check if this databaseId or mobile already converted to an official customer
    if (!resolvedCustomerId && resolvedDatabaseId) {
      const custRows = await query(
        `SELECT customerId, id FROM customers WHERE databaseId = ? AND isCustomer = 1 LIMIT 1`,
        [resolvedDatabaseId]
      ).catch(() => []);
      if (custRows[0]) {
        resolvedCustomerId = custRows[0].customerId || custRows[0].id;
      }
    }

    if (!resolvedCustomerId && call.mobile) {
      const mob10 = clean10Digits(call.mobile);
      if (mob10 && mob10.length === 10) {
        const matchedRows = await query(
          `SELECT id, customerId, databaseId, mobile FROM customers WHERE isCustomer = 1 AND mobile10 = ? LIMIT 1`,
          [mob10]
        ).catch(() => []);
        const matched = matchedRows[0];
        if (matched) {
          resolvedCustomerId = matched.customerId || matched.id;
          resolvedDatabaseId = resolvedDatabaseId || matched.databaseId || null;
        }
      }
    }

    const id = await withIdLock('CALL', async () => {
      const nextCallId = await getNextSequentialId('calls', 'CALL');
      await query(
        `INSERT INTO calls (id, databaseId, customerId, customerName, mobile, mobile10, type, outcome, remarks, reminderDate, reminderTime, reminderRemark, duration, calledAt, callerId, callerName)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nextCallId,
          resolvedDatabaseId || null,
          resolvedCustomerId || null,
          call.customerName || null,
          call.mobile || null,
          clean10Digits(call.mobile) || null,
          call.type || 'Outgoing',
          call.outcome || null,
          call.remarks || null,
          call.reminderDate || null,
          call.reminderTime || null,
          call.reminderRemark || null,
          call.duration || '00:00',
          call.calledAt || new Date().toISOString(),
          call.callerId || null,
          call.callerName || null
        ]
      );
      return nextCallId;
    });

    // Update callingStatus / reminders / caller attribution on old_database (and customers if already logged in)
    if (call.outcome && (resolvedDatabaseId || resolvedCustomerId)) {
      const callDateStr = call.callDate || toISTDateStr(call.calledAt || new Date().toISOString());
      const isOpenSharedOutcome = call.outcome === 'Not Attend' || call.outcome === 'No Need';
      const ownerId = isOpenSharedOutcome ? '' : (call.callerId || '');
      const ownerName = isOpenSharedOutcome ? '' : (call.callerName || '');

      if (resolvedCustomerId) {
        await query(
          `UPDATE customers
           SET callingStatus = ?, lastCallDate = ?, nextCallDate = ?, reminderRemark = ?, reminderDate = ?, reminderTime = ?,
               lastActionedBy = COALESCE(?, lastActionedBy), lastActionedByName = COALESCE(?, lastActionedByName),
               assignedTo = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(assignedTo, ''), ?) END,
               assignedName = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(assignedName, ''), ?) END,
               actionedBy = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(actionedBy, ''), ?) END,
               actionedByName = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(actionedByName, ''), ?) END
           WHERE id = ? OR customerId = ?`,
          [
            call.outcome,
            callDateStr,
            call.reminderDate || null,
            call.reminderRemark || null,
            call.reminderDate || null,
            call.reminderTime || null,
            call.callerId || null,
            call.callerName || null,
            isOpenSharedOutcome ? 1 : 0, ownerId,
            isOpenSharedOutcome ? 1 : 0, ownerName,
            isOpenSharedOutcome ? 1 : 0, ownerId,
            isOpenSharedOutcome ? 1 : 0, ownerName,
            resolvedCustomerId,
            resolvedCustomerId
          ]
        ).catch(() => {});
      }

      if (resolvedDatabaseId) {
        await query(
          `UPDATE old_database
           SET callingStatus = ?, lastCallDate = ?, nextCallDate = ?, reminderRemark = ?, reminderDate = ?, reminderTime = ?,
               lastActionedBy = COALESCE(?, lastActionedBy), lastActionedByName = COALESCE(?, lastActionedByName),
               assignedTo = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(assignedTo, ''), ?) END,
               assignedName = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(assignedName, ''), ?) END,
               actionedBy = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(actionedBy, ''), ?) END,
               actionedByName = CASE WHEN ? = 1 THEN '' ELSE COALESCE(NULLIF(actionedByName, ''), ?) END
           WHERE id = ?`,
          [
            call.outcome,
            callDateStr,
            call.reminderDate || null,
            call.reminderRemark || null,
            call.reminderDate || null,
            call.reminderTime || null,
            call.callerId || null,
            call.callerName || null,
            isOpenSharedOutcome ? 1 : 0, ownerId,
            isOpenSharedOutcome ? 1 : 0, ownerName,
            isOpenSharedOutcome ? 1 : 0, ownerId,
            isOpenSharedOutcome ? 1 : 0, ownerName,
            resolvedDatabaseId
          ]
        ).catch(() => {});
      }
    }

    const rows = await query(`SELECT * FROM calls WHERE id = ?`, [id]);
    return normalizeCallRow(rows[0]);
  }
};

module.exports = callModel;
