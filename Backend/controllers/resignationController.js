const resignationModel = require('../models/resignationModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const resignationController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      let records;
      if (user && !['admin', 'manager'].includes(String(user.role || '').trim().toLowerCase())) {
        records = await resignationModel.getByEmployee(user.id);
      } else {
        records = await resignationModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        records = records.filter(r => r.status === status);
      }
      if (search) {
        records = records.filter(r => matchesTextQuery(r, search, ['id', 'employeeId', 'employeeName', 'department', 'reason', 'status']));
      }
      return res.json(paginateRows(records, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async submit(req, res) {
    try {
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      const w = new Date(Date.now() + IST_OFFSET_MS);
      const todayStr = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
      const reasonTrimmed = String(req.body?.reason || '').trim();
      if (!reasonTrimmed) {
        return res.status(400).json({ success: false, message: 'Resignation reason is required.' });
      }
      const rawLwd = String(req.body?.lastWorkingDate || req.body?.expectedLastWorkingDate || '').trim();
      const lwd = rawLwd ? rawLwd.slice(0, 10) : '';
      if (lwd) {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lwd);
        const dt = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
        if (!m || !dt || dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3]) {
          return res.status(400).json({ success: false, message: 'Proposed Last Working Date must be a valid YYYY-MM-DD date.' });
        }
        if (lwd < todayStr) {
          return res.status(400).json({ success: false, message: 'Proposed Last Working Date cannot be in the past.' });
        }
      }
      if (!req.user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const existing = await query(
        `SELECT id, status FROM resignations WHERE employeeId = ? AND status IN ('Pending Approval', 'Approved') LIMIT 1`,
        [req.user.id]
      );
      if (existing && existing.length > 0) {
        return res.status(400).json({
          success: false,
          message: existing[0].status === 'Approved'
            ? 'Your resignation notice has already been approved.'
            : 'You already have a resignation notice pending approval.'
        });
      }
      const item = await resignationModel.create({
        ...req.body,
        employeeId: req.user.id,
        employeeName: req.user.name,
        employeeRole: req.user.role
      });
      emitScoped({ roles: ['admin', 'manager'], userIds: [item.employeeId] }, 'resignation:submitted', item);
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-res-${item.id}`,
        type: 'approval',
        category: 'Resignation',
        title: `Resignation Notice: ${item.employeeName}`,
        message: `${item.department || 'Operations'} - ${item.reason || 'Notice submitted'}`,
        link: '/resignation',
        priority: 'high',
        entityType: 'resignation',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.status(201).json({ success: true, message: 'Resignation notice submitted', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const existing = await resignationModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Resignation record not found' });
      }
      if (String(existing.employeeId) === String(req.user?.id)) {
        return res.status(403).json({ success: false, message: 'You cannot approve or reject your own resignation notice.' });
      }
      if (existing.status !== 'Pending Approval') {
        return res.status(409).json({ success: false, message: `Resignation notice has already been ${existing.status || 'processed'}.` });
      }
      const { status } = req.body || {};
      const actionRemarks = String(req.body?.actionRemarks ?? req.body?.remarks ?? '').trim();
      if (!['Approved', 'Rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected.' });
      }
      if (status === 'Rejected' && !actionRemarks) {
        return res.status(400).json({ success: false, message: 'Rejection remarks are required when rejecting a resignation notice.' });
      }
      const actorName = req.user?.name || req.user?.id || 'Admin';
      const item = await resignationModel.updateStatus(req.params.id, {
        status,
        actionedBy: actorName,
        actionRemarks: actionRemarks || null
      });
      // When Approved and lastWorkingDate <= today (IST), deactivate employee account & revoke active session
      if (status === 'Approved' && item?.employeeId) {
        const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
        const todayIso = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
        const lwdIso = String(item.lastWorkingDate || item.expectedLastWorkingDate || '').slice(0, 10);
        if (lwdIso && lwdIso <= todayIso) {
          await query(
            `UPDATE users SET status = 'Inactive', resignationDate = ?, active_session_id = NULL WHERE id = ?`,
            [lwdIso, item.employeeId]
          );
          const uRows = await query(
            `SELECT id, name, role, title, department, email, mobile, location, dob, address, status, resignationDate, createdAt, updatedAt
             FROM users WHERE id = ? LIMIT 1`,
            [item.employeeId]
          );
          if (uRows?.[0]) {
            emitScoped(
              { roles: ['admin', 'manager', 'ops', 'operations', 'rm', 'sales manager'], userIds: [item.employeeId] },
              'user:updated',
              uRows[0]
            );
          }
        }
      }
      emitScoped({ roles: ['admin', 'manager'], userIds: [item.employeeId] }, 'resignation:status_updated', item);
      await notificationModel.deleteByKey(`notif-res-${item.id}`);
      const isAppr = status === 'Approved';
      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-res-stat-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Resignation',
        title: isAppr ? 'Resignation Notice Accepted' : 'Resignation Notice Declined',
        message: isAppr
          ? `Your resignation notice submitted on ${item.resignationDate ? notificationModel.formatDateDDMMYYYY(item.resignationDate) : 'recent date'} has been accepted.`
          : `Your resignation notice was declined.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`,
        link: '/resignation',
        priority: isAppr ? 'medium' : 'high',
        entityType: 'resignation',
        entityId: item.id,
        createdAt: item.actionedAt || new Date().toISOString()
      });
      return res.json({ success: true, message: `Resignation notice marked as ${status}`, data: item });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await resignationModel.delete(req.params.id);
      emitScoped({ roles: ['admin', 'manager'] }, 'resignation:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('resignation', req.params.id);
      return res.json({ success: true, message: 'Resignation record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = resignationController;
