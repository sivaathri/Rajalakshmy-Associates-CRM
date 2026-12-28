const { query } = require('../config/db');

const toDDMMYYYY = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) return `${ymd[3]}-${ymd[2]}-${ymd[1]}`;
  return s;
};

const toYYYYMMDD = (val) => {
  if (!val) return '';
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return s;
};

const normalizeAttendance = (row) => {
  if (!row) return row;
  const inTs = row.inTimestamp ? Number(row.inTimestamp) : null;
  return {
    ...row,
    date: toDDMMYYYY(row.date),
    role: row.role || row.employeeRole || '',
    inTimestamp: inTs,
    punchedAt: inTs,
    punchedAtIso: inTs ? new Date(inTs).toISOString() : null
  };
};

const attendanceModel = {
  async getAll() {
    const rows = await query(`SELECT * FROM attendance ORDER BY STR_TO_DATE(date, '%d-%m-%Y') DESC, createdAt DESC`);
    return rows.map(normalizeAttendance);
  },

  async getByEmployee(employeeId) {
    const rows = await query(`SELECT * FROM attendance WHERE employeeId = ? ORDER BY STR_TO_DATE(date, '%d-%m-%Y') DESC, createdAt DESC`, [employeeId]);
    return rows.map(normalizeAttendance);
  },

  async punchIn({ employeeId, employeeName, employeeRole, date, inTime, inTimestamp, remarks, method }) {
    const id = `ATT-${employeeId}-${date}`;
    const existing = await query(`SELECT * FROM attendance WHERE employeeId = ? AND date = ? LIMIT 1`, [employeeId, date]);

    if (existing.length > 0) {
      // Preserve the employee's original punch-in time rather than overwriting on repeat requests
      return {
        ...normalizeAttendance(existing[0]),
        alreadyPunched: true
      };
    }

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
    return {
      ...normalizeAttendance(rows[0]),
      alreadyPunched: false
    };
  },

  async markPresentForRegularization({ employeeId, employeeName, employeeRole, date, actionedBy, remarks, conn = null }) {
    const exec = conn
      ? async (sql, params = []) => {
          const [rows] = await conn.execute(sql, params);
          return rows;
        }
      : query;

    const formattedDate = toDDMMYYYY(date);
    const isoDate = toYYYYMMDD(date);
    const id = `ATT-${employeeId}-${formattedDate}`;
    const existing = await exec(
      `SELECT * FROM attendance WHERE employeeId = ? AND (date = ? OR date = ?) LIMIT 1`,
      [employeeId, formattedDate, isoDate]
    );

    const punchInTime = '09:30 AM';
    const punchTimestamp = (isoDate ? new Date(`${isoDate}T09:30:00+05:30`).getTime() : NaN) || Date.now();
    const finalRemarks = `Regularized by ${actionedBy || 'Admin'}${remarks ? `: ${remarks}` : ''}`;

    if (existing.length > 0) {
      await exec(
        `UPDATE attendance SET date = ?, inTime = ?, inTimestamp = ?, status = 'Present', remarks = ?, method = 'Regularization Approved' WHERE id = ?`,
        [formattedDate, punchInTime, punchTimestamp, finalRemarks, existing[0].id]
      );
      const rows = await exec(`SELECT * FROM attendance WHERE id = ?`, [existing[0].id]);
      return normalizeAttendance(rows[0]);
    } else {
      await exec(
        `INSERT INTO attendance (id, employeeId, employeeName, employeeRole, date, inTime, inTimestamp, status, remarks, method)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Present', ?, 'Regularization Approved')`,
        [id, employeeId, employeeName, employeeRole || null, formattedDate, punchInTime, punchTimestamp, finalRemarks]
      );
      const rows = await exec(`SELECT * FROM attendance WHERE id = ?`, [id]);
      return normalizeAttendance(rows[0]);
    }
  },

  async delete(id) {
    await query(`DELETE FROM attendance WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = attendanceModel;
