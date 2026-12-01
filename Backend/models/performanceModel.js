const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const performanceModel = {
  async getAll() {
    return query(`SELECT * FROM performance_cases ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM performance_cases WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('performance_cases', 'CASE');
    await query(
      `INSERT INTO performance_cases (id, employeeId, employeeName, employeeRole, customerName, customerMobile, caseType, caseAmount, bankName, caseDate, status, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
      [
        id,
        item.employeeId,
        item.employeeName,
        item.employeeRole || null,
        item.customerName || null,
        item.customerMobile || null,
        item.caseType || null,
        item.caseAmount || 0,
        item.bankName || null,
        item.caseDate || new Date().toISOString().split('T')[0],
        item.remarks || null
      ]
    );
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, approvalDate, remarks }) {
    await query(
      `UPDATE performance_cases SET status = ?, actionedBy = ?, approvalDate = ?, remarks = COALESCE(?, remarks) WHERE id = ?`,
      [status, actionedBy || 'Admin', approvalDate || new Date().toISOString().split('T')[0], remarks || null, id]
    );
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM performance_cases WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = performanceModel;
