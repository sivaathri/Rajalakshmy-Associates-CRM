const leadModel = require('../models/leadModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const LEAD_GLOBAL_ROLES = ['admin', 'ops', 'operations', 'manager'];
const getLeadScope = (lead) => ({
  roles: LEAD_GLOBAL_ROLES,
  userIds: [lead?.assignedToId, lead?.docCollectionAssigneeId, lead?.assignedById, lead?.originalRmId].filter(Boolean)
});

const leadController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      let leads;
      if (user && !['admin', 'ops', 'operations', 'manager'].includes(roleLower)) {
        leads = await query(
          `SELECT * FROM assign_leads WHERE assignedToId = ? OR docCollectionAssigneeId = ? OR assignedById = ? OR originalRmId = ? ORDER BY createdAt DESC`,
          [user.id, user.id, user.id, user.id]
        );
      } else {
        leads = await leadModel.getAll();
      }

      const { search, status, workflowStatus, role, onlyMyLeads, assignedByMe, assignmentType, tab, databaseType, customerType, startDate, endDate } = req.query || {};
      if (tab === 'collect_docs') {
        leads = leads.filter(l => l.assignmentType === 'collect_docs');
      } else if (tab === 'transfer_case') {
        leads = leads.filter(l => l.assignmentType === 'transfer_case');
      } else if (tab === 'assigned_flow') {
        leads = leads.filter(l => l.assignmentType === 'collect_docs' || l.assignmentType === 'transfer_case');
      } else if (assignmentType && assignmentType !== 'all') {
        leads = leads.filter(l => l.assignmentType === assignmentType);
      }
      if (databaseType && databaseType !== 'all') {
        leads = leads.filter(l => !l.databaseType || l.databaseType === databaseType);
      }
      if (customerType && customerType !== 'all') {
        leads = leads.filter(l => !l.customerType || l.customerType === customerType);
      }
      if (status && status !== 'All') {
        leads = leads.filter(l => l.status === status);
      }
      if (role && role !== 'All') {
        leads = leads.filter(l => l.assignedToRole === role);
      }
      if ((assignedByMe === '1' || assignedByMe === 'true') && user?.id) {
        leads = leads.filter(l =>
          l.assignedBy === user.id ||
          l.assignedById === user.id ||
          l.docCollectionAssignedById === user.id ||
          l.originalRmId === user.id
        );
      } else if ((onlyMyLeads === '1' || onlyMyLeads === 'true') && user?.id) {
        leads = leads.filter(l => l.assignedToId === user.id || l.docCollectionAssigneeId === user.id);
      }
      if (startDate || endDate) {
        leads = leads.filter(l => {
          const d = String(l.assignedAt || l.createdAt || '').slice(0, 10);
          if (!d) return false;
          if (startDate && d < startDate) return false;
          if (endDate && d > endDate) return false;
          return true;
        });
      }
      if (workflowStatus && workflowStatus !== 'All') {
        const clean10 = (val) => String(val || '').replace(/\D/g, '').slice(-10);
        const allLogins = await query(
          `SELECT customerId, mobile, mobile10, status FROM bank_logins ORDER BY createdAt DESC`
        ).catch(() => []);
        const loginByCustId = new Map();
        const loginByMob = new Map();
        for (const b of allLogins) {
          if (b.customerId && !loginByCustId.has(b.customerId)) {
            loginByCustId.set(b.customerId, b);
          }
          const m = b.mobile10 || clean10(b.mobile);
          if (m && m.length === 10 && !loginByMob.has(m)) {
            loginByMob.set(m, b);
          }
        }
        const getWorkflowStatus = (l) => {
          if (l.assignmentType === 'collect_docs') {
            if (l.docCollectionStatus === 'Documents Collected') return 'Documents Collected';
            if (l.docCollectionStatus === 'Not Collected') return 'Not Collected';
            return 'Pending Collection';
          }
          if (l.status === 'Rejected') return 'Rejected';
          const m = l.mobile10 || clean10(l.mobile);
          const latestLogin =
            (l.customerId ? loginByCustId.get(l.customerId) : null) ||
            (m && m.length === 10 ? loginByMob.get(m) : null) ||
            null;
          if (latestLogin) return latestLogin.status || 'In Progress';
          return 'Pending Bank Login';
        };
        leads = leads.filter(l => getWorkflowStatus(l) === workflowStatus);
      }

      if (search) {
        leads = leads.filter(l =>
          matchesTextQuery(l, search, ['id', 'customerId', 'customerName', 'mobile', 'business', 'city', 'assignedToName', 'assignedByName', 'requiredService'])
        );
      }

      return res.json(paginateRows(leads, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const lead = await leadModel.getById(req.params.id);
      if (!lead) return res.status(404).json({ success: false, message: 'Lead not found' });
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      if (!isGlobalRole) {
        const uid = req.user?.id;
        const isParticipant = uid && (
          lead.assignedToId === uid ||
          lead.docCollectionAssigneeId === uid ||
          lead.assignedById === uid ||
          lead.docCollectionAssignedById === uid ||
          lead.originalRmId === uid
        );
        if (!isParticipant) {
          return res.status(403).json({ success: false, message: 'Forbidden: you can only view leads assigned to or created by you.' });
        }
      }
      return res.json({ success: true, data: lead });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      const body = req.body || {};
      // Block assigning leads to Inactive employees
      const { query } = require('../config/db');
      for (const field of ['assignedToId', 'docCollectionAssigneeId']) {
        const assigneeId = String(body[field] || '').trim();
        if (assigneeId) {
          const uRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [assigneeId]);
          if (uRows?.[0] && String(uRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
            return res.status(400).json({
              success: false,
              message: `Cannot assign lead to Inactive employee ${uRows[0].name || assigneeId}.`
            });
          }
        }
      }
      const leadPayload = isGlobalRole
        ? {
            ...body,
            assignedById: body.assignedById || body.assignedBy || req.user?.id || '',
            assignedByName: body.assignedByName || req.user?.name || ''
          }
        : {
            ...body,
            assignedBy: req.user?.id || '',
            assignedById: req.user?.id || '',
            assignedByName: req.user?.name || '',
            originalRmId: req.user?.id || '',
            originalRmName: req.user?.name || '',
            originalRmRole: req.user?.role || '',
            ...(body.assignmentType === 'collect_docs'
              ? {
                  docCollectionAssignedById: req.user?.id || '',
                  docCollectionAssignedByName: req.user?.name || ''
                }
              : {})
          };
      const lead = await leadModel.create(leadPayload);
      emitScoped(getLeadScope(lead), 'lead:created', lead);
      const targetUserId = lead.docCollectionAssigneeId || lead.assignedToId;
      if (targetUserId) {
        const isCollectDocs = lead.assignmentType === 'collect_docs';
        await notificationModel.upsertForUser(targetUserId, {
          notifKey: isCollectDocs ? `notif-assign-doc-${lead.id}` : `notif-assign-case-${lead.id}`,
          type: 'lead_assign',
          category: 'Assign Lead',
          title: isCollectDocs
            ? `Collect Documents Only: ${lead.customerName}`
            : `Assigned Lead: ${lead.customerName}`,
          message: `${lead.mobile} assigned to you${lead.assignedByName ? ` by ${lead.assignedByName}` : ''}.`,
          link: '/assigned-leads',
          priority: 'high',
          entityType: 'lead',
          entityId: lead.id,
          createdAt: lead.createdAt || new Date().toISOString()
        });
      }
      return res.status(201).json({ success: true, message: 'Lead created successfully', data: lead });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager'].includes(callerRole);
      if (!isGlobalRole) {
        const existing = await leadModel.getById(req.params.id);
        if (!existing) {
          return res.status(404).json({ success: false, message: 'Lead record not found.' });
        }
        const uid = req.user?.id;
        const isParticipant = uid && (
          existing.assignedToId === uid ||
          existing.docCollectionAssigneeId === uid ||
          existing.assignedById === uid ||
          existing.docCollectionAssignedById === uid ||
          existing.originalRmId === uid
        );
        if (!isParticipant) {
          return res.status(403).json({ success: false, message: 'Forbidden: you can only update leads assigned to or created by you.' });
        }
      }
      const sanitizedBody = { ...(req.body || {}) };
      // Block reassigning leads to Inactive employees
      const { query } = require('../config/db');
      for (const field of ['assignedToId', 'docCollectionAssigneeId']) {
        const assigneeId = String(sanitizedBody[field] || '').trim();
        if (assigneeId) {
          const uRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [assigneeId]);
          if (uRows?.[0] && String(uRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
            return res.status(400).json({
              success: false,
              message: `Cannot assign lead to Inactive employee ${uRows[0].name || assigneeId}.`
            });
          }
        }
      }
      if (!isGlobalRole) {
        delete sanitizedBody.assignedBy;
        delete sanitizedBody.assignedById;
        delete sanitizedBody.assignedByName;
        delete sanitizedBody.docCollectionAssignedById;
        delete sanitizedBody.docCollectionAssignedByName;
        delete sanitizedBody.originalRmId;
        delete sanitizedBody.originalRmName;
        delete sanitizedBody.originalRmRole;
      }
      if (sanitizedBody.docCollectionStatus === 'Documents Collected' && req.user?.id) {
        sanitizedBody.docCollectedById = req.user.id;
        sanitizedBody.docCollectedBy = req.user.name || sanitizedBody.docCollectedBy || '';
      }
      if (sanitizedBody.status === 'Rejected' && req.user?.id) {
        sanitizedBody.actionedBy = req.user.id;
        sanitizedBody.actionedByName = req.user.name || sanitizedBody.actionedByName || '';
      }
      const lead = await leadModel.update(req.params.id, sanitizedBody);
      emitScoped(getLeadScope(lead), 'lead:updated', lead);
      if (lead && sanitizedBody.status === 'Rejected') {
        const notifyTargetId = lead.assignedById || lead.originalRmId;
        if (notifyTargetId && notifyTargetId !== req.user?.id) {
          await notificationModel.upsertForUser(notifyTargetId, {
            notifKey: `notif-lead-rejected-${lead.id}`,
            type: 'rejected',
            category: 'Assign Lead',
            title: `Assigned Lead Rejected: ${lead.customerName}`,
            message: `${req.user?.name || 'Assignee'} rejected ${lead.mobile} (${lead.remarks || 'No reason provided'})`,
            link: '/telecalling',
            priority: 'medium',
            entityType: 'lead',
            entityId: lead.id,
            createdAt: new Date().toISOString()
          });
        }
      }
      if (lead && lead.assignedToId && req.body.assignedToId) {
        const isCollectDocs = lead.assignmentType === 'collect_docs';
        await notificationModel.upsertForUser(lead.assignedToId, {
          notifKey: isCollectDocs ? `notif-assign-doc-${lead.id}` : `notif-assign-case-${lead.id}`,
          type: 'lead_assign',
          category: 'Assign Lead',
          title: isCollectDocs
            ? `Collect Documents Only: ${lead.customerName}`
            : `Assigned Lead: ${lead.customerName}`,
          message: `${lead.mobile} (${lead.status || 'Assigned'})`,
          link: '/assigned-leads',
          priority: 'high',
          entityType: 'lead',
          entityId: lead.id,
          createdAt: new Date().toISOString()
        });
      }
      if (lead && lead.docCollectionStatus === 'Documents Collected' && lead.docCollectionAssignedById) {
        await notificationModel.upsertForUser(lead.docCollectionAssignedById, {
          notifKey: `notif-doc-collected-${lead.id}`,
          type: 'status',
          category: 'Assign Lead',
          title: `Documents Collected: ${lead.customerName}`,
          message: `${lead.docCollectionAssigneeName || 'Assignee'} completed document collection.`,
          link: '/telecalling',
          priority: 'medium',
          entityType: 'lead',
          entityId: lead.id,
          createdAt: new Date().toISOString()
        });
      }
      return res.json({ success: true, message: 'Lead updated successfully', data: lead });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      const existing = await leadModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Lead not found' });
      }
      await leadModel.delete(req.params.id);
      const deletedBy = req.user?.id || 'admin';
      const deletedByName = req.user?.name || 'Admin';
      const deletedAt = new Date().toISOString();
      console.info(`[Audit] Lead ${req.params.id} deleted by ${deletedBy} (${deletedByName}) at ${deletedAt}`);
      emitScoped(getLeadScope(existing), 'lead:deleted', { id: req.params.id, deletedBy, deletedByName, deletedAt });
      return res.json({ success: true, message: 'Lead deleted successfully', deletedBy, deletedByName, deletedAt });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = leadController;
