const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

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
    const id = await getNextSequentialId('resignations', 'RES');
    const lastWorking = item.expectedLastWorkingDate || item.lastWorkingDate || null;
    await query(
      `INSERT INTO resignations (id, employeeId, employeeName, employeeRole, resignationDate, expectedLastWorkingDate, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Approval')`,
      [
        id,
        item.employeeId,
        item.employeeName,
        item.employeeRole || item.role || null,
        item.resignationDate || new Date().toISOString().split('T')[0],
        lastWorking,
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
