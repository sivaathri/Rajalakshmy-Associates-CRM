const leaveModel = require('../models/leaveModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const leaveController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      let leaves;
      if (user && !['admin', 'manager'].includes(roleLower)) {
        leaves = await query(`SELECT * FROM leaves WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        leaves = await leaveModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        leaves = leaves.filter(l => l.status === status);
      }
      if (search) {
        leaves = leaves.filter(l => matchesTextQuery(l, search, ['id', 'employeeId', 'employeeName', 'employeeRole', 'leaveType', 'reason', 'status']));
      }
      return res.json(paginateRows(leaves, parsePagination(req)));
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async apply(req, res) {
    try {
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      const w = new Date(Date.now() + IST_OFFSET_MS);
      const todayStr = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
      const reasonTrimmed = String(req.body?.reason || '').trim();
      if (!reasonTrimmed) {
        return res.status(400).json({ success: false, message: 'Leave reason is required.' });
      }
      const startIso = String(req.body?.startDate || '').slice(0, 10);
      const endIso = String(req.body?.endDate || req.body?.startDate || '').slice(0, 10);
      const isValidYmd = (s) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return false;
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
      };
      if (!isValidYmd(startIso) || !isValidYmd(endIso)) {
        return res.status(400).json({ success: false, message: 'Valid leave startDate and endDate (YYYY-MM-DD) are required.' });
      }
      const isHalfDay = Boolean(req.body?.isHalfDay);
      const daysCount = isHalfDay ? 0.5 : Number(req.body?.daysCount);

      if (!startIso || startIso <= todayStr || endIso <= todayStr) {
        return res.status(400).json({ success: false, message: 'Current date and past dates are not allowed for leave requests.' });
      }
      if (endIso < startIso) {
        return res.status(400).json({ success: false, message: 'End date cannot be earlier than start date.' });
      }
      if (!Number.isFinite(daysCount) || daysCount <= 0) {
        return res.status(400).json({ success: false, message: 'Leave request must have at least 0.5 working days.' });
      }

      // Exclude Sundays and company holidays
      const holidayRows = await query(
        `SELECT date FROM holidays WHERE date BETWEEN ? AND ?`,
        [startIso, endIso]
      ).catch(() => []);
      const holidaySet = new Set((holidayRows || []).map(h => String(h.date || '').slice(0, 10)));

      let computedDaysCount = 0.5;
      if (isHalfDay) {
        const d = new Date(`${startIso}T00:00:00Z`);
        if (d.getUTCDay() === 0 || holidaySet.has(startIso)) {
          return res.status(400).json({ success: false, message: 'Half-day leave cannot be applied on a Sunday or company holiday.' });
        }
      } else {
        let workingDays = 0;
        const cur = new Date(`${startIso}T00:00:00Z`);
        const end = new Date(`${endIso}T00:00:00Z`);
        while (cur <= end) {
          const curIso = cur.toISOString().slice(0, 10);
          if (cur.getUTCDay() !== 0 && !holidaySet.has(curIso)) {
            workingDays++;
          }
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
        if (workingDays <= 0) {
          return res.status(400).json({ success: false, message: 'Leave request must include at least 1 working day (excluding Sundays and holidays).' });
        }
        computedDaysCount = workingDays;
      }

      const empId = req.user?.id;
      if (!empId) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      if (empId) {
        const existing = await query(
          `SELECT id, startDate, endDate FROM leaves WHERE employeeId = ? AND status IN ('Pending Approval', 'Approved')`,
          [empId]
        );
        const overlaps = (existing || []).some(l => {
          const exStart = String(l.startDate || '').slice(0, 10);
          const exEnd = String(l.endDate || l.startDate || '').slice(0, 10);
          return exStart && exEnd && startIso <= exEnd && endIso >= exStart;
        });
        if (overlaps) {
          return res.status(400).json({ success: false, message: 'Leave dates overlap with an existing Pending or Approved leave.' });
        }
      }

      const effectiveEndIso = isHalfDay ? startIso : endIso;
      const computedDuration = isHalfDay ? '0.5 Day' : `${computedDaysCount} Day${computedDaysCount > 1 ? 's' : ''}`;
      const leave = await leaveModel.create({
        ...req.body,
        startDate: startIso,
        endDate: effectiveEndIso,
        isHalfDay,
        halfDaySession: isHalfDay ? (req.body?.halfDaySession || 'First Half') : null,
        daysCount: computedDaysCount,
        duration: computedDuration,
        employeeId: req.user.id,
        employeeName: req.user.name,
        employeeRole: req.user.role
      });
      emitScoped({ roles: ['admin', 'manager'], userIds: [leave.employeeId] }, 'leave:applied', leave);
      const leavePeriodText = leave.startDate
        ? (leave.endDate && leave.endDate !== leave.startDate
            ? `${notificationModel.formatDateDDMMYYYY(leave.startDate)} to ${notificationModel.formatDateDDMMYYYY(leave.endDate)}`
            : notificationModel.formatDateDDMMYYYY(leave.startDate))
        : (leave.duration || 'requested date');
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-leave-${leave.id}`,
        type: 'approval',
        category: 'Leave Approval',
        title: `Leave Application: ${leave.employeeName}`,
        message: `${leave.leaveType} (${leavePeriodText}) - ${leave.reason || 'Pending review'}`,
        link: '/approve-leaves',
        priority: 'medium',
        entityType: 'leave',
        entityId: leave.id,
        createdAt: leave.requestedAt || leave.createdAt || new Date().toISOString()
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.status(201).json({ success: true, message: 'Leave application submitted for approval', data: leave });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const existing = await leaveModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Leave request not found' });
      }
      if (String(existing.employeeId) === String(req.user?.id)) {
        return res.status(403).json({ success: false, message: 'You cannot approve or reject your own leave request.' });
      }
      if (existing.status !== 'Pending Approval') {
        return res.status(409).json({ success: false, message: `Leave request has already been ${existing.status || 'processed'}.` });
      }
      const { status, actionRemarks } = req.body || {};
      if (!['Approved', 'Rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected.' });
      }
      const resolvedActor = req.user?.name || req.user?.id || 'Admin';
      const leave = await leaveModel.updateStatus(req.params.id, { status, actionedBy: resolvedActor, actionRemarks });
      emitScoped({ roles: ['admin', 'manager'], userIds: [leave.employeeId] }, 'leave:status_updated', leave);
      await notificationModel.deleteByKey(`notif-leave-${leave.id}`);
      const isAppr = status === 'Approved';
      const nowIso = leave.actionedAt || new Date().toISOString();
      const leavePeriodText = leave.startDate
        ? (leave.endDate && leave.endDate !== leave.startDate
            ? `${notificationModel.formatDateDDMMYYYY(leave.startDate)} to ${notificationModel.formatDateDDMMYYYY(leave.endDate)}`
            : notificationModel.formatDateDDMMYYYY(leave.startDate))
        : (leave.duration || 'requested date');
      await notificationModel.upsertForUser(leave.employeeId, {
        notifKey: `notif-leave-status-${leave.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Leave Application',
        title: isAppr ? 'Leave Application Approved' : 'Leave Application Rejected',
        message: `Your leave application (${leave.leaveType}) was ${status.toLowerCase()} by ${resolvedActor}.${actionRemarks ? ` Remarks: "${actionRemarks}"` : ''}`,
        link: '/attendance',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'leave',
        entityId: leave.id,
        createdAt: nowIso
      });
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-admin-leave-${leave.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Leave Approval',
        title: isAppr ? `Leave Approved: ${leave.employeeName}` : `Leave Rejected: ${leave.employeeName}`,
        message: `${leave.leaveType} (${leavePeriodText}) • ${status} by ${resolvedActor}${actionRemarks ? ` — "${actionRemarks}"` : ''}`,
        link: '/approve-leaves',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'leave',
        entityId: leave.id,
        createdAt: nowIso
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.json({ success: true, message: `Leave application marked as ${status}`, data: leave });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await leaveModel.delete(req.params.id);
      emitScoped({ roles: ['admin', 'manager'] }, 'leave:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('leave', req.params.id);
      return res.json({ success: true, message: 'Leave record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = leaveController;
