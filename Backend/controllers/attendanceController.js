const attendanceModel = require('../models/attendanceModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const getISTDateDDMMYYYY = (ms = Date.now()) => {
  const w = new Date(ms + IST_OFFSET_MS);
  return `${String(w.getUTCDate()).padStart(2, '0')}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${w.getUTCFullYear()}`;
};

const getISTTime12Hr = (ms = Date.now()) =>
  new Date(ms).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });

const attendanceController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      let records;
      if (user && !['admin', 'ops', 'operations', 'manager'].includes(roleLower)) {
        records = await attendanceModel.getByEmployee(user.id);
      } else {
        records = await attendanceModel.getAll();
      }
      const { search, startDate, endDate, employeeId } = req.query || {};
      if (employeeId) {
        records = records.filter(r => r.employeeId === employeeId);
      }
      if (startDate || endDate) {
        records = records.filter(r => {
          const parts = String(r.date || '').trim().split('-');
          const iso = parts.length === 3 && parts[0].length === 2 && parts[2].length === 4
            ? `${parts[2]}-${parts[1]}-${parts[0]}`
            : String(r.date || '').slice(0, 10);
          if (!iso) return false;
          if (startDate && iso < startDate) return false;
          if (endDate && iso > endDate) return false;
          return true;
        });
      }
      if (search) {
        records = records.filter(r => matchesTextQuery(r, search, ['id', 'employeeId', 'employeeName', 'date', 'method', 'remarks', 'status']));
      }
      return res.json(paginateRows(records, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getByEmployee(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      if (!isGlobalRole && req.params.employeeId !== req.user?.id) {
        return res.status(403).json({ success: false, message: 'Forbidden: you can only view your own attendance records.' });
      }
      const records = await attendanceModel.getByEmployee(req.params.employeeId);
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async punchIn(req, res) {
    try {
      const { date, remarks } = req.body || {};
      const employeeId = req.user?.id;
      const employeeName = req.user?.name || '';
      const employeeRole = req.user?.role || '';
      if (!employeeId) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }

      const nowMs = Date.now();
      const todayFormatted = getISTDateDDMMYYYY(nowMs);
      const [td, tm, ty] = todayFormatted.split('-');
      const todayIso = `${ty}-${tm}-${td}`;

      const requestedDate = date ? String(date).trim() : todayFormatted;
      if (requestedDate !== todayFormatted && requestedDate !== todayIso) {
        return res.status(400).json({
          success: false,
          message: 'Punch In is only permitted for today (IST). Please submit a Regularization request for past dates.'
        });
      }
      const targetDate = todayFormatted;

      // Check if Sunday (Sundays are always holidays) using explicit calendar day
      let isSunday = false;
      let targetIsoDate = '';
      if (/^\d{2}-\d{2}-\d{4}$/.test(targetDate)) {
        const [d, m, y] = targetDate.split('-').map(Number);
        isSunday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
        targetIsoDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        const [y, m, d] = targetDate.split('-').map(Number);
        isSunday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
        targetIsoDate = targetDate;
      } else {
        const dObj = new Date(targetDate);
        isSunday = !isNaN(dObj.getTime()) && dObj.getDay() === 0;
        if (!isNaN(dObj.getTime())) targetIsoDate = dObj.toISOString().slice(0, 10);
      }
      if (isSunday) {
        return res.status(400).json({ success: false, message: 'Sunday is a weekly holiday. No punch in required.' });
      }
      if (targetIsoDate) {
        const holidayRows = await query(`SELECT name FROM holidays WHERE date = ? LIMIT 1`, [targetIsoDate]).catch(() => []);
        if (holidayRows && holidayRows.length > 0) {
          return res.status(400).json({ success: false, message: `Today is a company holiday (${holidayRows[0].name}). No punch in required.` });
        }
      }

      const record = await attendanceModel.punchIn({
        employeeId,
        employeeName,
        employeeRole,
        date: targetDate,
        inTime: getISTTime12Hr(nowMs),
        inTimestamp: nowMs,
        remarks: remarks || 'Punch In Completed'
      });

      await notificationModel.deleteByKeyForUser(employeeId, `notif-att-${targetDate}`);
      emitScoped({ roles: ['admin', 'manager', 'ops', 'operations'], userIds: [employeeId] }, 'attendance:punched', record);
      return res.status(record.alreadyPunched ? 200 : 201).json({
        success: true,
        alreadyPunched: Boolean(record.alreadyPunched),
        message: record.alreadyPunched
          ? `Already punched in today at ${record.inTime}`
          : `Punch In recorded at ${record.inTime}`,
        data: record
      });
    } catch (error) {
      console.error('[Attendance Punch Error]', error);
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await attendanceModel.delete(req.params.id);
      emitScoped({ roles: ['admin', 'manager', 'ops', 'operations'] }, 'attendance:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Attendance record deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = attendanceController;
