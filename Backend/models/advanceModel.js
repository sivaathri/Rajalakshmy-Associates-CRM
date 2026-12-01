const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const advanceModel = {
  async getAll() {
    return query(`SELECT * FROM advance_amounts ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM advance_amounts WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('advance_amounts', 'ADV');
    await query(
      `INSERT INTO advance_amounts (id, employeeId, employeeName, employeeRole, requestedAmount, reason, neededByDate, status, requestDate)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
      [
        id,
        item.employeeId,
        item.employeeName,
        item.employeeRole || null,
        item.requestedAmount,
        item.reason || null,
        item.neededByDate || null,
        item.requestDate || new Date().toISOString().split('T')[0]
      ]
    );
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks }) {
    await query(
      `UPDATE advance_amounts SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ? WHERE id = ?`,
      [status, actionedBy || 'Admin', new Date().toISOString(), actionRemarks || null, id]
    );
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM advance_amounts WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = advanceModel;
