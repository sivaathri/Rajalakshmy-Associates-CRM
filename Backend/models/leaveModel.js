const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const normalizeLeave = (row) => {
  if (!row) return row;
  const parsedDays = row.daysCount !== null && row.daysCount !== undefined
    ? Number(row.daysCount)
    : undefined;
  return {
    ...row,
    daysCount: Number.isFinite(parsedDays) ? parsedDays : row.daysCount,
    isHalfDay: Boolean(row.isHalfDay),
    halfDaySession: row.halfDaySession || '',
    requestedAt: row.requestedAt || row.appliedOn || ''
  };
};

const leaveModel = {
  async getAll() {
    const rows = await query(`SELECT * FROM leaves ORDER BY createdAt DESC`);
    return rows.map(normalizeLeave);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM leaves WHERE id = ? LIMIT 1`, [id]);
    return rows[0] ? normalizeLeave(rows[0]) : null;
  },

  async create(leave) {
    const id = await getNextSequentialId('leaves', 'LV');
    const isHalfDay = Boolean(leave.isHalfDay);
    const daysCount = isHalfDay ? 0.5 : (Number.isFinite(Number(leave.daysCount)) ? Number(leave.daysCount) : 1);
    const requestedAt = leave.requestedAt || new Date().toISOString();
    await query(
      `INSERT INTO leaves (id, employeeId, employeeName, employeeRole, leaveType, startDate, endDate, daysCount, isHalfDay, halfDaySession, duration, reason, status, appliedOn, requestedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?, ?)`,
      [
        id,
        leave.employeeId,
        leave.employeeName,
        leave.employeeRole || null,
        leave.leaveType,
        leave.startDate,
        leave.endDate || leave.startDate,
        daysCount,
        isHalfDay ? 1 : 0,
        leave.halfDaySession || null,
        leave.duration || (isHalfDay ? '0.5 Day' : `${daysCount} Day${daysCount > 1 ? 's' : ''}`),
        leave.reason || null,
        leave.appliedOn || new Date().toISOString().split('T')[0],
        requestedAt
      ]
    );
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
      const err = new Error('Leave request not found');
      err.statusCode = 404;
      throw err;
    }
    if (existing.status !== 'Pending Approval') {
      const err = new Error(`Leave request has already been ${existing.status || 'processed'}.`);
      err.statusCode = 409;
      throw err;
    }
    const result = await query(
      `UPDATE leaves SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ? WHERE id = ? AND status = 'Pending Approval'`,
      [status, actionedBy || 'Admin', new Date().toISOString(), actionRemarks || null, id]
    );
    if (!result || result.affectedRows === 0) {
      const err = new Error('Leave request has already been processed.');
      err.statusCode = 409;
      throw err;
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM leaves WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = leaveModel;
