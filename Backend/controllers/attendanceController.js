const attendanceModel = require('../models/attendanceModel');
const { emitEvent } = require('../socket/socketHandler');

const attendanceController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && user.role !== 'Admin' && user.role !== 'Ops') {
        records = await attendanceModel.getByEmployee(user.id);
      } else {
        records = await attendanceModel.getAll();
      }
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getByEmployee(req, res) {
    try {
      const records = await attendanceModel.getByEmployee(req.params.employeeId);
      return res.json({ success: true, count: records.length, data: records });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async punchIn(req, res) {
    try {
      const { employeeId, employeeName, employeeRole, date, inTime, inTimestamp, remarks } = req.body;
      if (!employeeId || !date) {
        return res.status(400).json({ success: false, message: 'Employee ID and date are required' });
      }

      // Check if Sunday (Sundays are always holidays)
      let isSunday = false;
      if (/^\d{2}-\d{2}-\d{4}$/.test(date)) {
        const [d, m, y] = date.split('-').map(Number);
        isSunday = new Date(y, m - 1, d).getDay() === 0;
      } else {
        const dObj = new Date(date);
        isSunday = !isNaN(dObj.getTime()) && dObj.getDay() === 0;
      }
      if (isSunday) {
        return res.status(400).json({ success: false, message: 'Sunday is a weekly holiday. No punch in required.' });
      }

      const record = await attendanceModel.punchIn({
        employeeId,
        employeeName,
        employeeRole,
        date,
        inTime: inTime || new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        inTimestamp: inTimestamp || Date.now(),
        remarks: remarks || 'Punch In Completed'
      });

      emitEvent('attendance:punched', record);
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
      emitEvent('attendance:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Attendance record deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = attendanceController;
