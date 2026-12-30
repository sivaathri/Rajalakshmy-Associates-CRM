const advanceModel = require('../models/advanceModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const advanceController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      const isOps = roleLower === 'ops' || roleLower === 'operations';
      let records;
      if (user && roleLower !== 'admin' && roleLower !== 'manager' && !isOps) {
        records = await query(`SELECT * FROM advance_amounts WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else if (user && isOps) {
        records = await query(
          `SELECT * FROM advance_amounts WHERE employeeId = ? OR status = 'Approved' ORDER BY createdAt DESC`,
          [user.id]
        );
      } else {
        records = await advanceModel.getAll();
      }
      const { status, search, date } = req.query || {};
      if (status && status !== 'All') {
        const stLower = String(status).toLowerCase();
        if (stLower === 'pending') {
          records = records.filter(a => String(a.status || '').toLowerCase().includes('pending'));
        } else {
          records = records.filter(a => a.status === status);
        }
      }
      if (date) {
        const targetDate = String(date).slice(0, 10);
        records = records.filter(a => String(a.requestDate || '').slice(0, 10) === targetDate);
      }
      if (search) {
        const cleanAmountQuery = String(search).trim().replace(/[₹,\s]/g, '');
        records = records.filter(a => {
          if (matchesTextQuery(a, search, ['id', 'employeeId', 'employeeName', 'reason', 'status', 'requestDate', 'requestedAmount', 'approvedAmount'])) {
            return true;
          }
          if (cleanAmountQuery && /^\d+(\.\d+)?$/.test(cleanAmountQuery)) {
            return (
              String(a.requestedAmount ?? '').includes(cleanAmountQuery) ||
              String(a.approvedAmount ?? '').includes(cleanAmountQuery)
            );
          }
          return false;
        });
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
      const reasonTrimmed = String(req.body?.reason || '').trim();
      if (!reasonTrimmed) {
        return res.status(400).json({ success: false, message: 'Reason for advance request is required.' });
      }
      const isValidYmd = (s) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return false;
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
      };
      if (req.body?.neededByDate && !isValidYmd(String(req.body.neededByDate).slice(0, 10))) {
        return res.status(400).json({ success: false, message: 'neededByDate must be a valid YYYY-MM-DD date.' });
      }
      if (req.body?.requestDate && !isValidYmd(String(req.body.requestDate).slice(0, 10))) {
        return res.status(400).json({ success: false, message: 'requestDate must be a valid YYYY-MM-DD date.' });
      }
      const amt = Number(req.body?.requestedAmount);
      if (!Number.isFinite(amt) || amt <= 0 || amt > 10000000) {
        return res.status(400).json({ success: false, message: 'Advance amount must be between ₹1 and ₹1,00,00,000.' });
      }
      const pending = await query(
        `SELECT id FROM advance_amounts WHERE employeeId = ? AND status = 'Pending Approval' LIMIT 1`,
        [req.user.id]
      );
      if (pending && pending.length > 0) {
        return res.status(400).json({ success: false, message: 'You already have an advance request pending approval.' });
      }
      const item = await advanceModel.create({
        ...req.body,
        requestedAmount: Math.round(amt * 100) / 100,
        employeeId: req.user.id,
        employeeName: req.user.name,
        employeeRole: req.user.role
      });
      emitScoped({ roles: ['admin', 'manager'], userIds: [item.employeeId] }, 'advance:requested', item);
      await notificationModel.createForRoles(['admin', 'manager'], {
        notifKey: `notif-adv-${item.id}`,
        type: 'approval',
        category: 'Advance Request',
        title: `Advance Request: ${item.employeeName}`,
        message: `₹${Number(item.requestedAmount).toLocaleString('en-IN')} - ${item.reason || 'Pending'}`,
        link: '/advance-requests',
        priority: 'medium',
        entityType: 'advance',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.status(201).json({ success: true, message: 'Advance request submitted for approval', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const existing = await advanceModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Advance request not found' });
      }
      if (existing.employeeId === req.user?.id) {
        return res.status(403).json({ success: false, message: 'You cannot approve or reject your own advance request.' });
      }
      if (existing.status !== 'Pending Approval') {
        return res.status(409).json({ success: false, message: `Advance request has already been ${existing.status || 'processed'}.` });
      }
      const { status, approvalType, approvedAmount } = req.body || {};
      const actionRemarks = String(req.body?.actionRemarks ?? req.body?.remarks ?? '').trim();
      if (!['Approved', 'Rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected.' });
      }
      if (status === 'Rejected' && !actionRemarks) {
        return res.status(400).json({ success: false, message: 'Rejection remarks are required when rejecting an advance request.' });
      }
      if (status === 'Approved') {
        const empRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [existing.employeeId]);
        if (empRows?.[0] && String(empRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
          return res.status(409).json({
            success: false,
            message: `Cannot approve advance request because employee ${empRows[0].name || existing.employeeId} is Inactive.`
          });
        }
      }
      const actorName = req.user?.name || req.user?.id || 'Admin';
      if (status === 'Approved' && approvalType === 'Partial') {
        const rawStr = String(approvedAmount ?? '').trim();
        if (!/^\d+(\.\d{1,2})?$/.test(rawStr)) {
          return res.status(400).json({
            success: false,
            message: 'Partial approved amount must be a valid number with at most 2 decimal places.'
          });
        }
        const parsed = Number(rawStr);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return res.status(400).json({
            success: false,
            message: 'Partial approved amount must be greater than 0.'
          });
        }
      }
      const item = await advanceModel.updateStatus(req.params.id, {
        status,
        actionedBy: actorName,
        actionRemarks: actionRemarks || null,
        approvalType,
        approvedAmount
      });
      emitScoped(
        {
          roles: status === 'Approved' ? ['admin', 'manager', 'ops', 'operations'] : ['admin', 'manager'],
          userIds: [item.employeeId]
        },
        'advance:status_updated',
        item
      );
      await notificationModel.deleteByKey(`notif-adv-${item.id}`);
      const isAppr = status === 'Approved';
      const approvedAmt = Number(item.approvedAmount ?? item.requestedAmount ?? 0);
      const reqAmt = Number(item.requestedAmount || 0);
      const sanctionLabel = item.approvalType === 'Partial'
        ? `Partial Approval (₹${approvedAmt.toLocaleString('en-IN')} of ₹${reqAmt.toLocaleString('en-IN')})`
        : `Full Approval (₹${approvedAmt.toLocaleString('en-IN')})`;
      const requesterLink = String(item.employeeRole || '').toLowerCase() === 'admin' ? '/advance-requests' : '/advance';

      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-adv-stat-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Advance Request',
        title: isAppr
          ? `Advance Approved: ₹${approvedAmt.toLocaleString('en-IN')}`
          : 'Advance Request Rejected',
        message: isAppr
          ? `Your advance request has been approved (${sanctionLabel}). Ops team will disburse your amount.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`
          : `Your advance request was rejected.${actionRemarks ? ` Remarks: ${actionRemarks}` : ''}`,
        link: requesterLink,
        priority: isAppr ? 'medium' : 'high',
        entityType: 'advance',
        entityId: item.id,
        createdAt: item.actionedAt || new Date().toISOString()
      });

      if (isAppr) {
        await notificationModel.createForRoles(['ops', 'operations'], {
          notifKey: `notif-adv-payout-${item.id}`,
          type: 'approval',
          category: 'Advance Request',
          title: `Advance Payout Required: ${item.employeeName}`,
          message: `₹${approvedAmt.toLocaleString('en-IN')} (${sanctionLabel}) approved by ${actorName}. Record payment mode (Online / UPI / Bank Transfer / Cash).`,
          link: '/advance',
          priority: 'high',
          entityType: 'advance_payout',
          entityId: item.id,
          createdAt: item.actionedAt || new Date().toISOString()
        }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      }
      return res.json({ success: true, message: `Advance request marked as ${status}`, data: item });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async recordPayout(req, res) {
    try {
      const { paymentMode, paymentReference, paymentRemarks } = req.body || {};
      if (!String(paymentMode || '').trim()) {
        return res.status(400).json({ success: false, message: 'Payment mode is required' });
      }
      const existing = await advanceModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Advance request not found' });
      }
      if (req.user?.id && String(existing.employeeId) === String(req.user.id)) {
        return res.status(403).json({ success: false, message: 'You cannot record a payout on your own advance request.' });
      }
      if (existing.status !== 'Approved') {
        return res.status(409).json({ success: false, message: 'Only Approved advance requests can be paid out.' });
      }
      if (existing.paymentStatus === 'Paid') {
        return res.status(409).json({ success: false, message: 'Advance payout has already been recorded.' });
      }
      const paidBy = req.user ? `${req.user.name || req.user.id || 'Ops'} (${req.user.role || 'Ops'})` : 'Ops';
      const item = await advanceModel.recordPayout(req.params.id, {
        paymentMode: String(paymentMode).trim(),
        paymentReference,
        paymentRemarks,
        paidBy
      });
      emitScoped({ roles: ['admin', 'manager', 'ops', 'operations'], userIds: [item.employeeId] }, 'advance:status_updated', item);
      await notificationModel.deleteByKey(`notif-adv-payout-${item.id}`);

      const paidAmt = Number(item.approvedAmount ?? item.requestedAmount ?? 0);
      const requesterLink = String(item.employeeRole || '').toLowerCase() === 'admin' ? '/advance-requests' : '/advance';
      const refText = item.paymentReference ? ` (Ref: ${item.paymentReference})` : '';

      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: `notif-adv-paid-${item.id}`,
        type: 'status',
        category: 'Advance Request',
        title: `Advance Disbursed: ₹${paidAmt.toLocaleString('en-IN')}`,
        message: `Your advance of ₹${paidAmt.toLocaleString('en-IN')} was paid via ${item.paymentMode}${refText} by ${paidBy}.`,
        link: requesterLink,
        priority: 'medium',
        entityType: 'advance',
        entityId: item.id,
        createdAt: item.paidAt || new Date().toISOString()
      });

      await notificationModel.createForRoles(['admin'], {
        notifKey: `notif-adv-paid-admin-${item.id}`,
        type: 'status',
        category: 'Advance Request',
        title: `Advance Paid to ${item.employeeName}: ₹${paidAmt.toLocaleString('en-IN')}`,
        message: `Paid via ${item.paymentMode}${refText} by ${paidBy}.`,
        link: '/advance-requests',
        priority: 'medium',
        entityType: 'advance',
        entityId: item.id,
        createdAt: item.paidAt || new Date().toISOString()
      }, { excludeUserIds: [item.employeeId, req.user?.id].filter(Boolean) });

      return res.json({ success: true, message: `Advance payout recorded via ${item.paymentMode}`, data: item });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await advanceModel.delete(req.params.id);
      emitScoped({ roles: ['admin', 'manager', 'ops', 'operations'] }, 'advance:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('advance', req.params.id);
      await notificationModel.deleteByEntity('advance_payout', req.params.id);
      return res.json({ success: true, message: 'Advance request removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = advanceController;
