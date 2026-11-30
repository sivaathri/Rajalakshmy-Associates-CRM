const { query } = require('../config/db');

const callModel = {
  async getAll() {
    return query(`SELECT * FROM calls ORDER BY calledAt DESC`);
  },

  async create(call) {
    const id = call.id || `CALL-${Date.now().toString().slice(-4)}`;
    await query(
      `INSERT INTO calls (id, customerId, customerName, mobile, type, outcome, remarks, reminderDate, reminderTime, reminderRemark, duration, calledAt, callerId, callerName)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        call.customerId || null,
        call.customerName || null,
        call.mobile || null,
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

    // If call has customerId and outcome, update customer record in customers & old_database tables
    if (call.customerId && call.outcome) {
      const callDateStr = call.calledAt ? String(call.calledAt).slice(0, 10) : new Date().toISOString().slice(0, 10);
      await query(
        `UPDATE customers SET callingStatus = ?, lastCallDate = ?, nextCallDate = ?, reminderRemark = ?, reminderDate = ?, reminderTime = ? WHERE id = ? OR customerId = ?`,
        [
          call.outcome,
          callDateStr,
          call.reminderDate || null,
          call.reminderRemark || null,
          call.reminderDate || null,
          call.reminderTime || null,
          call.customerId,
          call.customerId
        ]
      ).catch(() => {});

      await query(
        `UPDATE old_database SET callingStatus = ?, lastCallDate = ?, nextCallDate = ?, reminderRemark = ?, reminderDate = ?, reminderTime = ? WHERE id = ? OR customerId = ?`,
        [
          call.outcome,
          callDateStr,
          call.reminderDate || null,
          call.reminderRemark || null,
          call.reminderDate || null,
          call.reminderTime || null,
          call.customerId,
          call.customerId
        ]
      ).catch(() => {});
    }

    const rows = await query(`SELECT * FROM calls WHERE id = ?`, [id]);
    return rows[0];
  }
};

module.exports = callModel;
