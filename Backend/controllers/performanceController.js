const performanceModel = require('../models/performanceModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const performanceController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      let cases;
      if (user && !['admin', 'ops', 'operations', 'manager'].includes(roleLower)) {
        cases = await query(`SELECT * FROM performance_cases WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]);
      } else {
        cases = await performanceModel.getAll();
      }
      const { status, search } = req.query || {};
      if (status && status !== 'All') {
        cases = cases.filter(p => p.status === status);
      }
      if (search) {
        cases = cases.filter(p => matchesTextQuery(p, search, ['id', 'customerName', 'mobile', 'submittedByName', 'employeeName', 'caseType', 'status']));
      }
      return res.json(paginateRows(cases, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      if (!req.user?.id) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      const item = await performanceModel.create({
        ...req.body,
        employeeId: req.user.id,
        employeeName: req.user.name,
        employeeRole: req.user.role
      });
      emitEvent('performance:created', item);
      await notificationModel.createForRoles(['admin'], {
        notifKey: `notif-case-${item.id}`,
        type: 'approval',
        category: 'Case Approval',
        title: `Case Approval: ${item.customerName || 'Client'}`,
        message: `₹${Number(item.caseAmount || 0).toLocaleString('en-IN')} submitted by ${item.submittedByName || item.employeeName || 'RM'}`,
        link: '/performance',
        priority: 'medium',
        entityType: 'performance',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      }, { excludeUserIds: req.user?.id ? [req.user.id] : [] });
      return res.status(201).json({ success: true, message: 'Case proposal submitted for approval', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async updateStatus(req, res) {
    try {
      const existing = await performanceModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Performance case not found' });
      }
      if (String(existing.employeeId) === String(req.user?.id)) {
        return res.status(403).json({ success: false, message: 'You cannot approve or reject your own performance case.' });
      }
      if (existing.status !== 'Pending Approval') {
        return res.status(409).json({ success: false, message: `Performance case has already been ${existing.status || 'processed'}.` });
      }
      const { status, approvalDate, remarks } = req.body || {};
      if (!['Approved', 'Rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Status must be Approved or Rejected.' });
      }
      const actorName = req.user?.name || req.user?.id || 'Admin';
      const item = await performanceModel.updateStatus(req.params.id, {
        status,
        actionedBy: actorName,
        approvalDate,
        remarks
      });
      emitEvent('performance:status_updated', item);
      await notificationModel.deleteByKey(`notif-case-${item.id}`);
      const isAppr = status === 'Approved';
      await notificationModel.upsertForUser(item.employeeId, {
        notifKey: isAppr ? `notif-case-appr-${item.id}` : `notif-case-rej-${item.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Performance',
        title: isAppr ? `Case Approved: ${item.customerName}` : `Proposal ${status}: ${item.customerName}`,
        message: isAppr
          ? `Your proposal for ₹${Number(item.caseAmount || 0).toLocaleString('en-IN')} was approved!`
          : `Your case proposal was declined.${remarks ? ` Feedback: ${remarks}` : ''}`,
        link: '/performance',
        priority: isAppr ? 'low' : 'high',
        entityType: 'performance',
        entityId: item.id,
        createdAt: item.approvalDate || new Date().toISOString()
      });
      return res.json({ success: true, message: `Proposal marked as ${status}`, data: item });
    } catch (error) {
      return res.status(error.statusCode || error.status || 500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await performanceModel.delete(req.params.id);
      emitEvent('performance:deleted', { id: req.params.id });
      await notificationModel.deleteByEntity('performance', req.params.id);
      return res.json({ success: true, message: 'Proposal record removed' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = performanceController;
