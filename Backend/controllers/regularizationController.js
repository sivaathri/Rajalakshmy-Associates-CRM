const regularizationModel = require('../models/regularizationModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const regularizationController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      let records;
      if (user && !['admin', 'manager'].includes(roleLower)) {
        records = await query(`SELECT * FROM attendance_regularizations WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        records = await regularizationModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        records = records.filter(r => r.status === status);
      }
      if (search) {
        records = records.filter(r => matchesTextQuery(r, search, ['id', 'employeeId', 'employeeName', 'employeeRole', 'reason', 'remarks', 'missedDate', 'formattedDate']));
      }
      return res.json(paginateRows(records, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async request(req, res) {
    try {
      if (!req.user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      const w = new Date(Date.now() + IST_OFFSET_MS);
      const todayStr = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
      const reasonTrimmed = String(req.body?.reason || '').trim();
      if (!reasonTrimmed) {
        return res.status(400).json({ success: false, message: 'Regularization reason is required.' });
      }
      const missedIso = String(req.body?.missedDate || '').slice(0, 10);
      const mMissed = /^(\d{4})-(\d{2})-(\d{2})$/.exec(missedIso);
      const dUtcCheck = mMissed ? new Date(Date.UTC(+mMissed[1], +mMissed[2] - 1, +mMissed[3])) : null;
      if (!mMissed || !dUtcCheck || dUtcCheck.getUTCFullYear() !== +mMissed[1] || dUtcCheck.getUTCMonth() !== +mMissed[2] - 1 || dUtcCheck.getUTCDate() !== +mMissed[3]) {
        return res.status(400).json({ success: false, message: 'Valid missed date (YYYY-MM-DD) is required.' });
      }
      if (missedIso >= todayStr) {
        return res.status(400).json({ success: false, message: 'Only past missed dates can be regularized. Use Punch In for today.' });
      }
      const dUtc = new Date(`${missedIso}T00:00:00Z`);
      if (dUtc.getUTCDay() === 0) {
        return res.status(400).json({ success: false, message: 'Sundays are weekly holidays. Regularization is not applicable.' });
      }
      const holidayRows = await query(`SELECT name FROM holidays WHERE date = ? LIMIT 1`, [missedIso]).catch(() => []);
      if (holidayRows && holidayRows.length > 0) {
        return res.status(400).json({ success: false, message: `${missedIso} was a company holiday (${holidayRows[0].name}).` });
      }
      const [y, m, d] = missedIso.split('-');
      const ddmmyyyy = `${d}-${m}-${y}`;
      const existingAtt = await query(
        `SELECT id FROM attendance WHERE employeeId = ? AND (date = ? OR date = ?) AND status = 'Present' LIMIT 1`,
        [req.user.id, missedIso, ddmmyyyy]
      ).catch(() => []);
      if (existingAtt && existingAtt.length > 0) {
        return res.status(400).json({ success: false, message: 'You already have a Present attendance record for this date.' });
      }
      const overlappingLeaves = await query(
        `SELECT id, status FROM leaves WHERE employeeId = ? AND status IN ('Approved', 'Pending Approval') AND ? BETWEEN LEFT(startDate, 10) AND LEFT(COALESCE(endDate, startDate), 10) LIMIT 1`,
        [req.user.id, missedIso]
      ).catch(() => []);
      if (overlappingLeaves && overlappingLeaves.length > 0) {
        return res.status(400).json({
          success: false,
          message: `You already have a ${overlappingLeaves[0].status} leave on this date.`
        });
      }
      const existingReg = await query(
        `SELECT id, status FROM attendance_regularizations WHERE employeeId = ? AND missedDate = ? AND status != 'Rejected' LIMIT 1`,
        [req.user.id, missedIso]
      ).catch(() => []);
      if (existingReg && existingReg.length > 0) {
        return res.status(400).json({
          success: false,
          message: `A regularization request for this date is already ${existingReg[0].status}.`
        });
      }
      const item = await regularizationModel.create({
        ...req.body,
        employeeId: req.user.id,
        employeeName: req.user.name,
        employeeRole: req.user.role
      });
      emitScoped({ roles: ['admin', 'manager'], userIds: [item.employeeId] }, 'regularization:requested', item);
      const regDateDisplay = item.formattedDate ? notificationModel.formatDateDDMMYYYY(item.formattedDate) : notificationModel.formatDateDDMMYYYY(item.missedDate);
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-reg-${item.id}`,
        type: 'approval',
        category: 'Attendance Regularization',
        title: `Regularization Request: ${item.employeeName}`,
        message: `${regDateDisplay} • ${item.reason}${item.remarks ? ` — "${item.remarks}"` : ''}`,
        link: '/approve-leaves',
        priority: 'high',
        entityType: 'regularization',
        entityId: item.id,
        createdAt: item.requestedAt || item.createdAt || new Date().toISOString()
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.status(201).json({ success: true, message: 'Regularization request submitted to Admin', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const existing = await regularizationModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Regularization request not found' });
      }
      if (String(existing.employeeId) === String(req.user?.id)) {
        return res.status(403).json({ success: false, message: 'You cannot approve or reject your own regularization request.' });
      }
      if (existing.status !== 'Pending Approval') {
        return res.status(409).json({ success: false, message: `Regularization request has already been ${existing.status || 'processed'}.` });
      }
      const { status, actionRemarks } = req.body || {};
      if (!['Approved', 'Rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected.' });
      }
      const resolvedActor = req.user?.name || req.user?.id || 'Admin';
      const cleanRemarks = actionRemarks ? String(actionRemarks).trim() : '';
      const item = await regularizationModel.updateStatus(req.params.id, { status, actionedBy: resolvedActor, actionRemarks: cleanRemarks || null });
      emitScoped({ roles: ['admin', 'manager'], userIds: [item.employeeId] }, 'regularization:status_updated', item);
      await notificationModel.deleteByKey(`notif-reg-${item.id}`);
      if (status === 'Approved' && item?._attendanceRecord) {
        emitScoped({ roles: ['admin', 'manager', 'ops', 'operations'], userIds: [item.employeeId] }, 'attendance:punched', item._attendanceRecord);
      }
      const isAppr = status === 'Approved';
      const nowIso = item.actionedAt || new Date().toISOString();
      const regDateDisplay = item.formattedDate ? notificationModel.formatDateDDMMYYYY(item.formattedDate) : notificationModel.formatDateDDMMYYYY(item.missedDate);
      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-reg-status-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Attendance Regularization',
        title: isAppr ? 'Attendance Regularized & Marked Present!' : 'Regularization Request Rejected',
        message: isAppr
          ? `Your missed punch for ${regDateDisplay} (${item.reason}) was approved by ${resolvedActor}. You are marked Present!`
          : `Your regularization request for ${regDateDisplay} was rejected by ${resolvedActor}. Remarks: ${cleanRemarks || 'Declined'}`,
        link: '/attendance',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'regularization',
        entityId: item.id,
        createdAt: nowIso
      });
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-admin-reg-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Attendance Regularization',
        title: isAppr ? `Regularization Approved: ${item.employeeName}` : `Regularization Rejected: ${item.employeeName}`,
        message: `${regDateDisplay} (${item.reason}) • Marked ${isAppr ? 'Present' : 'Rejected'} by ${resolvedActor}${cleanRemarks ? ` — "${cleanRemarks}"` : ''}`,
        link: '/approve-leaves',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'regularization',
        entityId: item.id,
        createdAt: nowIso
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.json({ success: true, message: `Regularization marked as ${status}`, data: item });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await regularizationModel.delete(req.params.id);
      emitScoped({ roles: ['admin', 'manager'] }, 'regularization:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('regularization', req.params.id);
      return res.json({ success: true, message: 'Regularization request removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = regularizationController;
