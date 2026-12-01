const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const leaveModel = {
  async getAll() {
    return query(`SELECT * FROM leaves ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM leaves WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(leave) {
    const id = await getNextSequentialId('leaves', 'LV');
    await query(
      `INSERT INTO leaves (id, employeeId, employeeName, employeeRole, leaveType, startDate, endDate, duration, reason, status, appliedOn)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
      [
        id,
        leave.employeeId,
        leave.employeeName,
        leave.employeeRole || null,
        leave.leaveType,
        leave.startDate,
        leave.endDate || leave.startDate,
        leave.duration || '1 Day',
        leave.reason || null,
        leave.appliedOn || new Date().toISOString().split('T')[0]
      ]
    );
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks }) {
    await query(
      `UPDATE leaves SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ? WHERE id = ?`,
      [status, actionedBy || 'Admin', new Date().toISOString(), actionRemarks || null, id]
    );
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM leaves WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = leaveModel;
