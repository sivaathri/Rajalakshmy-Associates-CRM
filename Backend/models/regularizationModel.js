const { query } = require('../config/db');
const attendanceModel = require('./attendanceModel');
const { getNextSequentialId } = require('../utils/idGenerator');

const regularizationModel = {
  async getAll() {
    return query(`SELECT * FROM attendance_regularizations ORDER BY requestedAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM attendance_regularizations WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('attendance_regularizations', 'REG');
    await query(
      `INSERT INTO attendance_regularizations (id, employeeId, employeeName, employeeRole, missedDate, formattedDate, reason, remarks, status, requestedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
      [
        id,
        item.employeeId,
        item.employeeName,
        item.employeeRole || null,
        item.missedDate,
        item.formattedDate || item.missedDate,
        item.reason,
        item.remarks || null,
        item.requestedAt || new Date().toISOString()
      ]
    );
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks }) {
    const cleanRemarks = actionRemarks ? String(actionRemarks).trim() : '';
    await query(
      `UPDATE attendance_regularizations SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ? WHERE id = ?`,
      [status, actionedBy || 'Admin', new Date().toISOString(), cleanRemarks || null, id]
    );

    const updated = await this.getById(id);

    // If approved, automatically mark Present in attendance table!
    if (status === 'Approved' && updated) {
      await attendanceModel.markPresentForRegularization({
        employeeId: updated.employeeId,
        employeeName: updated.employeeName,
        employeeRole: updated.employeeRole,
        date: updated.missedDate,
        actionedBy: actionedBy || 'Admin',
        remarks: `${updated.reason} regularized`
      });
    }

    return updated;
  },

  async delete(id) {
    await query(`DELETE FROM attendance_regularizations WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = regularizationModel;
