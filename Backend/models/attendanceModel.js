const { query } = require('../config/db');

const normalizeAttendance = (row) => {
  if (!row) return row;
  const inTs = row.inTimestamp ? Number(row.inTimestamp) : null;
  return {
    ...row,
    inTimestamp: inTs,
    punchedAt: inTs,
    punchedAtIso: inTs ? new Date(inTs).toISOString() : null
  };
};

const attendanceModel = {
  async getAll() {
    const rows = await query(`SELECT * FROM attendance ORDER BY date DESC, createdAt DESC`);
    return rows.map(normalizeAttendance);
  },

  async getByEmployee(employeeId) {
    const rows = await query(`SELECT * FROM attendance WHERE employeeId = ? ORDER BY date DESC`, [employeeId]);
    return rows.map(normalizeAttendance);
  },

  async punchIn({ employeeId, employeeName, employeeRole, date, inTime, inTimestamp, remarks, method }) {
    const id = `ATT-${employeeId}-${date}`;
    const existing = await query(`SELECT * FROM attendance WHERE employeeId = ? AND date = ? LIMIT 1`, [employeeId, date]);

    if (existing.length > 0) {
      await query(
        `UPDATE attendance SET inTime = ?, inTimestamp = ?, status = 'Present', remarks = ?, method = ? WHERE id = ?`,
        [inTime, inTimestamp || Date.now(), remarks || 'Punch In Completed', method || 'Manual Web Punch', existing[0].id]
      );
      const rows = await query(`SELECT * FROM attendance WHERE id = ?`, [existing[0].id]);
      return normalizeAttendance(rows[0]);
    } else {
      await query(
        `INSERT INTO attendance (id, employeeId, employeeName, employeeRole, date, inTime, inTimestamp, status, remarks, method)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', ?, ?)`,
        [
          id,
          employeeId,
          employeeName,
          employeeRole || null,
          date,
          inTime,
          inTimestamp || Date.now(),
          remarks || 'Punch In Completed',
          method || 'Manual Web Punch'
        ]
      );
      const rows = await query(`SELECT * FROM attendance WHERE id = ?`, [id]);
      return normalizeAttendance(rows[0]);
    }
  },

  async markPresentForRegularization({ employeeId, employeeName, employeeRole, date, actionedBy, remarks }) {
    const id = `ATT-${employeeId}-${date}`;
    const existing = await query(`SELECT * FROM attendance WHERE employeeId = ? AND date = ? LIMIT 1`, [employeeId, date]);

    const punchInTime = '09:30 AM';
    const punchTimestamp = new Date(`${date}T09:30:00`).getTime() || Date.now();
    const finalRemarks = `Regularized by ${actionedBy || 'Admin'}${remarks ? `: ${remarks}` : ''}`;

    if (existing.length > 0) {
      await query(
        `UPDATE attendance SET inTime = ?, inTimestamp = ?, status = 'Present', remarks = ?, method = 'Regularization Approved' WHERE id = ?`,
        [punchInTime, punchTimestamp, finalRemarks, existing[0].id]
      );
      const rows = await query(`SELECT * FROM attendance WHERE id = ?`, [existing[0].id]);
      return rows[0];
    } else {
      await query(
        `INSERT INTO attendance (id, employeeId, employeeName, employeeRole, date, inTime, inTimestamp, status, remarks, method)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', ?, 'Regularization Approved')`,
        [id, employeeId, employeeName, employeeRole || null, date, punchInTime, punchTimestamp, finalRemarks]
      );
      const rows = await query(`SELECT * FROM attendance WHERE id = ?`, [id]);
      return rows[0];
    }
  },

  async delete(id) {
    await query(`DELETE FROM attendance WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = attendanceModel;
