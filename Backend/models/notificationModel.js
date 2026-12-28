const { query } = require('../config/db');
const { emitToUser } = require('../socket/socketHandler');

const toDateObj = (val) => {
  if (!val) return new Date();
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  const s = String(val).trim();
  const ddmmyyyy = s.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (ddmmyyyy) {
    const d = new Date(`${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}T00:00:00`);
    if (!Number.isNaN(d.getTime())) return d;
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date() : d;
};

const getISTDateISO = (d = new Date()) => {
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
};

const getISTDateDDMMYYYY = (d = new Date()) => {
  const [y, m, day] = getISTDateISO(d).split('-');
  return `${day}-${m}-${y}`;
};

const isISTSunday = (d = new Date()) => {
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.getUTCDay() === 0;
};

const formatDateDDMMYYYY = (val) => {
  if (!val) return '-';
  const s = String(val).trim();
  if (/^\d{2}-\d{2}-\d{4}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-');
    return `${d}-${m}-${y}`;
  }
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return s;
  return getISTDateDDMMYYYY(dt);
};

const mapRow = (row) => {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.userId,
    notifKey: row.notifKey || row.id,
    type: row.type || 'info',
    category: row.category || 'General',
    title: row.title,
    message: row.message || '',
    link: row.link || '',
    customerId: row.customerId || '',
    priority: row.priority || 'medium',
    entityType: row.entityType || '',
    entityId: row.entityId || '',
    isRead: Boolean(row.isRead),
    readAt: row.readAt || null,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString()
  };
};

const buildUserNotifId = (userId, notifKey) => `${notifKey}::${userId}`;

const notificationModel = {
  async upsertForUser(userId, payload, { emit = true, ignoreIfExists = false } = {}) {
    if (!userId || !payload || !payload.title) return null;
    const notifKey = String(payload.notifKey || payload.id || `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const rowId = buildUserNotifId(userId, notifKey);
    const createdAtDate = toDateObj(payload.createdAt);

    if (ignoreIfExists) {
      await query(
        `INSERT IGNORE INTO notifications
         (id, userId, notifKey, type, category, title, message, link, customerId, priority, entityType, entityId, isRead, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          rowId,
          userId,
          notifKey,
          payload.type || 'info',
          payload.category || 'General',
          payload.title,
          payload.message || '',
          payload.link || '',
          payload.customerId || '',
          payload.priority || 'medium',
          payload.entityType || '',
          payload.entityId || '',
          createdAtDate
        ]
      );
    } else {
      await query(
        `INSERT INTO notifications
         (id, userId, notifKey, type, category, title, message, link, customerId, priority, entityType, entityId, isRead, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
         ON DUPLICATE KEY UPDATE
           type = VALUES(type),
           category = VALUES(category),
           title = VALUES(title),
           message = VALUES(message),
           link = VALUES(link),
           customerId = VALUES(customerId),
           priority = VALUES(priority),
           entityType = VALUES(entityType),
           entityId = VALUES(entityId),
           isRead = 0,
           readAt = NULL,
           isDismissed = 0,
           createdAt = VALUES(createdAt)`,
        [
          rowId,
          userId,
          notifKey,
          payload.type || 'info',
          payload.category || 'General',
          payload.title,
          payload.message || '',
          payload.link || '',
          payload.customerId || '',
          payload.priority || 'medium',
          payload.entityType || '',
          payload.entityId || '',
          createdAtDate
        ]
      );
    }

    if (!emit) return null;
    const savedRows = await query(`SELECT * FROM notifications WHERE id = ? LIMIT 1`, [rowId]);
    const mapped = mapRow(savedRows[0]);
    if (mapped) {
      emitToUser(userId, 'notification:new', mapped);
    }
    return mapped;
  },

  async createForRoles(roles = [], payload, { excludeUserIds = [] } = {}) {
    if (!Array.isArray(roles) || roles.length === 0) return [];
    const normalized = roles.map(r => String(r || '').trim().toLowerCase()).filter(Boolean);
    if (normalized.length === 0) return [];
    const placeholders = normalized.map(() => '?').join(', ');
    const users = await query(
      `SELECT id, role FROM users WHERE LOWER(TRIM(role)) IN (${placeholders}) AND (status IS NULL OR LOWER(status) != 'inactive')`,
      normalized
    ).catch(() => []);

    const excludeSet = new Set((excludeUserIds || []).map(id => String(id || '').trim()));
    const results = [];
    for (const u of users) {
      if (!u?.id || excludeSet.has(String(u.id).trim())) continue;
      const saved = await this.upsertForUser(u.id, payload, { emit: true });
      if (saved) results.push(saved);
    }
    return results;
  },

  async createForAllActiveUsers(payload, { excludeUserIds = [] } = {}) {
    const users = await query(
      `SELECT id FROM users WHERE status IS NULL OR LOWER(status) != 'inactive'`
    ).catch(() => []);
    const excludeSet = new Set((excludeUserIds || []).map(id => String(id || '').trim()));
    const results = [];
    for (const u of users) {
      if (!u?.id || excludeSet.has(String(u.id).trim())) continue;
      const saved = await this.upsertForUser(u.id, payload, { emit: true });
      if (saved) results.push(saved);
    }
    return results;
  },

  async deleteByKey(notifKey) {
    if (!notifKey) return;
    const rows = await query(`SELECT id, userId FROM notifications WHERE notifKey = ?`, [notifKey]).catch(() => []);
    if (rows.length === 0) return;
    await query(`DELETE FROM notifications WHERE notifKey = ?`, [notifKey]).catch(() => {});
    for (const r of rows) {
      emitToUser(r.userId, 'notification:deleted', { id: r.id, notifKey });
    }
  },

  async deleteByKeyForUser(userId, notifKey) {
    if (!userId || !notifKey) return;
    const rows = await query(`SELECT id FROM notifications WHERE userId = ? AND notifKey = ?`, [userId, notifKey]).catch(() => []);
    if (rows.length === 0) return;
    await query(`DELETE FROM notifications WHERE userId = ? AND notifKey = ?`, [userId, notifKey]).catch(() => {});
    for (const r of rows) {
      emitToUser(userId, 'notification:deleted', { id: r.id, notifKey });
    }
  },

  async deleteByEntity(entityType, entityId) {
    if (!entityType || !entityId) return;
    const rows = await query(
      `SELECT id, userId, notifKey FROM notifications WHERE entityType = ? AND entityId = ?`,
      [entityType, entityId]
    ).catch(() => []);
    if (rows.length === 0) return;
    await query(`DELETE FROM notifications WHERE entityType = ? AND entityId = ?`, [entityType, entityId]).catch(() => {});
    for (const r of rows) {
      emitToUser(r.userId, 'notification:deleted', { id: r.id, notifKey: r.notifKey });
    }
  },

  async getForUser(userId, limit = 250) {
    if (!userId) return [];
    const safeLimit = Math.max(1, Math.min(500, parseInt(limit, 10) || 250));
    const rows = await query(
      `SELECT * FROM notifications WHERE userId = ? AND (isDismissed IS NULL OR isDismissed = 0) ORDER BY createdAt DESC LIMIT ${safeLimit}`,
      [userId]
    );
    return rows.map(mapRow);
  },

  async clearAllForUser(userId) {
    if (!userId) return false;
    await query(
      `UPDATE notifications SET isDismissed = 1, isRead = 1, readAt = COALESCE(readAt, NOW()) WHERE userId = ? AND (isDismissed IS NULL OR isDismissed = 0)`,
      [userId]
    );
    emitToUser(userId, 'notification:cleared_all', {});
    return true;
  },

  async markAsRead(userId, idOrKey) {
    if (!userId || !idOrKey) return false;
    await query(
      `UPDATE notifications SET isRead = 1, readAt = NOW() WHERE userId = ? AND (id = ? OR notifKey = ?)`,
      [userId, idOrKey, idOrKey]
    );
    emitToUser(userId, 'notification:read', { id: idOrKey });
    return true;
  },

  async markAllAsRead(userId) {
    if (!userId) return false;
    await query(
      `UPDATE notifications SET isRead = 1, readAt = NOW() WHERE userId = ? AND isRead = 0`,
      [userId]
    );
    emitToUser(userId, 'notification:read_all', {});
    return true;
  },

  async resetRead(userId) {
    if (!userId) return false;
    await query(
      `UPDATE notifications SET isRead = 0, readAt = NULL WHERE userId = ?`,
      [userId]
    );
    return true;
  },

  async syncForUser(user) {
    if (!user || !user.id) return [];
    const userId = user.id;
    const roleLower = String(user.role || '').toLowerCase().trim();
    const titleLower = String(user.title || user.designation || '').toLowerCase().trim();
    const isOpsOrAdmin = roleLower === 'admin' || roleLower === 'ops' || roleLower === 'operations';
    const isAdminOrManager = roleLower === 'admin' || roleLower === 'manager';
    const isStrictAdmin =
      roleLower === 'admin' ||
      roleLower.includes('admin') ||
      roleLower === 'md' ||
      roleLower.includes('managing director') ||
      titleLower.includes('admin') ||
      titleLower.includes('managing director') ||
      titleLower === 'md';

    const todayIso = getISTDateISO();
    const todayFormatted = getISTDateDDMMYYYY();

    const insertQuiet = (payload) => this.upsertForUser(userId, payload, { emit: false, ignoreIfExists: true });

    try {
      // 1. Admin / Ops: New Bank Logins (latest 30)
      if (isOpsOrAdmin) {
        const recentLogins = await query(
          `SELECT * FROM bank_logins WHERE createdAt IS NOT NULL ORDER BY createdAt DESC LIMIT 30`
        ).catch(() => []);
        for (const b of recentLogins) {
          const cleanMob = String(b.mobile || '').replace(/\D/g, '').slice(-10);
          const qp = new URLSearchParams();
          if (b.customerId) qp.set('customerId', b.customerId);
          if (cleanMob) qp.set('mobile', cleanMob);
          const targetLink = `/customers${qp.toString() ? `?${qp.toString()}` : ''}`;
          const amountText = b.loanAmount
            ? ` • ₹${Number(String(b.loanAmount).replace(/[^\d.]/g, '') || 0).toLocaleString('en-IN')}`
            : '';
          const creatorText = b.createdByName
            ? ` • Created by ${b.createdByName}${b.createdBy ? ` (${b.createdBy})` : ''}`
            : '';
          await insertQuiet({
            notifKey: `notif-new-login-${b.id}`,
            type: 'new_login',
            category: 'New Login',
            title: `New Login Created: ${b.customerName || 'Customer'}`,
            message: `${b.bankName || 'Bank'} (${b.loanType || 'Loan'}${amountText})${creatorText} — Click to view in Customer menu`,
            link: targetLink,
            customerId: b.customerId || '',
            priority: 'high',
            entityType: 'bank_login',
            entityId: b.id,
            createdAt: b.createdAt || b.loginDate || todayIso
          });
        }

        const outcomeLogins = await query(
          `SELECT * FROM bank_logins WHERE status IN ('Disbursed', 'Rejected') ORDER BY COALESCE(updatedAt, createdAt) DESC LIMIT 15`
        ).catch(() => []);
        for (const b of outcomeLogins) {
          const isDisbursed = b.status === 'Disbursed';
          const cleanMob = String(b.mobile || '').replace(/\D/g, '').slice(-10);
          const qp = new URLSearchParams();
          if (b.customerId) qp.set('customerId', b.customerId);
          if (cleanMob) qp.set('mobile', cleanMob);
          const customerLink = `/customers${qp.toString() ? `?${qp.toString()}` : ''}`;
          const amountText = b.loanAmount
            ? ` • ₹${Number(String(b.loanAmount).replace(/[^\d.]/g, '') || 0).toLocaleString('en-IN')}`
            : '';
          await insertQuiet({
            notifKey: `notif-admin-bank-status-${b.id}-${b.status}`,
            type: isDisbursed ? 'status' : 'alert',
            category: 'Bank File',
            title: `Customer ${b.status}: ${b.customerName || 'Customer'}`,
            message: `${b.bankName || 'Bank'} (${b.loanType || 'Loan'}${amountText}) marked ${b.status}${!isDisbursed && b.rejectionRemarks ? ` — Reason: ${b.rejectionRemarks}` : ''}`,
            link: customerLink,
            customerId: b.customerId || '',
            priority: isDisbursed ? 'medium' : 'high',
            entityType: 'bank_login',
            entityId: b.id,
            createdAt: b.updatedAt || b.createdAt || b.loginDate || todayIso
          });
        }

        // Daily alert for Admin & Ops: Customers with 0 uploaded documents (minimum 1 required)
        const missingDocCustomers = await query(
          `SELECT c.id, c.customerId, c.name, c.mobile, c.createdAt
           FROM customers c
           LEFT JOIN customer_documents d ON (d.customerId = c.customerId OR d.customerId = c.id)
           WHERE c.isCustomer = 1
           GROUP BY c.id, c.customerId, c.name, c.mobile, c.createdAt
           HAVING COUNT(d.id) = 0
           ORDER BY c.createdAt DESC
           LIMIT 50`
        ).catch(() => []);

        const missingIdsSet = new Set();
        for (const c of missingDocCustomers) {
          const custKeyId = c.customerId || c.id;
          if (!custKeyId) continue;
          missingIdsSet.add(custKeyId);
          const cleanMob = String(c.mobile || '').replace(/\D/g, '').slice(-10);
          const qp = new URLSearchParams();
          qp.set('customerId', custKeyId);
          if (cleanMob) qp.set('mobile', cleanMob);
          await insertQuiet({
            notifKey: `notif-missing-docs-${custKeyId}-${todayIso}`,
            type: 'alert',
            category: 'Missing Documents',
            title: `Document Upload Required: ${c.name || custKeyId}`,
            message: `Customer ${custKeyId} (${c.mobile || 'No mobile'}) has 0 documents uploaded. Minimum 1 document is required.`,
            link: `/customers?${qp.toString()}`,
            customerId: custKeyId,
            priority: 'high',
            entityType: 'missing_docs',
            entityId: custKeyId,
            createdAt: new Date()
          });
        }

        // Clean up resolved missing-doc notifications for customers that now have >= 1 document
        const existingMissingRows = await query(
          `SELECT id, notifKey, entityId FROM notifications WHERE userId = ? AND entityType = 'missing_docs'`,
          [userId]
        ).catch(() => []);
        for (const row of existingMissingRows) {
          const isOldDay = row.notifKey && !String(row.notifKey).endsWith(`-${todayIso}`);
          if (isOldDay || (row.entityId && !missingIdsSet.has(row.entityId))) {
            await query(`DELETE FROM notifications WHERE id = ?`, [row.id]).catch(() => {});
          }
        }
      }

      // 2. Admin / Manager: Pending & Recent Leave / Regularization / Advance / Resignation / Performance
      if (isAdminOrManager) {
        const pendingLeaves = await query(`SELECT * FROM leaves WHERE status = 'Pending Approval' ORDER BY createdAt DESC LIMIT 30`).catch(() => []);
        for (const l of pendingLeaves) {
          await insertQuiet({
            notifKey: `notif-leave-${l.id}`,
            type: 'approval',
            category: 'Leave Approval',
            title: `Leave Application: ${l.employeeName}`,
            message: `${l.leaveType} (${l.startDate ? (l.endDate && l.endDate !== l.startDate ? `${formatDateDDMMYYYY(l.startDate)} to ${formatDateDDMMYYYY(l.endDate)}` : formatDateDDMMYYYY(l.startDate)) : (l.duration || 'requested date')}) - ${l.reason || 'Pending review'}`,
            link: '/approve-leaves',
            priority: 'medium',
            entityType: 'leave',
            entityId: l.id,
            createdAt: l.requestedAt || l.createdAt || l.appliedOn || todayIso
          });
        }

        const recentLeaveDecisions = await query(
          `SELECT * FROM leaves WHERE status IN ('Approved', 'Rejected') ORDER BY COALESCE(actionedAt, updatedAt, createdAt) DESC LIMIT 10`
        ).catch(() => []);
        for (const l of recentLeaveDecisions) {
          if (l.actionedBy && (String(l.actionedBy).trim().toLowerCase() === String(userId).trim().toLowerCase() || (user.name && String(l.actionedBy).trim().toLowerCase() === String(user.name).trim().toLowerCase()))) {
            continue;
          }
          const isAppr = l.status === 'Approved';
          const durationText = l.startDate === l.endDate || !l.endDate
            ? (l.startDate ? formatDateDDMMYYYY(l.startDate) : l.duration || 'requested date')
            : `${formatDateDDMMYYYY(l.startDate)} to ${formatDateDDMMYYYY(l.endDate)}`;
          await insertQuiet({
            notifKey: `notif-admin-leave-${l.id}`,
            type: isAppr ? 'status' : 'alert',
            category: 'Leave Approval',
            title: isAppr ? `Leave Approved: ${l.employeeName}` : `Leave Rejected: ${l.employeeName}`,
            message: `${l.leaveType} (${durationText}) • ${isAppr ? 'Approved' : 'Rejected'} by ${l.actionedBy || 'Admin'}${l.actionRemarks ? ` — "${l.actionRemarks}"` : ''}`,
            link: '/approve-leaves',
            priority: isAppr ? 'medium' : 'high',
            entityType: 'leave',
            entityId: l.id,
            createdAt: l.actionedAt || l.updatedAt || l.createdAt || todayIso
          });
        }

        const pendingRegs = await query(`SELECT * FROM attendance_regularizations WHERE status = 'Pending Approval' ORDER BY createdAt DESC LIMIT 30`).catch(() => []);
        for (const r of pendingRegs) {
          await insertQuiet({
            notifKey: `notif-reg-${r.id}`,
            type: 'approval',
            category: 'Attendance Regularization',
            title: `Regularization Request: ${r.employeeName}`,
            message: `${r.formattedDate || r.missedDate} • ${r.reason}${r.remarks ? ` — "${r.remarks}"` : ''}`,
            link: '/approve-leaves',
            priority: 'high',
            entityType: 'regularization',
            entityId: r.id,
            createdAt: r.requestedAt || r.createdAt || todayIso
          });
        }

        const recentRegDecisions = await query(
          `SELECT * FROM attendance_regularizations WHERE status IN ('Approved', 'Rejected') ORDER BY COALESCE(actionedAt, updatedAt, createdAt) DESC LIMIT 10`
        ).catch(() => []);
        for (const r of recentRegDecisions) {
          if (r.actionedBy && (String(r.actionedBy).trim().toLowerCase() === String(userId).trim().toLowerCase() || (user.name && String(r.actionedBy).trim().toLowerCase() === String(user.name).trim().toLowerCase()))) {
            continue;
          }
          const isAppr = r.status === 'Approved';
          await insertQuiet({
            notifKey: `notif-admin-reg-${r.id}`,
            type: isAppr ? 'status' : 'alert',
            category: 'Attendance Regularization',
            title: isAppr ? `Regularization Approved: ${r.employeeName}` : `Regularization Rejected: ${r.employeeName}`,
            message: `${r.formattedDate || r.missedDate} (${r.reason}) • Marked ${isAppr ? 'Present' : 'Rejected'} by ${r.actionedBy || 'Admin'}${r.actionRemarks ? ` — "${r.actionRemarks}"` : ''}`,
            link: '/approve-leaves',
            priority: isAppr ? 'medium' : 'high',
            entityType: 'regularization',
            entityId: r.id,
            createdAt: r.actionedAt || r.updatedAt || r.createdAt || todayIso
          });
        }

        const pendingAdvs = await query(`SELECT * FROM advance_amounts WHERE status = 'Pending Approval' ORDER BY createdAt DESC LIMIT 20`).catch(() => []);
        for (const a of pendingAdvs) {
          await insertQuiet({
            notifKey: `notif-adv-${a.id}`,
            type: 'approval',
            category: 'Advance Request',
            title: `Advance Request: ${a.employeeName}`,
            message: `₹${Number(a.requestedAmount || 0).toLocaleString('en-IN')} - ${a.reason || 'Pending'}`,
            link: '/advance-requests',
            priority: 'medium',
            entityType: 'advance',
            entityId: a.id,
            createdAt: a.createdAt || a.requestDate || todayIso
          });
        }

        const pendingRes = await query(`SELECT * FROM resignations WHERE status = 'Pending Approval' ORDER BY createdAt DESC LIMIT 20`).catch(() => []);
        for (const r of pendingRes) {
          await insertQuiet({
            notifKey: `notif-res-${r.id}`,
            type: 'approval',
            category: 'Resignation',
            title: `Resignation Notice: ${r.employeeName}`,
            message: `${r.department || 'Operations'} - ${r.reason || 'Notice submitted'}`,
            link: '/resignation',
            priority: 'high',
            entityType: 'resignation',
            entityId: r.id,
            createdAt: r.createdAt || r.resignationDate || todayIso
          });
        }

        const pendingCases = await query(`SELECT * FROM performance_cases WHERE status = 'Pending Approval' ORDER BY createdAt DESC LIMIT 20`).catch(() => []);
        for (const p of pendingCases) {
          await insertQuiet({
            notifKey: `notif-case-${p.id}`,
            type: 'approval',
            category: 'Case Approval',
            title: `Case Approval: ${p.customerName}`,
            message: `₹${Number(p.caseAmount || 0).toLocaleString('en-IN')} submitted by ${p.submittedByName || p.employeeName || 'RM'}`,
            link: '/dashboard',
            priority: 'medium',
            entityType: 'performance',
            entityId: p.id,
            createdAt: p.createdAt || p.caseDate || todayIso
          });
        }

        // Remove stale pending-approval notifications whose underlying records were already resolved or deleted
        await query(
          `DELETE FROM notifications
           WHERE userId = ? AND (
             (entityType = 'leave' AND notifKey LIKE 'notif-leave-%' AND notifKey NOT LIKE 'notif-leave-status-%' AND entityId NOT IN (SELECT id FROM leaves WHERE status = 'Pending Approval'))
             OR (entityType = 'regularization' AND notifKey LIKE 'notif-reg-%' AND notifKey NOT LIKE 'notif-reg-status-%' AND entityId NOT IN (SELECT id FROM attendance_regularizations WHERE status = 'Pending Approval'))
             OR (entityType = 'advance' AND notifKey LIKE 'notif-adv-%' AND notifKey NOT LIKE 'notif-adv-stat-%' AND notifKey NOT LIKE 'notif-adv-paid%' AND notifKey NOT LIKE 'notif-adv-payout-%' AND entityId NOT IN (SELECT id FROM advance_amounts WHERE status = 'Pending Approval'))
             OR (entityType = 'resignation' AND notifKey LIKE 'notif-res-%' AND notifKey NOT LIKE 'notif-res-stat-%' AND entityId NOT IN (SELECT id FROM resignations WHERE status = 'Pending Approval'))
             OR (entityType = 'performance' AND notifKey LIKE 'notif-case-%' AND notifKey NOT LIKE 'notif-case-appr-%' AND notifKey NOT LIKE 'notif-case-rej-%' AND entityId NOT IN (SELECT id FROM performance_cases WHERE status = 'Pending Approval'))
           )`,
          [userId]
        ).catch(() => {});
      }

      if (roleLower === 'ops' || roleLower === 'operations') {
        const payoutAdvs = await query(
          `SELECT * FROM advance_amounts WHERE status = 'Approved' AND (paymentStatus IS NULL OR paymentStatus != 'Paid') ORDER BY createdAt DESC LIMIT 20`
        ).catch(() => []);
        for (const a of payoutAdvs) {
          const amt = Number(a.approvedAmount ?? a.requestedAmount ?? 0);
          await insertQuiet({
            notifKey: `notif-adv-payout-${a.id}`,
            type: 'approval',
            category: 'Advance Request',
            title: `Advance Payout Required: ${a.employeeName}`,
            message: `₹${amt.toLocaleString('en-IN')} (${a.approvalType || 'Full'}) approved — Record payment mode (Online / UPI / Bank Transfer / Cash).`,
            link: '/advance',
            priority: 'high',
            entityType: 'advance_payout',
            entityId: a.id,
            createdAt: a.actionedAt || a.createdAt || todayIso
          });
        }
      }

      // 3. Personal Status Updates for Current User
      const myLeaves = await query(
        `SELECT * FROM leaves WHERE employeeId = ? AND status IN ('Approved', 'Rejected') ORDER BY COALESCE(actionedAt, updatedAt, createdAt) DESC LIMIT 20`,
        [userId]
      ).catch(() => []);
      for (const l of myLeaves) {
        const isAppr = l.status === 'Approved';
        const durationText = l.startDate === l.endDate || !l.endDate
          ? (l.startDate ? formatDateDDMMYYYY(l.startDate) : l.duration || 'requested date')
          : `${formatDateDDMMYYYY(l.startDate)} to ${formatDateDDMMYYYY(l.endDate)}`;
        await insertQuiet({
          notifKey: `notif-leave-status-${l.id}`,
          type: isAppr ? 'status' : 'alert',
          category: 'Leave Application',
          title: isAppr ? 'Leave Application Approved' : 'Leave Application Rejected',
          message: isAppr
            ? `Your leave request for ${durationText} has been APPROVED by ${l.actionedBy || 'Admin'}.${l.actionRemarks ? ` Remarks: "${l.actionRemarks}"` : ''}`
            : `Your leave request for ${durationText} was REJECTED by ${l.actionedBy || 'Admin'}. Reason: ${l.actionRemarks || 'Declined'}`,
          link: '/attendance',
          priority: isAppr ? 'medium' : 'high',
          entityType: 'leave',
          entityId: l.id,
          createdAt: l.actionedAt || l.updatedAt || l.createdAt || todayIso
        });
      }

      const myRegs = await query(
        `SELECT * FROM attendance_regularizations WHERE employeeId = ? AND status IN ('Approved', 'Rejected') ORDER BY COALESCE(actionedAt, updatedAt, createdAt) DESC LIMIT 20`,
        [userId]
      ).catch(() => []);
      for (const r of myRegs) {
        const isAppr = r.status === 'Approved';
        const displayDate = r.formattedDate || (r.missedDate ? formatDateDDMMYYYY(r.missedDate) : 'missed date');
        await insertQuiet({
          notifKey: `notif-reg-status-${r.id}`,
          type: isAppr ? 'status' : 'alert',
          category: 'Attendance Regularization',
          title: isAppr ? 'Attendance Regularized & Marked Present!' : 'Regularization Request Rejected',
          message: isAppr
            ? `Your missed punch for ${displayDate} (${r.reason}) was approved by ${r.actionedBy || 'Admin'}. You are marked Present!`
            : `Your regularization request for ${displayDate} was rejected by ${r.actionedBy || 'Admin'}. Remarks: ${r.actionRemarks || 'Declined'}`,
          link: '/attendance',
          priority: isAppr ? 'medium' : 'high',
          entityType: 'regularization',
          entityId: r.id,
          createdAt: r.actionedAt || r.updatedAt || r.createdAt || todayIso
        });
      }

      const myAdvs = await query(
        `SELECT * FROM advance_amounts WHERE employeeId = ? AND status IN ('Approved', 'Rejected') ORDER BY createdAt DESC LIMIT 15`,
        [userId]
      ).catch(() => []);
      for (const a of myAdvs) {
        const isAppr = a.status === 'Approved';
        const displayAmt = Number(
          a.approvedAmount !== null && a.approvedAmount !== undefined && a.approvedAmount !== ''
            ? a.approvedAmount
            : (a.requestedAmount || 0)
        );
        await insertQuiet({
          notifKey: `notif-adv-stat-${a.id}`,
          type: isAppr ? 'status' : 'alert',
          category: 'Advance Request',
          title: isAppr
            ? `Advance Request Approved: ₹${displayAmt.toLocaleString('en-IN')}`
            : 'Advance Request Rejected',
          message: isAppr
            ? `Your advance request for ₹${displayAmt.toLocaleString('en-IN')} has been approved!`
            : `Your advance request was rejected.${a.actionRemarks ? ` Remarks: ${a.actionRemarks}` : ''}`,
          link: '/advance',
          priority: isAppr ? 'medium' : 'high',
          entityType: 'advance',
          entityId: a.id,
          createdAt: a.actionedAt || a.updatedAt || a.createdAt || todayIso
        });
      }

      const myRes = await query(
        `SELECT * FROM resignations WHERE employeeId = ? AND status IN ('Approved', 'Rejected') ORDER BY createdAt DESC LIMIT 10`,
        [userId]
      ).catch(() => []);
      for (const r of myRes) {
        const isAppr = r.status === 'Approved';
        await insertQuiet({
          notifKey: `notif-res-stat-${r.id}`,
          type: isAppr ? 'status' : 'alert',
          category: 'Resignation',
          title: isAppr ? 'Resignation Notice Accepted' : 'Resignation Notice Declined',
          message: isAppr
            ? `Your resignation notice submitted on ${r.resignationDate || 'recent date'} has been accepted.`
            : `Your resignation notice was declined.${r.actionRemarks ? ` Remarks: ${r.actionRemarks}` : ''}`,
          link: '/resignation',
          priority: isAppr ? 'medium' : 'high',
          entityType: 'resignation',
          entityId: r.id,
          createdAt: r.actionedAt || r.updatedAt || r.createdAt || todayIso
        });
      }

      const myCases = await query(
        `SELECT * FROM performance_cases WHERE employeeId = ? AND status = 'Approved' ORDER BY createdAt DESC LIMIT 10`,
        [userId]
      ).catch(() => []);
      for (const p of myCases) {
        await insertQuiet({
          notifKey: `notif-case-appr-${p.id}`,
          type: 'status',
          category: 'Performance',
          title: `Case Approved: ${p.customerName}`,
          message: `Your proposal for ₹${Number(p.caseAmount || 0).toLocaleString('en-IN')} was approved!`,
          link: '/dashboard',
          priority: 'low',
          entityType: 'performance',
          entityId: p.id,
          createdAt: p.approvalDate || p.createdAt || todayIso
        });
      }

      // 4. Assigned Leads & Doc Collection for Current User
      const myLeads = await query(
        `SELECT * FROM assign_leads WHERE (assignedToId = ? OR docCollectionAssigneeId = ?) ORDER BY createdAt DESC LIMIT 25`,
        [userId, userId]
      ).catch(() => []);
      for (const l of myLeads) {
        if (
          l.assignmentType === 'collect_docs' &&
          (l.docCollectionAssigneeId === userId || l.assignedToId === userId) &&
          l.docCollectionAssignedById !== userId &&
          !['Documents Collected', 'Not Collected'].includes(l.docCollectionStatus)
        ) {
          await insertQuiet({
            notifKey: `notif-assign-doc-${l.id}`,
            type: 'lead_assign',
            category: 'Assign Lead',
            title: `Collect Documents Only: ${l.customerName}`,
            message: `${l.mobile} • From ${l.docCollectionAssignedByName || l.assignedByName || 'RM'}${l.docCollectionNote ? ` (${l.docCollectionNote})` : ''}`,
            link: (roleLower === 'ops' || roleLower === 'operations') ? '/customers' : '/assigned-leads',
            priority: 'high',
            entityType: 'lead',
            entityId: l.id,
            createdAt: l.docCollectionAssignedAt || l.assignedAt || l.createdAt || todayIso
          });
        } else if (
          l.assignmentType === 'transfer_case' &&
          l.assignedToId === userId &&
          (l.assignedById || l.assignedBy) !== userId &&
          l.status !== 'Converted to Login'
        ) {
          await insertQuiet({
            notifKey: `notif-assign-case-${l.id}`,
            type: 'lead_assign',
            category: 'Assign Lead',
            title: `Assigned Lead: ${l.customerName}`,
            message: `${l.mobile} • Assigned by ${l.assignedByName || l.originalRmName || 'RM'} — Copy number & add Bank Login`,
            link: (roleLower === 'ops' || roleLower === 'operations') ? '/customers' : '/assigned-leads',
            priority: 'high',
            entityType: 'lead',
            entityId: l.id,
            createdAt: l.assignedAt || l.createdAt || todayIso
          });
        }
      }

      // 5. Company Holidays (All Users — upcoming/today only; remove passed holiday notifications)
      const holidays = await query(`SELECT * FROM holidays ORDER BY createdAt DESC LIMIT 15`).catch(() => []);
      for (const h of holidays) {
        if (h.date && h.date < todayIso) {
          await query(`DELETE FROM notifications WHERE userId = ? AND notifKey = ?`, [userId, `notif-holiday-${h.id}`]).catch(() => {});
          continue;
        }
        const holidayCreator = h.createdBy || h.declaredBy || 'Admin';
        const holidayNotes = h.description || h.notes || '';
        await insertQuiet({
          notifKey: `notif-holiday-${h.id}`,
          type: 'holiday',
          category: 'Company Holiday',
          title: `Official Holiday Declared: ${h.name}`,
          message: `${formatDateDDMMYYYY(h.date)} (${h.type}) • Declared by ${holidayCreator}${holidayNotes ? ` — ${holidayNotes}` : ''} • Office closed`,
          link: '/attendance',
          priority: 'high',
          entityType: 'holiday',
          entityId: h.id,
          createdAt: h.createdAt || h.date || todayIso
        });
      }

      // 6. Daily Punch-in Reminder (Employees only, non-Sunday, non-Holiday, not punched today)
      if (!isStrictAdmin && !isISTSunday()) {
        const isHolidayToday = holidays.some(h => h.date === todayIso);
        if (!isHolidayToday) {
          const punchedToday = await query(
            `SELECT id FROM attendance WHERE employeeId = ? AND (date = ? OR date = ?) LIMIT 1`,
            [userId, todayFormatted, todayIso]
          ).catch(() => []);
          if (punchedToday.length === 0) {
            await insertQuiet({
              notifKey: `notif-att-${todayFormatted}`,
              type: 'attendance',
              category: 'Attendance',
              title: 'Daily Punch In Required',
              message: 'You have not registered attendance in-punch for today.',
              link: '/attendance',
              priority: 'medium',
              entityType: 'attendance',
              entityId: todayFormatted,
              createdAt: new Date()
            });
          } else {
            await query(`DELETE FROM notifications WHERE userId = ? AND notifKey = ?`, [userId, `notif-att-${todayFormatted}`]).catch(() => {});
          }
        }
      }
    } catch (syncErr) {
      console.warn('[Notification Sync Warning]', syncErr.message);
    }

    return this.getForUser(userId);
  }
};

notificationModel.formatDateDDMMYYYY = formatDateDDMMYYYY;

module.exports = notificationModel;
