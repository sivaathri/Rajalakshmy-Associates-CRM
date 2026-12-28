const { query } = require('../config/db');
const { getNextSequentialId, withIdLock } = require('../utils/idGenerator');

const getISTToday = () => {
  const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
};

const mapResignation = (row) => {
  if (!row) return null;
  return {
    ...row,
    role: row.role || row.employeeRole || '',
    department: row.department || '',
    lastWorkingDate: row.lastWorkingDate || row.expectedLastWorkingDate || '',
    reviewedBy: row.reviewedBy || row.actionedBy || ''
  };
};

const resignationModel = {
  async getAll() {
    const rows = await query(
      `SELECT r.*, u.department AS department
       FROM resignations r
       LEFT JOIN users u ON u.id = r.employeeId
       ORDER BY r.createdAt DESC`
    );
    return rows.map(mapResignation);
  },

  async getByEmployee(employeeId) {
    const rows = await query(
      `SELECT r.*, u.department AS department
       FROM resignations r
       LEFT JOIN users u ON u.id = r.employeeId
       WHERE r.employeeId = ?
       ORDER BY r.createdAt DESC`,
      [employeeId]
    );
    return rows.map(mapResignation);
  },

  async getById(id) {
    const rows = await query(
      `SELECT r.*, u.department AS department
       FROM resignations r
       LEFT JOIN users u ON u.id = r.employeeId
       WHERE r.id = ? LIMIT 1`,
      [id]
    );
    return mapResignation(rows[0] || null);
  },

  async create(item) {
    const lastWorking = item.expectedLastWorkingDate || item.lastWorkingDate || null;
    const id = await withIdLock('RES', async () => {
      const nextId = await getNextSequentialId('resignations', 'RES');
      await query(
        `INSERT INTO resignations (id, employeeId, employeeName, employeeRole, resignationDate, expectedLastWorkingDate, reason, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Approval')`,
        [
          nextId,
          item.employeeId,
          item.employeeName,
          item.employeeRole || item.role || null,
          item.resignationDate || getISTToday(),
          lastWorking,
          item.reason || null
        ]
      );
      return nextId;
    });
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks }) {
    if (!['Approved', 'Rejected'].includes(status)) {
      const err = new Error('Status must be Approved or Rejected.');
      err.statusCode = 400;
      throw err;
    }
    const existing = await this.getById(id);
    if (!existing) {
      const err = new Error('Resignation record not found');
      err.statusCode = 404;
      throw err;
    }
    if (existing.status !== 'Pending Approval') {
      const err = new Error(`Resignation notice has already been ${existing.status || 'processed'}.`);
      err.statusCode = 409;
      throw err;
    }
    const result = await query(
      `UPDATE resignations SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ? WHERE id = ? AND status = 'Pending Approval'`,
      [status, actionedBy || 'Admin', new Date().toISOString(), actionRemarks || null, id]
    );
    if (!result || result.affectedRows === 0) {
      const err = new Error('Resignation notice has already been processed.');
      err.statusCode = 409;
      throw err;
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM resignations WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = resignationModel;
