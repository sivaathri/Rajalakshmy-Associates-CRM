const bankLoginModel = require('../models/bankLoginModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitEvent } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const parseJsonSafe = (val, fallback) => {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return fallback;
};

const bankLoginController = {
  async getAll(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      let logins;
      if (user && !['admin', 'ops', 'operations', 'manager', 'managing director'].includes(roleLower)) {
        const rows = await query(
          `SELECT * FROM bank_logins WHERE assignedRMId = ? OR createdBy = ? OR submittedBy = ? ORDER BY createdAt DESC`,
          [user.id, user.id, user.id]
        );
        logins = rows.map(row => ({
          ...row,
          loginId: row.id,
          fileNumber: Number(row.fileNumber || 1),
          updates: parseJsonSafe(row.updates, []),
          disbursementDetails: parseJsonSafe(row.disbursementDetails, null)
        }));
      } else {
        logins = await bankLoginModel.getAll();
      }
      const { search, status, bank, routineTab, onlyDueReminders, executiveFilter, dateFilter, startDate, endDate } = req.query || {};
      const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
      const w = new Date(Date.now() + IST_OFFSET_MS);
      const todayStr = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;

      const toIsoDate = (val) => {
        if (!val) return '';
        const s = String(val).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
        if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
        const parsed = new Date(s);
        return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
      };

      if (executiveFilter && executiveFilter !== 'All') {
        logins = logins.filter(l => l.assignedRMId === executiveFilter || l.createdBy === executiveFilter || l.submittedBy === executiveFilter);
      }

      if (routineTab === 'due' || onlyDueReminders === '1' || onlyDueReminders === 'true') {
        logins = logins.filter(l => {
          if (l.status !== 'In Progress') return false;
          const nextIso = toIsoDate(l.nextFollowUpDate);
          if (!nextIso) {
            const refDate = l.lastUpdateDate || l.loginDate || l.createdAt;
            const refIso = toIsoDate(refDate);
            if (!refIso) return true;
            const diffDays = (new Date(todayStr) - new Date(refIso)) / (1000 * 60 * 60 * 24);
            return diffDays >= 2;
          }
          return nextIso <= todayStr;
        });
      } else if (routineTab === 'in_progress') {
        logins = logins.filter(l => l.status === 'In Progress');
      } else if (routineTab === 'disbursed') {
        logins = logins.filter(l => l.status === 'Disbursed');
      } else if (routineTab === 'rejected') {
        logins = logins.filter(l => l.status === 'Rejected');
      }

      if (status && status !== 'All') {
        logins = logins.filter(l => l.status === status);
      }
      if (bank && bank !== 'All') {
        logins = logins.filter(l => l.bankName === bank);
      }
      if (dateFilter && dateFilter !== 'all') {
        logins = logins.filter(l => {
          const d = String(l.loginDate || l.createdAt || '').slice(0, 10);
          if (!d) return false;
          if (dateFilter === 'today') return d === todayStr;
          if (dateFilter === '7days' || dateFilter === 'week') {
            const diff = (new Date(todayStr) - new Date(d)) / (1000 * 60 * 60 * 24);
            return diff >= 0 && diff <= 7;
          }
          if (dateFilter === 'month') return d.startsWith(todayStr.slice(0, 7));
          if (dateFilter === 'custom') {
            if (startDate && d < startDate) return false;
            if (endDate && d > endDate) return false;
            return true;
          }
          return true;
        });
      }
      if (search) {
        logins = logins.filter(l =>
          matchesTextQuery(l, search, ['id', 'loginId', 'customerId', 'customerName', 'mobile', 'bankName', 'bankId', 'loanType', 'business'])
        );
      }

      const pagination = parsePagination(req);
      if (pagination && req.query?.grouped === '1') {
        // Group logins by customer so paginated pages keep all files for a customer together
        const groupMap = new Map();
        for (const item of logins) {
          const key = item.customerId || String(item.mobile || '').replace(/\D/g, '').slice(-10) || item.id;
          if (!groupMap.has(key)) groupMap.set(key, []);
          groupMap.get(key).push(item);
        }
        const groups = Array.from(groupMap.values());
        const pagedGroups = paginateRows(groups, pagination);
        const flatData = pagedGroups.data.flat();
        return res.json({
          success: true,
          count: flatData.length,
          total: pagedGroups.total,
          page: pagedGroups.page,
          limit: pagedGroups.limit,
          totalPages: pagedGroups.totalPages,
          data: flatData
        });
      }

      return res.json(paginateRows(logins, pagination));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const item = await bankLoginModel.getById(req.params.id);
      if (!item) return res.status(404).json({ success: false, message: 'Bank login not found' });
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(callerRole);
      if (!isGlobalRole) {
        const uid = req.user?.id;
        const isOwner = uid && (item.assignedRMId === uid || item.createdBy === uid || item.submittedBy === uid);
        if (!isOwner) {
          return res.status(403).json({ success: false, message: 'Forbidden: you can only view your own or assigned bank logins.' });
        }
      }
      return res.json({ success: true, data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const payload = {
        ...req.body,
        createdBy: req.body.createdBy || req.user?.id,
        createdByName: req.body.createdByName || req.user?.name,
        createdByRole: req.body.createdByRole || req.user?.role,
        submittedBy: req.body.submittedBy || req.user?.id,
        submittedByName: req.body.submittedByName || req.user?.name
      };
      const result = await bankLoginModel.create(payload);
      const { mappedCustomer, ...item } = result;

      emitEvent('bankLogin:created', item);
      if (mappedCustomer && mappedCustomer.id) {
        emitEvent('customer:updated', mappedCustomer);
        emitEvent('customer:mapped', {
          customerId: item.customerId,
          databaseId: item.databaseId,
          mobile: item.mobile,
          customer: mappedCustomer
        });
      }

      const cleanMob = String(item.mobile || '').replace(/\D/g, '').slice(-10);
      const queryParts = [];
      if (item.customerId) queryParts.push(`customerId=${encodeURIComponent(item.customerId)}`);
      if (cleanMob) queryParts.push(`mobile=${encodeURIComponent(cleanMob)}`);
      const targetLink = `/customers${queryParts.length ? `?${queryParts.join('&')}` : ''}`;
      const amountNum = Number(String(item.loanAmount || '').replace(/[^\d.]/g, '') || 0);
      const amountText = item.loanAmount ? ` • ₹${amountNum.toLocaleString('en-IN')}` : '';
      const creatorText = item.createdByName
        ? ` • Created by ${item.createdByName}${item.createdBy ? ` (${item.createdBy})` : ''}`
        : '';

      const newLoginNotif = {
        notifKey: `notif-new-login-${item.id}`,
        type: 'new_login',
        category: 'New Login',
        title: `New Login Created: ${item.customerName || 'Customer'}`,
        message: `${item.bankName || 'Bank'} (${item.loanType || 'Loan'}${amountText})${creatorText} — Click to view in Customer menu`,
        link: targetLink,
        customerId: item.customerId || '',
        priority: 'high',
        entityType: 'bank_login',
        entityId: item.id,
        createdAt: item.createdAt || new Date().toISOString()
      };
      await notificationModel.createForRoles(['admin', 'ops', 'operations'], newLoginNotif);

      if (item.customerId) {
        const docCountRows = await query(
          `SELECT COUNT(*) AS cnt FROM customer_documents WHERE customerId = ?`,
          [item.customerId]
        ).catch(() => []);
        const docCount = Number(docCountRows[0]?.cnt || 0);
        if (docCount === 0) {
          const nowDate = new Date();
          const istIso = new Date(nowDate.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
          await notificationModel.createForRoles(['admin', 'ops', 'operations'], {
            notifKey: `notif-missing-docs-${item.customerId}-${istIso}`,
            type: 'alert',
            category: 'Missing Documents',
            title: `Document Upload Required: ${item.customerName || item.customerId}`,
            message: `Customer ${item.customerId} (${item.mobile || 'No mobile'}) has 0 documents uploaded. Minimum 1 document is required.`,
            link: targetLink,
            customerId: item.customerId,
            priority: 'high',
            entityType: 'missing_docs',
            entityId: item.customerId,
            createdAt: nowDate.toISOString()
          });
        }
      }
      return res.status(201).json({
        success: true,
        message: 'Bank login file created and mapped with Customer ID',
        data: item,
        mappedCustomer
      });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(callerRole);
      if (!isGlobalRole) {
        const existing = await bankLoginModel.getById(req.params.id);
        if (!existing) {
          return res.status(404).json({ success: false, message: 'Bank login record not found.' });
        }
        const uid = req.user?.id;
        const isOwner = uid && (existing.assignedRMId === uid || existing.createdBy === uid || existing.submittedBy === uid);
        if (!isOwner) {
          return res.status(403).json({ success: false, message: 'Forbidden: you can only update your own or assigned bank logins.' });
        }
      }
      const item = await bankLoginModel.update(req.params.id, req.body);
      if (item && item.id) {
        emitEvent('bankLogin:updated', item);
        if (['Disbursed', 'Rejected'].includes(item.status)) {
          const isDisbursed = item.status === 'Disbursed';
          const cleanMob = String(item.mobile || '').replace(/\D/g, '').slice(-10);
          const queryParts = [];
          if (item.customerId) queryParts.push(`customerId=${encodeURIComponent(item.customerId)}`);
          if (cleanMob) queryParts.push(`mobile=${encodeURIComponent(cleanMob)}`);
          const customerLink = `/customers${queryParts.length ? `?${queryParts.join('&')}` : ''}`;
          const amountNum = Number(String(item.loanAmount || '').replace(/[^\d.]/g, '') || 0);
          const amountText = item.loanAmount ? ` • ₹${amountNum.toLocaleString('en-IN')}` : '';
          const actorName = req.user?.name ? ` by ${req.user.name}${req.user.role ? ` (${req.user.role})` : ''}` : '';
          const remarkText = !isDisbursed && item.rejectionRemarks ? ` — Reason: ${item.rejectionRemarks}` : '';
          const nowIso = new Date().toISOString();

          // Notify Admin & Ops roles instantly (persisted in DB + Socket.IO)
          await notificationModel.createForRoles(['admin', 'ops', 'operations'], {
            notifKey: `notif-admin-bank-status-${item.id}-${item.status}`,
            type: isDisbursed ? 'status' : 'alert',
            category: 'Bank File',
            title: `Customer ${item.status}: ${item.customerName || 'Customer'}`,
            message: `${item.bankName || 'Bank'} (${item.loanType || 'Loan'}${amountText}) marked ${item.status}${actorName}${remarkText}`,
            link: customerLink,
            customerId: item.customerId || '',
            priority: isDisbursed ? 'medium' : 'high',
            entityType: 'bank_login',
            entityId: item.id,
            createdAt: nowIso
          });

          // Notify Assigned RM / Creator
          const targetRmIds = Array.from(new Set([item.assignedRMId, item.createdBy].filter(Boolean)));
          for (const rmId of targetRmIds) {
            await notificationModel.upsertForUser(rmId, {
              notifKey: `notif-bank-status-${item.id}-${item.status}`,
              type: isDisbursed ? 'status' : 'alert',
              category: 'Bank File',
              title: `Bank Login ${item.status}: ${item.customerName || 'Customer'}`,
              message: `${item.bankName || 'Bank'} (${item.loanType || 'Loan'}${amountText}) marked as ${item.status}${remarkText}.`,
              link: '/bank-logins',
              customerId: item.customerId || '',
              priority: isDisbursed ? 'medium' : 'high',
              entityType: 'bank_login',
              entityId: item.id,
              createdAt: nowIso
            });
          }
        }
      }
      return res.json({ success: true, message: 'Bank login updated', data: item });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      await bankLoginModel.delete(req.params.id);
      emitEvent('bankLogin:deleted', { id: req.params.id });
      return res.json({ success: true, message: 'Bank login deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = bankLoginController;
