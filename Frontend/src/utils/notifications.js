import { formatDateDDMMYYYY, formatDateTime, formatMobileNumber, getISTDateISO, getISTDateDDMMYYYY, isISTSunday } from './formatters';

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

  // 0a. Hydrate per-user DB-persisted notifications first (authoritative isRead & createdAt)
  (dbNotifications || []).forEach((n) => {
    if (!n || !n.title) return;
    const key = String(n.notifKey || n.id || '');
    if (key && seenKeys.has(key)) return;
    if (key) seenKeys.add(key);
    notifications.push({
      ...n,
      time: n.time || (n.createdAt ? formatNotifDateTime(n.createdAt, 'Recent') : 'Recent')
    });
  });

  const pushDerived = (item) => {
    if (!item) return;
    const key = String(item.notifKey || item.id || '');
    if (key && seenKeys.has(key)) return;
    if (key) seenKeys.add(key);
    notifications.push(item);
  };
  const todayIso = getISTDateISO();
  const todayFormatted = getISTDateDDMMYYYY();
  const roleLower = String(currentUser.role || '').toLowerCase();
  const isOpsOrAdmin = roleLower === 'admin' || roleLower === 'ops' || roleLower === 'operations';

  // 0. New Bank Logins Created -> Notify OPS & Admin roles (click opens Customer menu for that customer)
  if (isOpsOrAdmin) {
    [...bankLogins]
      .filter(b => Boolean(b.createdAt))
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .forEach(b => {
        const cleanMob = String(b.mobile || '').replace(/\D/g, '').slice(-10);
        const queryParams = new URLSearchParams();
        if (b.customerId) queryParams.set('customerId', b.customerId);
        if (cleanMob) queryParams.set('mobile', cleanMob);
        const targetLink = `/customers${queryParams.toString() ? `?${queryParams.toString()}` : ''}`;

        const amountText = b.loanAmount
          ? ` • ₹${Number(String(b.loanAmount).replace(/[^\d.]/g, '') || 0).toLocaleString('en-IN')}`
          : '';
        const creatorText = b.createdByName
          ? ` • Created by ${b.createdByName}${b.createdBy ? ` (${b.createdBy})` : ''}`
          : '';

        notifications.push({
          id: `notif-new-login-${b.id}`,
          type: 'new_login',
          category: 'New Login',
          title: `New Login Created: ${b.customerName || 'Customer'}`,
          message: `${b.bankName || 'Bank'} (${b.loanType || 'Loan'}${amountText})${creatorText} — Click to view in Customer menu`,
          time: b.loginDate ? formatDateDDMMYYYY(b.loginDate) : todayFormatted,
          link: targetLink,
          customerId: b.customerId || '',
          priority: 'high',
          createdAt: b.createdAt || b.loginDate || todayIso
        });
      });
  }

  // 1. Telecalling Reminders (Excluded for Admin & Ops roles who do not have /telecalling access)
  const isExcludedFromTelecallingNotif = ['admin', 'ops', 'operations'].includes(roleLower) || roleLower.includes('admin');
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

  // 2. Bank Logins Due for 2-Day Routine Update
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

    notifications.push({
      id: `notif-bank-${b.id}`,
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

  // 2b. Assigned Leads & Document Collection Tasks for Current User
  (leads || []).forEach(l => {
    if (!currentUser?.id) return;
    const isCollectDocsAssignee =
      l.assignmentType === 'collect_docs' &&
      (l.docCollectionAssigneeId === currentUser.id || l.assignedToId === currentUser.id) &&
      l.docCollectionAssignedById !== currentUser.id &&
      !['Documents Collected', 'Not Collected'].includes(l.docCollectionStatus);

    const cleanMob = String(l.mobile || '').replace(/\D/g, '').slice(-10);
    const hasMyBankLogin = bankLogins.some(
      b =>
        ((cleanMob && String(b.mobile || '').replace(/\D/g, '').slice(-10) === cleanMob) ||
          (l.customerId && b.customerId === l.customerId)) &&
        (b.createdBy === currentUser.id || b.assignedRMId === currentUser.id)
    );

    const isCaseTransferAssignee =
      l.assignmentType === 'transfer_case' &&
      l.assignedToId === currentUser.id &&
      l.assignedBy !== currentUser.id &&
      l.status !== 'Converted to Login' &&
      !hasMyBankLogin;

    if (isCollectDocsAssignee) {
      notifications.push({
        id: `notif-assign-doc-${l.id}`,
        type: 'lead_assign',
        category: 'Assign Lead',
        title: `Collect Documents Only: ${l.customerName}`,
        message: `${formatMobileNumber(l.mobile)} • From ${l.docCollectionAssignedByName || l.assignedByName || 'RM'}${l.docCollectionNote ? ` (${l.docCollectionNote})` : ''}`,
        time: l.docCollectionAssignedAt || l.assignedAt || 'Action Needed',
        link: '/assigned-leads',
        priority: 'high',
        createdAt: l.docCollectionAssignedAt || l.assignedAt || todayIso
      });
    } else if (isCaseTransferAssignee) {
      notifications.push({
        id: `notif-assign-case-${l.id}`,
        type: 'lead_assign',
        category: 'Assign Lead',
        title: `Assigned Lead: ${l.customerName}`,
        message: `${formatMobileNumber(l.mobile)} • Assigned by ${l.assignedByName || l.originalRmName || 'RM'} — Copy number & add Bank Login`,
        time: l.assignedAt || 'New Lead',
        link: '/assigned-leads',
        priority: 'high',
        createdAt: l.assignedAt || todayIso
      });
    }
  });

  // 3. Attendance Alert (if not punched in today - employees only, strictly skip for Admin / Executive accounts and non-working days)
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

  if (isAttendanceLoaded && !isAdmin && !isSunday && !isDeclaredHoliday && !userTodayPunched) {
    notifications.push({
      id: `notif-att-${todayFormatted}`,
      type: 'attendance',
      category: 'Attendance',
      title: 'Daily Punch In Required',
      message: 'You have not registered attendance in-punch for today.',
      time: 'Action Required',
      link: '/attendance',
      priority: 'medium',
      createdAt: todayIso
    });
  }

  // 4. Role-specific Approvals & Status Updates
  const isAdminOrManager = currentUser.role === 'Admin' || currentUser.role === 'Manager';

  if (isAdminOrManager) {
    // Pending Leaves
    leaves
      .filter(l => l.status === 'Pending Approval')
      .forEach(l => {
        notifications.push({
          id: `notif-leave-${l.id}`,
          type: 'approval',
          category: 'Leave Approval',
          title: `Leave Application: ${l.employeeName}`,
          message: `${l.leaveType} (${l.startDate ? (l.endDate && l.endDate !== l.startDate ? `${formatDateDDMMYYYY(l.startDate)} to ${formatDateDDMMYYYY(l.endDate)}` : formatDateDDMMYYYY(l.startDate)) : (l.duration || 'requested date')}) - ${l.reason || 'Pending review'}`,
          time: l.appliedOn ? formatDateDDMMYYYY(l.appliedOn) : (l.startDate ? formatDateDDMMYYYY(l.startDate) : 'Pending'),
          link: '/attendance',
          priority: 'medium',
          createdAt: l.requestedAt || l.createdAt || l.appliedOn || todayIso
        });
      });

    // Pending Attendance Regularizations (Field visit / Power cut)
    (regularizations || [])
      .filter(r => r.status === 'Pending Approval')
      .forEach(r => {
        notifications.push({
          id: `notif-reg-${r.id}`,
          type: 'approval',
          category: 'Attendance Regularization',
          title: `Regularization Request: ${r.employeeName}`,
          message: `${r.formattedDate ? formatDateDDMMYYYY(r.formattedDate) : formatDateDDMMYYYY(r.missedDate)} • ${r.reason}${r.remarks ? ` — "${r.remarks}"` : ''}`,
          time: r.formattedDate ? formatDateDDMMYYYY(r.formattedDate) : (r.missedDate ? formatDateDDMMYYYY(r.missedDate) : 'Pending'),
          link: '/attendance',
          priority: 'high',
          createdAt: r.requestedAt || r.createdAt || todayIso
        });
      });

    // Recent Regularization Decisions for Admin
    (regularizations || [])
      .filter(r => r.status === 'Approved' || r.status === 'Rejected')
      .slice()
      .sort((a, b) => parseNotifTimestamp(b.actionedAt || b.updatedAt || b.requestedAt) - parseNotifTimestamp(a.actionedAt || a.updatedAt || a.requestedAt))
      .slice(0, 10)
      .forEach(r => {
        const isAppr = r.status === 'Approved';
        notifications.push({
          id: `notif-admin-reg-${r.id}`,
          type: isAppr ? 'status' : 'alert',
          category: 'Attendance Regularization',
          title: isAppr ? `Regularization Approved: ${r.employeeName}` : `Regularization Rejected: ${r.employeeName}`,
          message: `${r.formattedDate ? formatDateDDMMYYYY(r.formattedDate) : formatDateDDMMYYYY(r.missedDate)} (${r.reason}) • Marked ${isAppr ? 'Present' : 'Rejected'} by ${r.actionedBy || 'Admin'}${r.actionRemarks ? ` — "${r.actionRemarks}"` : ''}`,
          time: r.actionedAt ? formatDateDDMMYYYY(r.actionedAt) : 'Recent',
          link: '/attendance',
          priority: isAppr ? 'medium' : 'high',
          createdAt: r.actionedAt || r.updatedAt || r.requestedAt || todayIso
        });
      });

    // Recent Leave Decisions for Admin
    (leaves || [])
      .filter(l => l.status === 'Approved' || l.status === 'Rejected')
      .slice()
      .sort((a, b) => parseNotifTimestamp(b.actionedAt || b.updatedAt || b.requestedAt) - parseNotifTimestamp(a.actionedAt || a.updatedAt || a.requestedAt))
      .slice(0, 10)
      .forEach(l => {
        const isAppr = l.status === 'Approved';
        const durationText = l.startDate === l.endDate || !l.endDate
          ? (l.startDate ? formatDateDDMMYYYY(l.startDate) : l.duration || 'requested date')
          : `${formatDateDDMMYYYY(l.startDate)} to ${formatDateDDMMYYYY(l.endDate)}`;
        notifications.push({
          id: `notif-admin-leave-${l.id}`,
          type: isAppr ? 'status' : 'alert',
          category: 'Leave Approval',
          title: isAppr ? `Leave Approved: ${l.employeeName}` : `Leave Rejected: ${l.employeeName}`,
          message: `${l.leaveType} (${durationText}) • ${isAppr ? 'Approved' : 'Rejected'} by ${l.actionedBy || 'Admin'}${l.actionRemarks ? ` — "${l.actionRemarks}"` : ''}`,
          time: l.actionedAt ? formatDateDDMMYYYY(l.actionedAt) : 'Recent',
          link: '/attendance',
          priority: isAppr ? 'medium' : 'high',
          createdAt: l.actionedAt || l.updatedAt || l.requestedAt || todayIso
        });
      });

    // Pending Advances
    advanceAmounts
      .filter(a => a.status === 'Pending Approval')
      .forEach(a => {
        notifications.push({
          id: `notif-adv-${a.id}`,
          type: 'approval',
          category: 'Advance Request',
          title: `Advance Request: ${a.employeeName}`,
          message: `₹${a.requestedAmount?.toLocaleString?.('en-IN') || a.requestedAmount} - ${a.reason}`,
          time: a.requestDate || 'Pending',
          link: '/advance',
          priority: 'medium',
          createdAt: a.requestDate || todayIso
        });
      });

    // Pending Resignations
    resignations
      .filter(r => r.status === 'Pending Approval')
      .forEach(r => {
        notifications.push({
          id: `notif-res-${r.id}`,
          type: 'approval',
          category: 'Resignation',
          title: `Resignation Notice: ${r.employeeName}`,
          message: `${r.department || 'Operations'} - ${r.reason || 'Notice submitted'}`,
          time: r.resignationDate ? formatDateDDMMYYYY(r.resignationDate) : 'Pending',
          link: '/resignation',
          priority: 'high',
          createdAt: r.resignationDate || todayIso
        });
      });

    // Pending Performance Cases
    performanceCases
      .filter(p => p.status === 'Pending Approval')
      .forEach(p => {
        notifications.push({
          id: `notif-case-${p.id}`,
          type: 'approval',
          category: 'Case Approval',
          title: `Case Approval: ${p.customerName}`,
          message: `₹${p.caseAmount?.toLocaleString?.('en-IN') || p.caseAmount} submitted by ${p.submittedByName || 'RM'}`,
          time: p.caseDate ? formatDateDDMMYYYY(p.caseDate) : 'Pending',
          link: '/performance',
          priority: 'medium',
          createdAt: p.caseDate || todayIso
        });
      });
  }

  // Personal Status Updates on Requests Submitted by Current User (All Users / Employees)
  const isMyRecord = (rec) => {
    if (!rec) return false;
    const myId = String(currentUser?.id || '').trim().toLowerCase();
    const myName = String(currentUser?.name || '').trim().toLowerCase();
    const recEmpId = String(rec.employeeId || rec.submittedBy || '').trim().toLowerCase();
    const recEmpName = String(rec.employeeName || rec.submittedByName || '').trim().toLowerCase();
    return (myId && recEmpId === myId) || (myName && recEmpName === myName);
  };

  // 1) Leave Application Status (Approved or Rejected) for the Employee who requested it
  (leaves || [])
    .filter(l => isMyRecord(l) && (l.status === 'Approved' || l.status === 'Rejected'))
    .forEach(l => {
      const isAppr = l.status === 'Approved';
      const durationText = l.startDate === l.endDate || !l.endDate
        ? (l.startDate ? formatDateDDMMYYYY(l.startDate) : l.duration || 'requested date')
        : `${formatDateDDMMYYYY(l.startDate)} to ${formatDateDDMMYYYY(l.endDate)}`;
      const daysCount = l.daysCount || 1;
      const daysText = `${daysCount} Day${daysCount > 1 ? 's' : ''}${l.isHalfDay ? ` • ${l.halfDaySession || 'Half Day'}` : ''}`;

      notifications.push({
        id: `notif-leave-status-${l.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Leave Application',
        title: isAppr ? 'Leave Application Approved' : 'Leave Application Rejected',
        message: isAppr
          ? `Your leave request for ${durationText} (${daysText}) has been APPROVED by ${l.actionedBy || 'Admin'}.${l.actionRemarks ? ` Remarks: "${l.actionRemarks}"` : ''}`
          : `Your leave request for ${durationText} was REJECTED by ${l.actionedBy || 'Admin'}. Reason: ${l.actionRemarks || 'Declined'}`,
        time: l.actionedAt ? formatDateDDMMYYYY(l.actionedAt) : (l.startDate ? formatDateDDMMYYYY(l.startDate) : 'Recent'),
        link: '/attendance',
        priority: isAppr ? 'medium' : 'high',
        createdAt: l.actionedAt || l.requestedAt || todayIso
      });
    });

  // 2) Attendance Regularization Status (Approved or Rejected) for the Employee who requested it
  (regularizations || [])
    .filter(r => isMyRecord(r) && (r.status === 'Approved' || r.status === 'Rejected'))
    .forEach(r => {
      const isAppr = r.status === 'Approved';
      const displayDate = r.formattedDate || (r.missedDate ? formatDateDDMMYYYY(r.missedDate) : 'missed date');

      notifications.push({
        id: `notif-reg-status-${r.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Attendance Regularization',
        title: isAppr
          ? 'Attendance Regularized & Marked Present!'
          : 'Regularization Request Rejected',
        message: isAppr
          ? `Your missed punch for ${displayDate} (${r.reason}) was approved by ${r.actionedBy || 'Admin'}. You are marked Present!`
          : `Your regularization request for ${displayDate} was rejected by ${r.actionedBy || 'Admin'}. Remarks: ${r.actionRemarks || 'Declined'}`,
        time: r.actionedAt ? formatDateDDMMYYYY(r.actionedAt) : 'Recent',
        link: '/attendance',
        priority: isAppr ? 'medium' : 'high',
        createdAt: r.actionedAt || todayIso
      });
    });

  // 3) Performance Proposals Approved for Employee
  performanceCases
    .filter(p => isMyRecord(p) && p.status === 'Approved')
    .slice(0, 5)
    .forEach(p => {
      notifications.push({
        id: `notif-case-appr-${p.id}`,
        type: 'status',
        category: 'Performance',
        title: `Case Approved: ${p.customerName}`,
        message: `Your proposal for ₹${p.caseAmount?.toLocaleString?.('en-IN') || p.caseAmount} was approved!`,
        time: p.approvalDate ? formatDateDDMMYYYY(p.approvalDate) : (p.caseDate ? formatDateDDMMYYYY(p.caseDate) : 'Approved'),
        link: '/performance',
        priority: 'low',
        createdAt: p.approvalDate || todayIso
      });
    });

  // 4) Advance Request Status for Employee
  (advanceAmounts || [])
    .filter(a => isMyRecord(a) && (a.status === 'Approved' || a.status === 'Rejected'))
    .forEach(a => {
      const isAppr = a.status === 'Approved';
      notifications.push({
        id: `notif-adv-stat-${a.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Advance Request',
        title: isAppr
          ? `Advance Request Approved: ₹${Number(a.requestedAmount || 0).toLocaleString('en-IN')}`
          : `Advance Request Rejected`,
        message: isAppr
          ? `Your advance request for ₹${Number(a.requestedAmount || 0).toLocaleString('en-IN')} has been approved!`
          : `Your advance request was rejected.${a.actionRemarks ? ` Remarks: ${a.actionRemarks}` : ''}`,
        time: a.actionedAt ? formatDateDDMMYYYY(a.actionedAt) : (a.requestDate ? formatDateDDMMYYYY(a.requestDate) : 'Recent'),
        link: '/advance',
        priority: isAppr ? 'medium' : 'high',
        createdAt: a.actionedAt || a.requestDate || todayIso
      });
    });

  // 5) Resignation Notice Status for Employee
  (resignations || [])
    .filter(r => isMyRecord(r) && (r.status === 'Approved' || r.status === 'Rejected'))
    .forEach(r => {
      const isAppr = r.status === 'Approved';
      notifications.push({
        id: `notif-res-stat-${r.id}`,
        type: isAppr ? 'status' : 'alert',
        category: 'Resignation',
        title: isAppr ? 'Resignation Notice Accepted' : 'Resignation Notice Declined',
        message: isAppr
          ? `Your resignation notice submitted on ${r.resignationDate ? formatDateDDMMYYYY(r.resignationDate) : 'recent date'} has been accepted.`
          : `Your resignation notice was declined.${r.actionRemarks ? ` Remarks: ${r.actionRemarks}` : ''}`,
        time: r.actionedAt ? formatDateDDMMYYYY(r.actionedAt) : (r.resignationDate ? formatDateDDMMYYYY(r.resignationDate) : 'Recent'),
        link: '/resignation',
        priority: isAppr ? 'medium' : 'high',
        createdAt: r.actionedAt || r.resignationDate || todayIso
      });
    });

  // 5. Company Declared Holidays Notification for ALL USERS (upcoming/today only; passed dates excluded)
  (holidays || [])
    .filter(h => !h.date || h.date >= todayIso)
    .slice()
    .sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date)))
    .forEach(h => {
      notifications.push({
        id: `notif-holiday-${h.id}`,
        type: 'holiday',
        category: 'Company Holiday',
        title: `Official Holiday Declared: ${h.name}`,
        message: `${formatDateDDMMYYYY(h.date)} (${h.type}) • Declared by ${h.declaredBy || 'Admin'}${h.notes ? ` — ${h.notes}` : ''} • Office closed`,
        time: formatDateDDMMYYYY(h.date),
        link: '/attendance',
        priority: 'high',
        createdAt: h.createdAt || h.date || todayIso
      });
    });

  // 6. Merge instant Socket.IO liveNotifications (deduplicating against derived state items)
  const pendingRules = [
    { prefix: 'notif-leave-', excludes: ['notif-leave-status-'], list: leaves },
    { prefix: 'notif-reg-', excludes: ['notif-reg-status-'], list: regularizations },
    { prefix: 'notif-adv-', excludes: ['notif-adv-stat-'], list: advanceAmounts },
    { prefix: 'notif-case-', excludes: ['notif-case-appr-', 'notif-case-rej-'], list: performanceCases },
    { prefix: 'notif-res-', excludes: ['notif-res-stat-'], list: resignations }
  ];
  const leadPrefixes = ['notif-assign-doc-', 'notif-assign-case-'];

  const isStaleLiveNotification = (liveId) => {
    if (!liveId) return false;
    for (const rule of pendingRules) {
      if (liveId.startsWith(rule.prefix) && !rule.excludes.some(ex => liveId.startsWith(ex))) {
        const entityId = liveId.slice(rule.prefix.length);
        return (rule.list || []).some(item => String(item.id) === entityId && item.status !== 'Pending Approval');
      }
    }
    const leadPrefix = leadPrefixes.find(prefix => liveId.startsWith(prefix));
    if (leadPrefix) {
      const entityId = liveId.slice(leadPrefix.length);
      return (leads || []).some(item => String(item.id) === entityId);
    }
    return false;
  };

  (liveNotifications || []).forEach(live => {
    if (!live || !live.title) return;
    const liveId = String(live.id || '');
    if (isStaleLiveNotification(liveId)) return;

    const existsInDerived = notifications.some(
      n => n.id === live.id || (n.title && live.title && n.title.toLowerCase() === live.title.toLowerCase())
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
  if (isStrictAdmin && rawLink === '/attendance') {
    return '/approve-leaves';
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
  if (cat.includes('leave')) {
    return { activeTab: 'leaves', activeSubTab: 'leaves' };
  }
  if (cat.includes('regularization')) {
    return { activeTab: 'leaves', activeSubTab: 'regularizations' };
  }
  if (cat.includes('bank routine')) {
    return { routineTab: 'due' };
  }
  if (cat.includes('telecalling')) {
    return { activeTab: 'queue', queueFilter: 'reminders' };
  }
  return undefined;
};
