const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const resignationModel = {
  async getAll() {
    return query(`SELECT * FROM resignations ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM resignations WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('resignations', 'RES');
    await query(
      `INSERT INTO resignations (id, employeeId, employeeName, employeeRole, resignationDate, expectedLastWorkingDate, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Approval')`,
      [
        id,
        item.employeeId,
        item.employeeName,
        item.employeeRole || null,
        item.resignationDate || new Date().toISOString().split('T')[0],
        item.expectedLastWorkingDate || null,
        item.reason || null
      ]
    );
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks }) {
    await query(
      `UPDATE resignations SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ? WHERE id = ?`,
      [status, actionedBy || 'Admin', new Date().toISOString(), actionRemarks || null, id]
    );
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM resignations WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = resignationModel;
