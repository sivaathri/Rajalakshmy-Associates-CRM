const { query, pool } = require('../config/db');
const attendanceModel = require('./attendanceModel');
const { getNextSequentialId, withIdLock } = require('../utils/idGenerator');

const regularizationModel = {
  async getAll() {
    return query(`SELECT * FROM attendance_regularizations ORDER BY requestedAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM attendance_regularizations WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await withIdLock('REG', async () => {
      const nextId = await getNextSequentialId('attendance_regularizations', 'REG');
      await query(
        `INSERT INTO attendance_regularizations (id, employeeId, employeeName, employeeRole, missedDate, formattedDate, reason, remarks, status, requestedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
        [
          nextId,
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
    const cleanRemarks = actionRemarks ? String(actionRemarks).trim() : '';
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.execute(
        `SELECT * FROM attendance_regularizations WHERE id = ? LIMIT 1 FOR UPDATE`,
        [id]
      );
      const existing = rows[0] || null;
      if (!existing) {
        const err = new Error('Regularization request not found');
        err.statusCode = 404;
        throw err;
      }
      if (existing.status !== 'Pending Approval') {
        const err = new Error(`Regularization request has already been ${existing.status || 'processed'}.`);
        err.statusCode = 409;
        throw err;
      }

      const [updateRes] = await conn.execute(
        `UPDATE attendance_regularizations
         SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ?
         WHERE id = ? AND status = 'Pending Approval'`,
        [status, actionedBy || 'Admin', new Date().toISOString(), cleanRemarks || null, id]
      );
      if (!updateRes || updateRes.affectedRows === 0) {
        const err = new Error('Regularization request has already been processed.');
        err.statusCode = 409;
        throw err;
      }

      const [updatedRows] = await conn.execute(
        `SELECT * FROM attendance_regularizations WHERE id = ? LIMIT 1`,
        [id]
      );
      const updated = updatedRows[0] || null;

      // If approved, atomically mark Present in attendance table within the same transaction
      let attendanceRecord = null;
      if (status === 'Approved' && updated) {
        attendanceRecord = await attendanceModel.markPresentForRegularization({
          employeeId: updated.employeeId,
          employeeName: updated.employeeName,
          employeeRole: updated.employeeRole,
          date: updated.missedDate,
          actionedBy: actionedBy || 'Admin',
          remarks: `${updated.reason} regularized`,
          conn
        });
      }

      await conn.commit();
      if (updated && attendanceRecord) {
        Object.defineProperty(updated, '_attendanceRecord', { value: attendanceRecord, enumerable: false });
      }
      return updated;
    } catch (error) {
      await conn.rollback().catch(() => {});
      throw error;
    } finally {
      conn.release();
    }
  },

  async delete(id) {
    await query(`DELETE FROM attendance_regularizations WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = regularizationModel;
