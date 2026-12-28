const { query } = require('../config/db');
const { getNextSequentialId, withIdLock } = require('../utils/idGenerator');

const getISTToday = () => {
  const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
};

const performanceModel = {
  async getAll() {
    return query(`SELECT * FROM performance_cases ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM performance_cases WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await withIdLock('CASE', async () => {
      const nextId = await getNextSequentialId('performance_cases', 'CASE');
      await query(
        `INSERT INTO performance_cases (id, employeeId, employeeName, employeeRole, customerName, customerMobile, caseType, caseAmount, bankName, caseDate, status, remarks)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
        [
          nextId,
          item.employeeId,
          item.employeeName,
          item.employeeRole || null,
          item.customerName || null,
          item.customerMobile || null,
          item.caseType || null,
          item.caseAmount || 0,
          item.bankName || null,
          item.caseDate || getISTToday(),
          item.remarks || null
        ]
      );
      return nextId;
    });
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, approvalDate, remarks }) {
    if (!['Approved', 'Rejected'].includes(status)) {
      const err = new Error('Status must be Approved or Rejected.');
      err.statusCode = 400;
      throw err;
    }
    const existing = await this.getById(id);
    if (!existing) {
      const err = new Error('Performance case not found');
      err.statusCode = 404;
      throw err;
    }
    if (existing.status !== 'Pending Approval') {
      const err = new Error(`Performance case has already been ${existing.status || 'processed'}.`);
      err.statusCode = 409;
      throw err;
    }
    const result = await query(
      `UPDATE performance_cases SET status = ?, actionedBy = ?, approvalDate = ?, remarks = COALESCE(?, remarks) WHERE id = ? AND status = 'Pending Approval'`,
      [status, actionedBy || 'Admin', approvalDate || getISTToday(), remarks || null, id]
    );
    if (!result || result.affectedRows === 0) {
      const err = new Error('Performance case has already been processed.');
      err.statusCode = 409;
      throw err;
    }
    return this.getById(id);
  },

  async delete(id) {
    const result = await query(`DELETE FROM performance_cases WHERE id = ?`, [id]);
    return Boolean(result && result.affectedRows > 0);
  }
};

module.exports = performanceModel;
