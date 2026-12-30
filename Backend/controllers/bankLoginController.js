const bankLoginModel = require('../models/bankLoginModel');
const notificationModel = require('../models/notificationModel');
const { query } = require('../config/db');
const { emitScoped } = require('../socket/socketHandler');
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const BANK_GLOBAL_ROLES = ['admin', 'ops', 'operations', 'manager', 'managing director'];
const getBankLoginScope = (item) => ({
  roles: BANK_GLOBAL_ROLES,
  userIds: [item?.assignedRMId, item?.createdBy, item?.submittedBy].filter(Boolean)
});

const parseJsonSafe = (val, fallback) => {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return fallback;
};

const ALLOWED_BANK_LOGIN_STATUSES = new Set(['In Progress', 'Disbursed', 'Rejected']);

const validateLoanAmount = (rawVal, fieldLabel = 'Loan Amount') => {
  if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') {
    return { ok: false, message: `${fieldLabel} is required and must be a positive number (max 12 digits).` };
  }
  const s = String(rawVal).replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    return { ok: false, message: `${fieldLabel} must be a valid positive number.` };
  }
  const intPart = s.split('.')[0].replace(/^0+(?=\d)/, '');
  if (intPart.length > 12) {
    return { ok: false, message: `${fieldLabel} cannot exceed 12 digits.` };
  }
  const num = Number(s);
  if (!Number.isFinite(num) || num <= 0) {
    return { ok: false, message: `${fieldLabel} must be greater than 0.` };
  }
  const normalized = s.includes('.') ? `${intPart}.${s.split('.')[1]}` : intPart;
  return { ok: true, value: normalized };
};

const parseDisbursementDetails = (rawDetails) => {
  if (rawDetails === undefined || rawDetails === null || rawDetails === '') {
    return { ok: true, value: null };
  }
  if (typeof rawDetails === 'string') {
    try {
      const parsed = JSON.parse(rawDetails);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, message: 'Invalid disbursementDetails format.' };
      }
      return { ok: true, value: parsed };
    } catch {
      return { ok: false, message: 'disbursementDetails must be valid JSON.' };
    }
  }
  if (typeof rawDetails === 'object' && !Array.isArray(rawDetails)) {
    return { ok: true, value: { ...rawDetails } };
  }
  return { ok: false, message: 'Invalid disbursementDetails format.' };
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
      const body = req.body || {};
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ success: false, message: 'Invalid request body.' });
      }

      const amtCheck = validateLoanAmount(body.loanAmount, 'Loan Amount');
      if (!amtCheck.ok) {
        return res.status(400).json({ success: false, message: amtCheck.message });
      }

      let normalizedStatus = 'In Progress';
      if (body.status !== undefined && body.status !== null && String(body.status).trim() !== '') {
        normalizedStatus = String(body.status).trim();
        if (!ALLOWED_BANK_LOGIN_STATUSES.has(normalizedStatus)) {
          return res.status(400).json({
            success: false,
            message: 'Status must be In Progress, Disbursed, or Rejected.'
          });
        }
      }

      const disbParse = parseDisbursementDetails(body.disbursementDetails);
      if (!disbParse.ok) {
        return res.status(400).json({ success: false, message: disbParse.message });
      }
      let normalizedDisbursement = disbParse.value;
      if (normalizedDisbursement && (normalizedDisbursement.loanAmount !== undefined || normalizedStatus === 'Disbursed')) {
        const disbAmtCheck = validateLoanAmount(normalizedDisbursement.loanAmount, 'Disbursed Loan Amount');
        if (!disbAmtCheck.ok) {
          return res.status(400).json({ success: false, message: disbAmtCheck.message });
        }
        normalizedDisbursement = { ...normalizedDisbursement, loanAmount: disbAmtCheck.value };
      } else if (normalizedStatus === 'Disbursed') {
        return res.status(400).json({
          success: false,
          message: 'Disbursed Loan Amount in disbursementDetails is required when status is Disbursed.'
        });
      }

      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(callerRole);
      if (isGlobalRole && body.assignedRMId) {
        const rmRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [String(body.assignedRMId).trim()]);
        if (rmRows?.[0] && String(rmRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
          return res.status(400).json({
            success: false,
            message: `Cannot assign bank login to Inactive employee ${rmRows[0].name || body.assignedRMId}.`
          });
        }
      }
      if (!isGlobalRole && normalizedStatus !== 'In Progress') {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: new bank logins created by staff must start with status In Progress.'
        });
      }

      const payload = {
        ...body,
        loanAmount: amtCheck.value,
        status: normalizedStatus,
        ...(body.disbursementDetails !== undefined ? { disbursementDetails: normalizedDisbursement } : {}),
        ...(isGlobalRole ? {} : {
          assignedRMId: req.user?.id || '',
          assignedRMName: req.user?.name || ''
        }),
        createdBy: req.user?.id || '',
        createdByName: req.user?.name || '',
        createdByRole: req.user?.role || '',
        submittedBy: req.user?.id || '',
        submittedByName: req.user?.name || ''
      };
      const result = await bankLoginModel.create(payload);
      const { mappedCustomer, ...item } = result;

      emitScoped(getBankLoginScope(item), 'bankLogin:created', item);
      if (mappedCustomer && mappedCustomer.id) {
        const custUserIds = [mappedCustomer.submittedBy, mappedCustomer.assignedTo, mappedCustomer.actionedBy, mappedCustomer.lastActionedBy, ...getBankLoginScope(item).userIds].filter(Boolean);
        emitScoped({ roles: BANK_GLOBAL_ROLES, userIds: custUserIds }, 'customer:updated', mappedCustomer);
        emitScoped({ roles: BANK_GLOBAL_ROLES, userIds: custUserIds }, 'customer:mapped', {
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
      const excludeActor = req.user?.id ? [req.user.id] : [];
      await notificationModel.createForRoles(['admin', 'ops', 'operations'], newLoginNotif, { excludeUserIds: excludeActor });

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
          }, { excludeUserIds: excludeActor });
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
      const body = req.body || {};
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ success: false, message: 'Invalid request body.' });
      }

      const existing = await bankLoginModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Bank login record not found.' });
      }

      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isGlobalRole = ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(callerRole);
      if (!isGlobalRole) {
        const uid = req.user?.id;
        const isOwner = uid && (existing.assignedRMId === uid || existing.createdBy === uid || existing.submittedBy === uid);
        if (!isOwner) {
          return res.status(403).json({ success: false, message: 'Forbidden: you can only update your own or assigned bank logins.' });
        }
      }

      const sanitizedUpdates = { ...body };
      if (isGlobalRole && body.assignedRMId) {
        const rmRows = await query(`SELECT status, name FROM users WHERE id = ? LIMIT 1`, [String(body.assignedRMId).trim()]);
        if (rmRows?.[0] && String(rmRows[0].status || 'Active').trim().toLowerCase() === 'inactive') {
          return res.status(400).json({
            success: false,
            message: `Cannot assign bank login to Inactive employee ${rmRows[0].name || body.assignedRMId}.`
          });
        }
      }
      if (!isGlobalRole) {
        delete sanitizedUpdates.assignedRMId;
        delete sanitizedUpdates.assignedRMName;
        delete sanitizedUpdates.assignedToRole;
        delete sanitizedUpdates.createdBy;
        delete sanitizedUpdates.submittedBy;
      }
      if (body.status !== undefined) {
        const nextStatus = String(body.status ?? '').trim();
        if (!ALLOWED_BANK_LOGIN_STATUSES.has(nextStatus)) {
          return res.status(400).json({
            success: false,
            message: 'Status must be In Progress, Disbursed, or Rejected.'
          });
        }
        // Prevent non-Admin roles from reversing an already-Disbursed loan back to Rejected
        if (existing.status === 'Disbursed' && nextStatus === 'Rejected' && callerRole !== 'admin') {
          return res.status(403).json({
            success: false,
            message: 'Forbidden: only Admin can reverse a Disbursed bank login to Rejected.'
          });
        }
        if (nextStatus === 'Rejected') {
          const rejRemarks = String(body.rejectionRemarks ?? existing.rejectionRemarks ?? '').trim();
          if (!rejRemarks) {
            return res.status(400).json({
              success: false,
              message: 'Rejection remarks are required when marking a bank login as Rejected.'
            });
          }
          sanitizedUpdates.rejectionRemarks = rejRemarks;
        }
        sanitizedUpdates.status = nextStatus;
        if (nextStatus === 'In Progress' || nextStatus === 'Disbursed') {
          sanitizedUpdates.rejectionRemarks = null;
          sanitizedUpdates.rejectedById = null;
          sanitizedUpdates.rejectedByName = null;
          sanitizedUpdates.rejectedByRole = null;
          sanitizedUpdates.rejectedDate = null;
          sanitizedUpdates.rejectedTime = null;
        }
      }

      if (body.loanAmount !== undefined) {
        const amtCheck = validateLoanAmount(body.loanAmount, 'Loan Amount');
        if (!amtCheck.ok) {
          return res.status(400).json({ success: false, message: amtCheck.message });
        }
        sanitizedUpdates.loanAmount = amtCheck.value;
      }

      const isBecomingDisbursed = sanitizedUpdates.status === 'Disbursed';
      const wIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const todayIstStr = `${wIst.getUTCFullYear()}-${String(wIst.getUTCMonth() + 1).padStart(2, '0')}-${String(wIst.getUTCDate()).padStart(2, '0')}`;
      const isValidYmd = (s) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
        if (!m) return false;
        const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
        return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
      };

      if (body.disbursementDetails !== undefined) {
        const disbParse = parseDisbursementDetails(body.disbursementDetails);
        if (!disbParse.ok) {
          return res.status(400).json({ success: false, message: disbParse.message });
        }
        if (disbParse.value) {
          if (disbParse.value.loanAmount !== undefined || isBecomingDisbursed) {
            const disbAmtCheck = validateLoanAmount(disbParse.value.loanAmount, 'Disbursed Loan Amount');
            if (!disbAmtCheck.ok) {
              return res.status(400).json({ success: false, message: disbAmtCheck.message });
            }
            sanitizedUpdates.disbursementDetails = { ...disbParse.value, loanAmount: disbAmtCheck.value };
          } else {
            sanitizedUpdates.disbursementDetails = disbParse.value;
          }
          if (isBecomingDisbursed || disbParse.value.disbursementDate !== undefined) {
            const dDate = String(disbParse.value.disbursementDate || '').trim().slice(0, 10);
            if (!dDate || !isValidYmd(dDate)) {
              return res.status(400).json({
                success: false,
                message: 'A valid disbursementDate (YYYY-MM-DD) is required in disbursementDetails.'
              });
            }
            if (dDate > todayIstStr) {
              return res.status(400).json({
                success: false,
                message: 'Disbursement date cannot be in the future.'
              });
            }
          }
        } else {
          if (isBecomingDisbursed) {
            return res.status(400).json({
              success: false,
              message: 'Disbursement details (loanAmount and disbursementDate) are required when status is Disbursed.'
            });
          }
          sanitizedUpdates.disbursementDetails = null;
        }
      } else if (isBecomingDisbursed) {
        const existingDetails = existing.disbursementDetails;
        if (!existingDetails || typeof existingDetails !== 'object') {
          return res.status(400).json({
            success: false,
            message: 'Disbursement details (loanAmount and disbursementDate) are required when status is Disbursed.'
          });
        }
        const disbAmtCheck = validateLoanAmount(existingDetails.loanAmount, 'Disbursed Loan Amount');
        if (!disbAmtCheck.ok) {
          return res.status(400).json({ success: false, message: disbAmtCheck.message });
        }
        const dDate = String(existingDetails.disbursementDate || '').trim().slice(0, 10);
        if (!dDate || !isValidYmd(dDate)) {
          return res.status(400).json({
            success: false,
            message: 'A valid disbursementDate (YYYY-MM-DD) is required when status is Disbursed.'
          });
        }
        if (dDate > todayIstStr) {
          return res.status(400).json({
            success: false,
            message: 'Disbursement date cannot be in the future.'
          });
        }
      }

      const item = await bankLoginModel.update(req.params.id, sanitizedUpdates);
      if (item && item.id) {
        emitScoped(getBankLoginScope(item), 'bankLogin:updated', item);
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

          // Notify Admin & Ops roles instantly (persisted in DB + Socket.IO), excluding the acting user
          const excludeActor = req.user?.id ? [req.user.id] : [];
          const roleNotifs = await notificationModel.createForRoles(['admin', 'ops', 'operations'], {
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
          }, { excludeUserIds: excludeActor });

          // Notify Assigned RM / Creator (skip actor and users already notified via Admin/Ops role alert)
          const alreadyNotifiedIds = new Set([
            ...excludeActor.map(String),
            ...(roleNotifs || []).map(n => String(n.userId || '')).filter(Boolean)
          ]);
          const targetRmIds = Array.from(new Set([item.assignedRMId, item.createdBy].filter(Boolean)));
          for (const rmId of targetRmIds) {
            if (alreadyNotifiedIds.has(String(rmId))) continue;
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
      const existing = await bankLoginModel.getById(req.params.id);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Bank login not found' });
      }
      await bankLoginModel.delete(req.params.id);
      const deletedBy = req.user?.id || 'admin';
      const deletedByName = req.user?.name || 'Admin';
      const deletedAt = new Date().toISOString();
      console.info(`[Audit] BankLogin ${req.params.id} deleted by ${deletedBy} (${deletedByName}) at ${deletedAt}`);
      emitScoped(getBankLoginScope(existing), 'bankLogin:deleted', { id: req.params.id, deletedBy, deletedByName, deletedAt });
      return res.json({ success: true, message: 'Bank login deleted', deletedBy, deletedByName, deletedAt });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = bankLoginController;
