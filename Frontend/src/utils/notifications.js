import { formatDateDDMMYYYY, formatDateTime, getISTDateISO, getISTDateDDMMYYYY, isISTSunday } from './formatters';

const hasTimeComponent = (val) => {
  if (typeof val === 'number' && Number.isFinite(val)) return true;
  const s = String(val || '').trim();
  return /[T ]\d{2}:\d{2}/.test(s);
};

const formatNotifDateTime = (tsVal, fallback = '') => {
  if (!tsVal) return fallback;
  if (hasTimeComponent(tsVal)) {
    const raw = String(tsVal).trim();
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw) ? raw.replace(/\s+/, 'T') : raw;
    const formatted = formatDateTime(normalized);
    if (formatted && formatted !== '-') return formatted;
  }
  const ddmmyyyy = formatDateDDMMYYYY(tsVal);
  return ddmmyyyy && ddmmyyyy !== '-' ? ddmmyyyy : fallback;
};

const parseNotifTimestamp = (val) => {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const raw = String(val).trim().replace(/^Due:\s*/i, '');
  if (!raw || /^(recent|pending|approved|new lead|action needed|action required|follow-up due|2-day due)$/i.test(raw)) {
    return 0;
  }
  // DD-MM-YYYY
  const ddmmyyyy = raw.match(/^(\d{2})-(\d{2})-(\d{4})(?:\s+(.*))?$/);
  if (ddmmyyyy) {
    const isoLike = `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}${ddmmyyyy[4] ? `T${ddmmyyyy[4]}` : 'T00:00:00'}`;
    const parsed = Date.parse(isoLike);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  // YYYY-MM-DD (without time -> treat as start of day)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const parsed = Date.parse(`${raw}T00:00:00`);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  // MySQL DATETIME "YYYY-MM-DD HH:MM:SS"
  const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(raw) ? raw.replace(/\s+/, 'T') : raw;
  const parsed = Date.parse(normalized);
  return Number.isNaN(parsed) ? 0 : parsed;
};

export const getSystemNotifications = ({
  currentUser,
  customers = [],
  bankLogins = [],
  leads = [],
  leaves = [],
  advanceAmounts = [],
  resignations = [],
  performanceCases = [],
  attendance = [],
  holidays = [],
  regularizations = [],
  dbNotifications = [],
  liveNotifications = [],
  isAttendanceLoaded = true
}) => {
  if (!currentUser) return [];

  const notifications = [];
  const seenKeys = new Set();

  // Helper to detect stale pending/lead notifications whose underlying entity is already resolved in loaded state
  const pendingRules = [
    { prefix: 'notif-leave-', excludes: ['notif-leave-status-'], list: leaves },
    { prefix: 'notif-reg-', excludes: ['notif-reg-status-'], list: regularizations },
    { prefix: 'notif-adv-', excludes: ['notif-adv-stat-', 'notif-adv-paid', 'notif-adv-payout-'], list: advanceAmounts },
    { prefix: 'notif-case-', excludes: ['notif-case-appr-', 'notif-case-rej-'], list: performanceCases },
    { prefix: 'notif-res-', excludes: ['notif-res-stat-'], list: resignations }
  ];

  const isStaleEntityNotification = (notifIdOrKey) => {
    const key = String(notifIdOrKey || '');
    if (!key) return false;
    for (const rule of pendingRules) {
      if (key.startsWith(rule.prefix) && !rule.excludes.some(ex => key.startsWith(ex))) {
        const entityId = key.slice(rule.prefix.length);
        return (rule.list || []).some(item => String(item.id) === entityId && item.status !== 'Pending Approval');
      }
    }
    if (key.startsWith('notif-assign-doc-')) {
      const entityId = key.slice('notif-assign-doc-'.length);
      return (leads || []).some(item => String(item.id) === entityId && ['Documents Collected', 'Not Collected'].includes(item.docCollectionStatus));
    }
    if (key.startsWith('notif-assign-case-')) {
      const entityId = key.slice('notif-assign-case-'.length);
      return (leads || []).some(item => String(item.id) === entityId && item.status === 'Converted to Login');
    }
    return false;
  };

  // 0a. Hydrate per-user DB-persisted notifications first (authoritative isRead, isDismissed & createdAt)
  (dbNotifications || []).forEach((n) => {
    if (!n || !n.title) return;
    const key = String(n.notifKey || n.id || '');
    if (isStaleEntityNotification(key)) return;
    if (key && seenKeys.has(key)) return;
    if (key) seenKeys.add(key);
    notifications.push({
      ...n,
      time: n.time || (n.createdAt ? formatNotifDateTime(n.createdAt, 'Recent') : 'Recent')
    });
  });

  const todayIso = getISTDateISO();
  const todayFormatted = getISTDateDDMMYYYY();
  const roleLower = String(currentUser.role || '').toLowerCase();

  // 1. Telecalling Reminders (Client-derived; excluded for Admin, Ops & Sales Manager who do not have /telecalling access)
  const isExcludedFromTelecallingNotif = ['admin', 'ops', 'operations', 'sales manager'].includes(roleLower) || roleLower.includes('admin');
  const myReminders = isExcludedFromTelecallingNotif ? [] : customers.filter(c => {
    if (c.callingStatus !== 'Reminder') return false;
    if (currentUser.role === 'RM') {
      return c.assignedTo === currentUser.id || c.actionedBy === currentUser.id;
    }
    if (currentUser.role === 'Sales Manager') {
      return (
        c.submittedBy === currentUser.id ||
        c.referenceFrom?.includes(currentUser.name) ||
        c.assignedTo === currentUser.id
      );
    }
    return true;
  });

  myReminders.forEach(c => {
    notifications.push({
      id: `notif-reminder-${c.id}`,
      type: 'reminder',
      category: 'Telecalling',
      title: `Call Reminder: ${c.name}`,
      message: c.reminderRemark || `Follow-up scheduled with ${c.business || 'client'}`,
      time: c.reminderDate ? `Due: ${formatDateDDMMYYYY(c.reminderDate)}` : 'Follow-up Due',
      link: '/telecalling',
      priority: 'high',
      createdAt: c.reminderDate || c.lastCallDate || todayIso
    });
  });

  // 2. Bank Logins Due for 2-Day Routine Update (Client-derived from always-hydrated bankLogins)
  const dueBankLogins = bankLogins.filter(b => {
    if (b.status !== 'In Progress') return false;
    const isDue = !b.nextFollowUpDate || b.nextFollowUpDate <= todayIso;
    if (!isDue) return false;
    if (['RM', 'Sales Manager'].includes(currentUser.role)) {
      const myNameLower = (currentUser.name || '').trim().toLowerCase();
      const matchId =
        (b.assignedRMId && b.assignedRMId === currentUser.id) ||
        (b.createdBy && b.createdBy === currentUser.id) ||
        (b.submittedBy && b.submittedBy === currentUser.id);
      const matchName = Boolean(
        myNameLower &&
          ((b.assignedRMName && b.assignedRMName.trim().toLowerCase() === myNameLower) ||
            (b.createdByName && b.createdByName.trim().toLowerCase() === myNameLower) ||
            (b.submittedByName && b.submittedByName.trim().toLowerCase() === myNameLower))
      );
      return matchId || matchName;
    }
    return true;
  });

  dueBankLogins.forEach(b => {
    const cleanMob = String(b.mobile || '').replace(/\D/g, '').slice(-10);
    const queryParams = new URLSearchParams();
    if (b.customerId) queryParams.set('customerId', b.customerId);
    if (cleanMob) queryParams.set('mobile', cleanMob);
    const adminCustomerLink = `/customers${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;

    const cycleKey = String(b.nextFollowUpDate || b.lastUpdateDate || todayIso).slice(0, 10);
    notifications.push({
      id: `notif-bank-${b.id}-${cycleKey}`,
      type: 'bank_login',
      category: 'Bank File',
      title: `2-Day Update Due: ${b.customerName}`,
      message: `${b.bankName} - ₹${b.loanAmount?.toLocaleString?.('en-IN') || b.loanAmount} (${b.loanType})`,
      time: b.nextFollowUpDate ? `Due: ${formatDateDDMMYYYY(b.nextFollowUpDate)}` : '2-Day Due',
      link: roleLower === 'admin' ? adminCustomerLink : '/bank-logins',
      customerId: b.customerId || '',
      mobile: cleanMob,
      priority: 'high',
      createdAt: b.nextFollowUpDate || b.loginDate || todayIso
    });
  });

  // 3. Attendance Context (used to auto-hide Daily Punch-In Required notification once punched or on non-working days)
  const userRole = String(currentUser.role || '').toLowerCase().trim();
  const userTitle = String(currentUser.title || currentUser.designation || '').toLowerCase().trim();
  const isAdmin =
    userRole === 'admin' ||
    userRole.includes('admin') ||
    userRole === 'md' ||
    userRole.includes('managing director') ||
    userTitle.includes('admin') ||
    userTitle.includes('managing director') ||
    userTitle === 'md';
  const isSunday = isISTSunday();
  const isDeclaredHoliday = (holidays || []).some(h => h.date === todayIso);
  const userTodayPunched = (attendance || []).some(
    a => (a.employeeId === currentUser.id || a.employeeId === currentUser.employeeId) && formatDateDDMMYYYY(a.date) === todayFormatted
  );

  // 4. Merge instant Socket.IO liveNotifications (deduplicating against DB notifications)
  (liveNotifications || []).forEach(live => {
    if (!live || !live.title) return;
    const liveKey = String(live.notifKey || live.id || '');
    if (isStaleEntityNotification(liveKey)) return;

    const existsInDerived = notifications.some(
      n =>
        n.id === live.id ||
        (liveKey && (n.notifKey === liveKey || n.id === liveKey)) ||
        (n.title && live.title && n.title.toLowerCase() === live.title.toLowerCase())
    );
    if (!existsInDerived) {
      notifications.unshift({
        ...live,
        createdAt: live.createdAt || live.timestamp || new Date().toISOString()
      });
    }
  });

  let dismissedIds = new Set();
  try {
    const savedDismissed = localStorage.getItem(`rajalakshmy_dismissed_notifications_${currentUser?.id}`);
    if (savedDismissed) dismissedIds = new Set(JSON.parse(savedDismissed));
  } catch {}

  const deduped = [];
  const dedupedKeys = new Set();
  for (const n of notifications) {
    if (!n) continue;
    const k = String(n.notifKey || n.id || '');
    // Skip client-only notifications cleared via Clear All
    if (!n.createdAt || (!n.userId && (dismissedIds.has(n.id) || (k && dismissedIds.has(k))))) {
      if (dismissedIds.has(n.id) || (k && dismissedIds.has(k))) continue;
    }
    // Hide Daily Punch In Required once user has punched in today (or on Admin / Sunday / Holiday)
    if (
      k.startsWith('notif-att-') &&
      (userTodayPunched || isAdmin || isSunday || isDeclaredHoliday)
    ) {
      continue;
    }
    // Hide Missing Documents alert immediately if customer now has >= 1 document in state
    if (k.startsWith('notif-missing-docs-') && n.customerId) {
      const custObj = (customers || []).find(c => c.customerId === n.customerId || c.id === n.customerId);
      if (custObj && Array.isArray(custObj.documents) && custObj.documents.length > 0) {
        continue;
      }
    }
    // Prefer DB-backed entries (which appear earlier in notifications) over fallback derived duplicates
    if (k && dedupedKeys.has(k)) continue;
    if (k) dedupedKeys.add(k);
    deduped.push(n);
  }

  // Sort all notifications strictly newest-first (most recent on top)
  deduped.sort((a, b) => {
    const tA = parseNotifTimestamp(a.createdAt || a.timestamp || a.time);
    const tB = parseNotifTimestamp(b.createdAt || b.timestamp || b.time);
    if (tB !== tA) return tB - tA;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });

  // Ensure every notification displays date + time when timestamp is available
  return deduped.map((n) => {
    const tsSource = n.createdAt || n.timestamp;
    if (hasTimeComponent(tsSource)) {
      const formatted = formatNotifDateTime(tsSource, n.time);
      if (String(n.time || '').startsWith('Due:')) {
        const duePart = formatDateDDMMYYYY(String(n.time).replace(/^Due:\s*/i, '').trim());
        return { ...n, time: `Due: ${duePart} • ${formatted.split(' ').slice(1).join(' ')}` };
      }
      return { ...n, time: formatted };
    }
    return n;
  });
};

export const getNotificationNavLink = (item, currentUser) => {
  const rawLink = item?.link || '';
  if (!rawLink) return '';
  const roleLower = String(currentUser?.role || '').toLowerCase().trim();
  const isStrictAdmin = roleLower === 'admin' || roleLower.includes('admin');
  const isOps = roleLower === 'ops' || roleLower === 'operations';
  if (rawLink === '/performance') {
    return '/dashboard';
  }
  if (isStrictAdmin && rawLink === '/attendance') {
    return '/approve-leaves';
  }
  if ((isOps || isStrictAdmin) && rawLink === '/assigned-leads') {
    return '/ok-field-visits';
  }
  if (isStrictAdmin && rawLink === '/bank-logins') {
    const qp = new URLSearchParams();
    if (item?.customerId) qp.set('customerId', item.customerId);
    if (item?.mobile) qp.set('mobile', String(item.mobile).replace(/\D/g, '').slice(-10));
    return `/customers${qp.toString() ? `?${qp.toString()}` : ''}`;
  }
  if ((isStrictAdmin || roleLower === 'manager') && rawLink === '/advance') {
    return '/advance-requests';
  }
  return rawLink;
};

export const getNotificationNavState = (item) => {
  if (!item) return undefined;
  if (item.state) return item.state;
  const cat = String(item.category || '').toLowerCase();
  const notifId = String(item.notifKey || item.id || '').toLowerCase();
  const titleLower = String(item.title || '').toLowerCase();
  const linkLower = String(item.link || '').toLowerCase();
  if (cat.includes('leave')) {
    return { activeTab: 'leaves', activeSubTab: 'leaves' };
  }
  if (cat.includes('regularization')) {
    return { activeTab: 'leaves', activeSubTab: 'regularizations' };
  }
  if (
    cat.includes('bank routine') ||
    (cat.includes('bank file') && (notifId.startsWith('notif-2day-') || titleLower.includes('2-day')))
  ) {
    return { routineTab: 'due' };
  }
  if (
    (cat.includes('assign lead') && (notifId.startsWith('notif-doc-collected-') || linkLower.includes('/telecalling')))
  ) {
    return { activeTab: 'queue', queueFilter: 'assigned-flow' };
  }
  if (cat.includes('telecalling')) {
    return { activeTab: 'queue', queueFilter: 'reminders' };
  }
  return undefined;
};
