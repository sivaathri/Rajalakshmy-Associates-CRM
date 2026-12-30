import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import {
  Users,
  PhoneCall,
  CalendarCheck,
  Award,
  CheckCircle,
  Database,
  TrendingUp,
  Clock,
  ArrowUpRight,
  PlusCircle,
  Phone,
  Calendar,
  Layers,
  XCircle,
  Filter,
  RotateCcw,
  Activity,
  MapPin,
  RefreshCw
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
  AreaChart,
  Area
} from 'recharts';
import { formatCurrency, formatDate, getStatusBadgeClass, formatMobileNumber, getISTDateISO } from '../utils/formatters';
import { CaseSubmissionModal } from '../components/performance/CaseSubmissionModal';
import { CustomerDetailModal } from '../components/customers/CustomerDetailModal';
import { FadeArc } from '../components/common/FadeArc';

export const DashboardPage = () => {
  const { customers, calls, activities, performanceCases, bankLogins = [], refreshMenuData, isInitialLoadDone } = useCRM();
  const { currentUser, setShowFollowUpModal, showToast } = useAuth();
  const navigate = useNavigate();
  const [isRefreshing, setIsRefreshing] = useState(false);

  React.useEffect(() => {
    refreshMenuData?.('/dashboard');
  }, [refreshMenuData]);

  const isRM = currentUser?.role === 'RM';
  const isSalesManager = currentUser?.role === 'Sales Manager';
  const isOps = ['ops', 'operations'].includes(String(currentUser?.role || '').toLowerCase());
  const isAdmin = String(currentUser?.role || '').toLowerCase() === 'admin';

  // Scoped datasets for Sales Manager (strictly created / submitted by them)
  const scopedActivities = isSalesManager
    ? activities.filter(a => a.submittedBy === currentUser?.id || a.submittedByName === currentUser?.name)
    : activities;

  const scopedCases = isSalesManager
    ? performanceCases.filter(c => c.submittedBy === currentUser?.id || c.submittedByName === currentUser?.name)
    : performanceCases;

  const scopedCustomers = isSalesManager
    ? customers.filter(c => c.submittedBy === currentUser?.id || c.referenceFrom?.includes(currentUser?.name) || c.assignedTo === currentUser?.id)
    : customers;

  const scopedCalls = isSalesManager
    ? calls.filter(c => (c.callerId || c.employeeId) === currentUser?.id || scopedCustomers.some(cust => (c.customerId && cust.id === c.customerId) || (c.databaseId && (cust.databaseId === c.databaseId || cust.id === c.databaseId))))
    : (isRM
        ? calls.filter(c => (currentUser?.id && (c.callerId || c.employeeId) === currentUser.id) || (currentUser?.name && (c.callerName || c.employeeName) === currentUser.name))
        : calls);

  // Scoped Bank Logins for RM & Sales Manager (strictly their assigned, created, or submitted bank files)
  const scopedBankLogins = (isRM || isSalesManager)
    ? (bankLogins || []).filter(b => {
        const matchId = (
          (b.assignedRMId && b.assignedRMId === currentUser?.id) ||
          (b.createdBy && b.createdBy === currentUser?.id) ||
          (b.submittedBy && b.submittedBy === currentUser?.id) ||
          (b.salesManagerId && b.salesManagerId === currentUser?.id)
        );
        const matchName = (
          currentUser?.name && (
            (b.assignedRMName && b.assignedRMName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()) ||
            (b.createdByName && b.createdByName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()) ||
            (b.submittedByName && b.submittedByName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()) ||
            (b.salesManagerName && b.salesManagerName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
          )
        );
        const matchCustomer = isSalesManager && scopedCustomers.some(cust => cust.id === b.customerId || (b.mobile && cust.mobile && cust.mobile.replace(/\D/g, '').slice(-10) === b.mobile.replace(/\D/g, '').slice(-10)));
        return matchId || matchName || matchCustomer;
      })
    : (bankLogins || []);

  // Dashboard Date Filter State (All, Custom Range)
  const [dateFilter, setDateFilter] = useState('all'); // 'all' | 'custom'
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Helper to test if a given date string falls within the active date filter
  const isDateInRange = (dateStr) => {
    if (!dateStr) return false;
    let d = String(dateStr).trim();
    if (/^\d{2}-\d{2}-\d{4}$/.test(d)) {
      const [day, m, y] = d.split('-');
      d = `${y}-${m}-${day}`;
    } else if (/^\d{4}-\d{2}-\d{2}/.test(d)) {
      d = d.slice(0, 10);
    }
    if (dateFilter === 'all') {
      return true;
    }
    if (dateFilter === 'custom') {
      if (customStartDate && d < customStartDate) return false;
      if (customEndDate && d > customEndDate) return false;
      return true;
    }
    return true;
  };

  // Filtered Bank Logins based on active date filter
  const filteredBankLogins = scopedBankLogins.filter(b => {
    if (dateFilter === 'all') return true;
    return isDateInRange(b.loginDate || b.createdAt);
  });

  const getDisbursedAmount = (b) => {
    const raw = b?.disbursementDetails?.loanAmount ?? b?.disbursedAmount ?? b?.loanAmount ?? 0;
    const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d.-]/g, ''));
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  };

  const totalBankLogins = filteredBankLogins.length;
  const disbursedBankLogins = filteredBankLogins.filter(b => b.status === 'Disbursed');
  const totalDisbursedCount = disbursedBankLogins.length;
  const totalDisbursedAmount = disbursedBankLogins.reduce(
    (sum, b) => sum + getDisbursedAmount(b),
    0
  );
  const rejectedBankLogins = filteredBankLogins.filter(b => b.status === 'Rejected');
  const totalRejectedCount = rejectedBankLogins.length;
  const inProgressBankLogins = filteredBankLogins.filter(b => b.status === 'In Progress');
  const totalInProgressCount = inProgressBankLogins.length;

  // Filtered Activities for Sales Manager
  const filteredActivities = scopedActivities.filter(a => {
    if (dateFilter === 'all') return true;
    return isDateInRange(a.submissionDate || a.activityDate || a.date || a.createdAt);
  });
  const totalActivities = filteredActivities.length;

  // Filtered Calls based on active date filter
  const filteredCalls = scopedCalls.filter(c => {
    if (dateFilter === 'all') return true;
    return isDateInRange(c.callDate);
  });

  // Filtered Customers based on active date filter (Created, actioned, or called in date range)
  const filteredCustomers = customers.filter(c => {
    if (dateFilter === 'all') return true;
    if (isDateInRange(c.createdAt) || isDateInRange(c.dateAdded) || isDateInRange(c.submissionDate) || isDateInRange(c.lastCallDate)) {
      return true;
    }
    const cleanMobile = c.mobile ? c.mobile.replace(/\D/g, '').slice(-10) : '';
    const hasCall = filteredCalls.some(call => call.customerId === c.id || (call.mobile && cleanMobile && call.mobile.replace(/\D/g, '').slice(-10) === cleanMobile));
    return hasCall;
  });

  // RM Actioned Calls (Known vs Unknown breakdown)
  const rmKnownCallsCount = filteredCalls.filter(c => {
    const cust = customers.find(x => x.id === c.customerId || (x.mobile && c.mobile && x.mobile.replace(/\D/g, '').slice(-10) === c.mobile.replace(/\D/g, '').slice(-10)));
    return cust ? cust.customerType === 'known' : (c.customerType !== 'unknown');
  }).length;

  const rmUnknownCallsCount = filteredCalls.filter(c => {
    const cust = customers.find(x => x.id === c.customerId || (x.mobile && c.mobile && x.mobile.replace(/\D/g, '').slice(-10) === c.mobile.replace(/\D/g, '').slice(-10)));
    return cust ? cust.customerType === 'unknown' : (c.customerType === 'unknown');
  }).length;

  // RM Actioned Calls (Old DB vs New DB breakdown)
  const rmOldCallsCount = filteredCalls.filter(c => {
    const cust = customers.find(x => x.id === c.customerId || (x.mobile && c.mobile && x.mobile.replace(/\D/g, '').slice(-10) === c.mobile.replace(/\D/g, '').slice(-10)));
    return cust ? cust.databaseType === 'old' : (c.databaseType === 'old');
  }).length;

  const rmNewCallsCount = filteredCalls.filter(c => {
    const cust = customers.find(x => x.id === c.customerId || (x.mobile && c.mobile && x.mobile.replace(/\D/g, '').slice(-10) === c.mobile.replace(/\D/g, '').slice(-10)));
    return cust ? cust.databaseType !== 'old' : (c.databaseType !== 'old');
  }).length;

  const actionedCustomersKnown = filteredCustomers.filter(c =>
    (
      (currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
      (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))
    ) &&
    c.customerType !== 'unknown' &&
    ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
  ).length;

  const actionedCustomersUnknown = filteredCustomers.filter(c =>
    (
      (currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
      (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))
    ) &&
    c.customerType === 'unknown' &&
    ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
  ).length;

  const actionedCustomersOld = filteredCustomers.filter(c =>
    (
      (currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
      (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))
    ) &&
    c.databaseType === 'old' &&
    ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
  ).length;

  const actionedCustomersNew = filteredCustomers.filter(c =>
    (
      (currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
      (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))
    ) &&
    c.databaseType !== 'old' &&
    ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
  ).length;

  const actionCallsOldKnown = Math.max(
    filteredCalls.filter(c => {
      const mob10 = c.mobile ? c.mobile.replace(/\D/g, '').slice(-10) : '';
      const cust = customers.find(x => x.id === c.customerId || (c.databaseId && x.databaseId === c.databaseId) || (mob10 && x.mobile && x.mobile.replace(/\D/g, '').slice(-10) === mob10));
      const dbType = cust ? cust.databaseType : c.databaseType;
      const custType = cust ? cust.customerType : c.customerType;
      return dbType === 'old' && custType !== 'unknown';
    }).length,
    filteredCustomers.filter(c =>
      ((currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
        (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))) &&
      c.databaseType === 'old' && c.customerType !== 'unknown' &&
      ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
    ).length
  );

  const actionCallsOldUnknown = Math.max(
    filteredCalls.filter(c => {
      const mob10 = c.mobile ? c.mobile.replace(/\D/g, '').slice(-10) : '';
      const cust = customers.find(x => x.id === c.customerId || (c.databaseId && x.databaseId === c.databaseId) || (mob10 && x.mobile && x.mobile.replace(/\D/g, '').slice(-10) === mob10));
      const dbType = cust ? cust.databaseType : c.databaseType;
      const custType = cust ? cust.customerType : c.customerType;
      return dbType === 'old' && custType === 'unknown';
    }).length,
    filteredCustomers.filter(c =>
      ((currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
        (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))) &&
      c.databaseType === 'old' && c.customerType === 'unknown' &&
      ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
    ).length
  );

  const actionCallsNewKnown = Math.max(
    filteredCalls.filter(c => {
      const mob10 = c.mobile ? c.mobile.replace(/\D/g, '').slice(-10) : '';
      const cust = customers.find(x => x.id === c.customerId || (c.databaseId && x.databaseId === c.databaseId) || (mob10 && x.mobile && x.mobile.replace(/\D/g, '').slice(-10) === mob10));
      const dbType = cust ? cust.databaseType : c.databaseType;
      const custType = cust ? cust.customerType : c.customerType;
      return dbType !== 'old' && custType !== 'unknown';
    }).length,
    filteredCustomers.filter(c =>
      ((currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
        (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))) &&
      c.databaseType !== 'old' && c.customerType !== 'unknown' &&
      ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
    ).length
  );

  const actionCallsNewUnknown = Math.max(
    filteredCalls.filter(c => {
      const mob10 = c.mobile ? c.mobile.replace(/\D/g, '').slice(-10) : '';
      const cust = customers.find(x => x.id === c.customerId || (c.databaseId && x.databaseId === c.databaseId) || (mob10 && x.mobile && x.mobile.replace(/\D/g, '').slice(-10) === mob10));
      const dbType = cust ? cust.databaseType : c.databaseType;
      const custType = cust ? cust.customerType : c.customerType;
      return dbType !== 'old' && custType === 'unknown';
    }).length,
    filteredCustomers.filter(c =>
      ((currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
        (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))) &&
      c.databaseType !== 'old' && c.customerType === 'unknown' &&
      ['OK', 'Not Attend', 'No Need', 'Field Visit', 'Reminder'].includes(c.callingStatus)
    ).length
  );

  const actionCallsKnown = Math.max(rmKnownCallsCount, actionedCustomersKnown);
  const actionCallsUnknown = Math.max(rmUnknownCallsCount, actionedCustomersUnknown);
  const actionCallsOld = Math.max(rmOldCallsCount, actionedCustomersOld);
  const actionCallsNew = Math.max(rmNewCallsCount, actionedCustomersNew);
  const totalActionCalls = Math.max(filteredCalls.length, actionCallsOld + actionCallsNew, actionCallsKnown + actionCallsUnknown);

  const [isCaseModalOpen, setIsCaseModalOpen] = useState(false);
  const [selectedCustDetail, setSelectedCustDetail] = useState(null);
  const [rmPieMode, setRmPieMode] = useState('database'); // 'database' | 'actionCalls'
  const [smPieMode, setSmPieMode] = useState('classification'); // 'classification' | 'source'

  // Compute Required Dashboard Metrics (From filtered database)
  const totalCustomers = filteredCustomers.length;
  const officialCustomersCount = filteredCustomers.filter(
    c => c.isCustomer || (c.services && c.services.length > 0)
  ).length;
  const knownCount = filteredCustomers.filter(c => c.customerType !== 'unknown').length;
  const unknownCount = filteredCustomers.filter(c => c.customerType === 'unknown').length;

  const totalCalls = filteredCalls.length;
  const todayStr = getISTDateISO();
  const todayCalls = filteredCalls.filter(c => String(c.callDate || c.date || '').slice(0, 10) === todayStr).length;
  const okContactsCount = filteredCustomers.filter(c => c.callingStatus === 'OK').length;
  const fieldVisitContactsCount = filteredCustomers.filter(c => c.callingStatus === 'Field Visit').length;

  const pendingFollowUps = (isRM ? customers : scopedCustomers).filter(c => {
    if (c.callingStatus !== 'Reminder') return false;
    if (isRM) return c.assignedTo === currentUser?.id || c.actionedBy === currentUser?.id;
    return true;
  });
  const totalCases = scopedCases.length;
  const approvedCases = scopedCases.filter(c => c.status === 'Approved' && (dateFilter === 'all' || isDateInRange(c.submissionDate || c.date || c.createdAt))).length;
  const approvedVolume = scopedCases
    .filter(c => c.status === 'Approved' && (dateFilter === 'all' || isDateInRange(c.submissionDate || c.date || c.createdAt)))
    .reduce((sum, c) => sum + Math.max(0, Number(c.caseAmount) || 0), 0);

  // Daily Call Activity Bar Chart Data (last 7 real calendar days in IST)
  const callActivityData = Array.from({ length: 7 }, (_, idx) => {
    const offsetDays = 6 - idx;
    const dayIso = getISTDateISO(Date.now() - offsetDays * 86400000);
    const dt = new Date(`${dayIso}T00:00:00Z`);
    const label = offsetDays === 0
      ? 'Today'
      : dt.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
    const dayCalls = calls.filter(c => String(c.callDate || c.date || '').slice(0, 10) === dayIso);
    return {
      day: label,
      calls: dayCalls.length,
      converted: dayCalls.filter(c => c.outcome === 'OK').length
    };
  });

  // Helper to extract "YYYY-MM" from date strings (supports YYYY-MM-DD, DD-MM-YYYY, ISO)
  const getRecordMonthKey = (dateStr) => {
    if (!dateStr) return null;
    let d = String(dateStr).trim();
    if (/^\d{2}-\d{2}-\d{4}$/.test(d)) {
      const [day, m, y] = d.split('-');
      d = `${y}-${m}-${day}`;
    }
    const match = d.match(/^(\d{4})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}`;
    try {
      const dt = new Date(d);
      if (!isNaN(dt.getTime())) {
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      }
    } catch {}
    return null;
  };

  // Build all 12 months of the current year (Jan - Dec), plus any selected custom range
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const userMonthKeysSet = new Set();
  for (let m = 1; m <= 12; m++) {
    userMonthKeysSet.add(`${now.getFullYear()}-${String(m).padStart(2, '0')}`);
  }
  // Include any other months where records exist
  scopedCalls.forEach(c => {
    const k = getRecordMonthKey(c.callDate || c.date || c.createdAt);
    if (k) userMonthKeysSet.add(k);
  });
  scopedBankLogins.forEach(b => {
    const k = getRecordMonthKey(b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt);
    if (k) userMonthKeysSet.add(k);
  });
  scopedActivities.forEach(a => {
    const k = getRecordMonthKey(a.submissionDate || a.date || a.createdAt);
    if (k) userMonthKeysSet.add(k);
  });
  customers.forEach(c => {
    const k = getRecordMonthKey(c.submissionDate || c.dateAdded || c.createdAt);
    if (k) userMonthKeysSet.add(k);
  });

  const sortedMonthKeys = Array.from(userMonthKeysSet).sort();

  const activeMonthKeys = (() => {
    if (dateFilter === 'custom' && (customStartDate || customEndDate)) {
      const startYm = (customStartDate || `${now.getFullYear()}-01-01`).slice(0, 7);
      const endYm = (customEndDate || currentMonthKey).slice(0, 7);
      const [sy, sm] = startYm.split('-').map(Number);
      const [ey, em] = endYm.split('-').map(Number);
      const keys = [];
      if (sy && sm && ey && em) {
        let y = sy;
        let m = sm;
        let guard = 0;
        while ((y < ey || (y === ey && m <= em)) && guard < 36) {
          keys.push(`${y}-${String(m).padStart(2, '0')}`);
          m += 1;
          if (m > 12) {
            m = 1;
            y += 1;
          }
          guard += 1;
        }
      }
      if (keys.length > 0) return keys;
    }
    return sortedMonthKeys;
  })();

  // Actual monthly telecalling & disbursement data for RM (12 months / custom range)
  const actualMonthlyRMData = activeMonthKeys.map(mKey => {
    const [, monthNum] = mKey.split('-').map(Number);
    const monthLabel = monthNames[monthNum - 1] || mKey;

    // Actual calls made by this user in this month
    const callsInMonth = scopedCalls.filter(c => {
      const k = getRecordMonthKey(c.callDate || c.date || c.createdAt);
      if (k !== mKey) return false;
      return dateFilter === 'all' || isDateInRange(c.callDate || c.date || c.createdAt);
    }).length;

    // Actual actioned customers for this user in this month
    const actionedInMonth = filteredCustomers.filter(c => {
      const isUserActioned = (
        (currentUser?.id && (c.actionedBy === currentUser.id || c.assignedTo === currentUser.id)) ||
        (currentUser?.name && (c.actionedByName === currentUser.name || c.assignedName === currentUser.name))
      );
      if (!isUserActioned) return false;
      const k = getRecordMonthKey(c.lastCallDate || c.updatedAt || c.createdAt);
      return k === mKey;
    }).length;

    const totalCallsInMonth = Math.max(callsInMonth, actionedInMonth);

    // Actual disbursed bank logins for this user in this month
    const disbursedInMonth = scopedBankLogins.filter(b => {
      if (b.status !== 'Disbursed') return false;
      const k = getRecordMonthKey(b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt);
      if (k !== mKey) return false;
      return dateFilter === 'all' || isDateInRange(b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt);
    });

    const disbursedCountInMonth = disbursedInMonth.length;

    const disbursedAmountInMonth = disbursedInMonth.reduce(
      (sum, b) => sum + getDisbursedAmount(b),
      0
    );

    const amountLakhsInMonth = Math.round(disbursedAmountInMonth / 100000);

    return {
      month: monthLabel,
      monthKey: mKey,
      calls: totalCallsInMonth,
      disbursed: disbursedCountInMonth,
      amountLakhs: amountLakhsInMonth
    };
  });

  // Actual monthly contacts added & disbursement data for Sales Manager (12 months / custom range)
  const actualMonthlySMData = activeMonthKeys.map(mKey => {
    const [, monthNum] = mKey.split('-').map(Number);
    const monthLabel = monthNames[monthNum - 1] || mKey;

    // Actual contacts logged in Daily Activities by this Sales Manager in this month
    const activitiesInMonth = scopedActivities.filter(a => {
      const k = getRecordMonthKey(a.submissionDate || a.date || a.createdAt);
      if (k !== mKey) return false;
      return dateFilter === 'all' || isDateInRange(a.submissionDate || a.date || a.createdAt);
    }).length;

    const contactsAddedInMonth = activitiesInMonth;

    // Actual disbursed bank logins for this Sales Manager in this month
    const disbursedInMonth = scopedBankLogins.filter(b => {
      if (b.status !== 'Disbursed') return false;
      const k = getRecordMonthKey(b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt);
      if (k !== mKey) return false;
      return dateFilter === 'all' || isDateInRange(b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt);
    });

    const disbursedCountInMonth = disbursedInMonth.length;

    const disbursedAmountInMonth = disbursedInMonth.reduce(
      (sum, b) => sum + getDisbursedAmount(b),
      0
    );

    const amountLakhsInMonth = Math.round(disbursedAmountInMonth / 100000);

    return {
      month: monthLabel,
      monthKey: mKey,
      contactsAdded: contactsAddedInMonth,
      calls: contactsAddedInMonth, // fallback alias
      disbursed: disbursedCountInMonth,
      amountLakhs: amountLakhsInMonth
    };
  });

  // Actual monthly bank logins & disbursement data for Ops (12 months / custom range)
  const actualMonthlyOpsData = activeMonthKeys.map(mKey => {
    const [, monthNum] = mKey.split('-').map(Number);
    const monthLabel = monthNames[monthNum - 1] || mKey;

    const loggedInMonth = (bankLogins || []).filter(b => {
      const dateVal = b.loginDate || b.createdAt;
      if (getRecordMonthKey(dateVal) !== mKey) return false;
      return dateFilter === 'all' || isDateInRange(dateVal);
    }).length;

    const disbursedInMonth = (bankLogins || []).filter(b => {
      if (b.status !== 'Disbursed') return false;
      const dateVal = b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt;
      if (getRecordMonthKey(dateVal) !== mKey) return false;
      return dateFilter === 'all' || isDateInRange(dateVal);
    });

    const disbursedAmountInMonth = disbursedInMonth.reduce(
      (sum, b) => sum + getDisbursedAmount(b),
      0
    );

    return {
      month: monthLabel,
      monthKey: mKey,
      bankLogins: loggedInMonth,
      disbursed: disbursedInMonth.length,
      amountLakhs: Math.round(disbursedAmountInMonth / 100000)
    };
  });

  // Actual monthly performance trend for Admin / Manager / Ops
  const actualMonthlyOrgData = activeMonthKeys.map(mKey => {
    const [, monthNum] = mKey.split('-').map(Number);
    const monthLabel = monthNames[monthNum - 1] || mKey;
    const loggedInMonth = (bankLogins || []).filter(b => {
      const d = b.loginDate || b.createdAt;
      return getRecordMonthKey(d) === mKey && (dateFilter === 'all' || isDateInRange(d));
    });
    const disbursedInMonth = (bankLogins || []).filter(b => {
      if (b.status !== 'Disbursed') return false;
      const d = b.disbursementDetails?.disbursementDate || b.lastUpdateDate || b.loginDate || b.createdAt;
      return getRecordMonthKey(d) === mKey && (dateFilter === 'all' || isDateInRange(d));
    });
    const casesInMonth = scopedCases.filter(c => {
      if (/\(from Login #/i.test(c.details || '')) return false;
      const d = c.submissionDate || c.date || c.createdAt;
      return getRecordMonthKey(d) === mKey && (dateFilter === 'all' || isDateInRange(d));
    });
    const approvedInMonth = casesInMonth.filter(c => c.status === 'Approved');
    const vol =
      disbursedInMonth.reduce((sum, b) => sum + getDisbursedAmount(b), 0) +
      approvedInMonth.reduce((sum, c) => sum + (Number(c.caseAmount) || 0), 0);

    return {
      month: monthLabel,
      monthKey: mKey,
      submitted: loggedInMonth.length + casesInMonth.length,
      approved: disbursedInMonth.length + approvedInMonth.length,
      amountLakhs: Math.round(vol / 100000)
    };
  });

  // Monthly Performance Chart Data
  const monthlyPerformanceData = isRM
    ? actualMonthlyRMData
    : isSalesManager
    ? actualMonthlySMData
    : isOps
    ? actualMonthlyOpsData
    : actualMonthlyOrgData;

  // Known vs Unknown Donut Chart Data
  const knownUnknownData = [
    { name: 'Known Contacts', value: knownCount, color: '#79091D' },
    { name: 'Unknown Leads', value: unknownCount, color: '#D9A52E' }
  ];

  // RM Action Calls Donut Chart Data (Known vs Unknown)
  const rmActionCallsData = [
    { name: 'Known Calls', value: actionCallsKnown, color: '#79091D' },
    { name: 'Unknown Calls', value: actionCallsUnknown, color: '#D9A52E' }
  ];

  // Sales Manager Activities Added Contacts Donut Chart Data
  const smActivitiesKnown = filteredActivities.filter(a => a.customerType === 'known' || a.customerType !== 'unknown').length;
  const smActivitiesUnknown = filteredActivities.filter(a => a.customerType === 'unknown').length;
  const smActivitiesBills = filteredActivities.filter(a => a.source === 'Bills').length;
  const smActivitiesRef = filteredActivities.filter(a => a.source === 'Reference').length;
  const smActivitiesOpen = filteredActivities.filter(a => a.source === 'Open Source').length;
  const smActivitiesActivities = filteredActivities.filter(a => a.source === 'Activities').length;
  const smActivitiesOther = Math.max(0, filteredActivities.length - (smActivitiesBills + smActivitiesRef + smActivitiesOpen + smActivitiesActivities));

  const smClassificationPieData = [
    { name: 'Known Contacts', value: smActivitiesKnown, color: '#10B981' },
    { name: 'Unknown Contacts', value: smActivitiesUnknown, color: '#8B5CF6' }
  ];

  const smSourcePieData = [
    { name: 'Reference', value: smActivitiesRef, color: '#79091D' },
    { name: 'Bills', value: smActivitiesBills, color: '#D9A52E' },
    { name: 'Open Source', value: smActivitiesOpen, color: '#3B82F6' },
    { name: 'Activities', value: smActivitiesActivities, color: '#10B981' },
    ...(smActivitiesOther > 0 ? [{ name: 'Other', value: smActivitiesOther, color: '#64748B' }] : [])
  ];

  const activePieData = isSalesManager
    ? (smPieMode === 'source' ? smSourcePieData : smClassificationPieData)
    : (isRM && rmPieMode === 'actionCalls')
    ? rmActionCallsData
    : knownUnknownData;

  const totalActivePieValue = activePieData.reduce((sum, d) => sum + (d.value || 0), 0);

  // Tailored KPI Stat Cards (Customized for RM and Sales Manager roles per user request)
  const statCards = isRM
    ? [
        {
          title: 'Total Actioned Calls',
          value: totalActionCalls,
          sub: `${actionCallsKnown} Known • ${actionCallsUnknown} Unknown`,
          icon: <PhoneCall className="w-5 h-5 text-burgundy-900" />,
          color: 'bg-burgundy-50/70 border-burgundy-200',
          link: '/telecalling',
          state: {
            activeTab: 'history',
            reportDateRange: dateFilter === 'today' ? 'today' : (dateFilter === 'custom' ? 'range' : 'all'),
            customStartDate,
            customEndDate,
            selectedOutcomeFilter: 'All'
          }
        },
        {
          title: 'Total Bank Logins',
          value: totalBankLogins,
          sub: 'Files logged across partner banks',
          icon: <Layers className="w-5 h-5 text-blue-700" />,
          color: 'bg-blue-50/60 border-blue-200',
          link: '/bank-logins',
          state: { routineTab: 'all', statusFilter: 'All', dateRangeType: dateFilter, customStartDate, customEndDate }
        },
        {
          title: 'Total Disbursed',
          value: totalDisbursedCount,
          sub: `${totalDisbursedCount} file(s) funded successfully`,
          icon: <CheckCircle className="w-5 h-5 text-emerald-800" />,
          color: 'bg-emerald-50 border-emerald-300 ring-1 ring-emerald-400/30',
          link: '/bank-logins',
          state: { routineTab: 'disbursed', statusFilter: 'Disbursed', dateRangeType: dateFilter, customStartDate, customEndDate }
        },
        {
          title: 'Total Rejected',
          value: totalRejectedCount,
          sub: 'Declined bank file submissions',
          icon: <XCircle className="w-5 h-5 text-rose-700" />,
          color: 'bg-rose-50/50 border-rose-200',
          link: '/bank-logins',
          state: { routineTab: 'rejected', statusFilter: 'Rejected', dateRangeType: dateFilter, customStartDate, customEndDate }
        }
      ]
    : isSalesManager
    ? [
        {
          title: 'Total Activity',
          value: totalActivities,
          sub: `${totalActivities} field activities logged`,
          icon: <Activity className="w-5 h-5 text-burgundy-900" />,
          color: 'bg-burgundy-50/70 border-burgundy-200',
          link: '/daily-activities',
          state: {
            activeTab: 'reports',
            dateFilterMode: dateFilter === 'custom' ? 'range' : (dateFilter === 'today' ? 'today' : (dateFilter === 'month' ? 'month' : 'all')),
            startDate: customStartDate,
            endDate: customEndDate
          }
        },
        {
          title: 'Total Bank Logins',
          value: totalBankLogins,
          sub: 'Files logged across partner banks',
          icon: <Layers className="w-5 h-5 text-blue-700" />,
          color: 'bg-blue-50/60 border-blue-200',
          link: '/bank-logins',
          state: { routineTab: 'all', statusFilter: 'All', dateRangeType: dateFilter, customStartDate, customEndDate }
        },
        {
          title: 'Total Disbursed',
          value: totalDisbursedCount,
          sub: `${totalDisbursedCount} file(s) funded successfully`,
          icon: <CheckCircle className="w-5 h-5 text-emerald-800" />,
          color: 'bg-emerald-50 border-emerald-300 ring-1 ring-emerald-400/30',
          link: '/bank-logins',
          state: { routineTab: 'disbursed', statusFilter: 'Disbursed', dateRangeType: dateFilter, customStartDate, customEndDate }
        },
        {
          title: 'Total Rejected',
          value: totalRejectedCount,
          sub: 'Declined bank file submissions',
          icon: <XCircle className="w-5 h-5 text-rose-700" />,
          color: 'bg-rose-50/50 border-rose-200',
          link: '/bank-logins',
          state: { routineTab: 'rejected', statusFilter: 'Rejected', dateRangeType: dateFilter, customStartDate, customEndDate }
        }
      ]
    : isOps
    ? [
        {
          title: 'Total Customers',
          value: totalCustomers,
          sub: 'All active CRM database records',
          icon: <Users className="w-5 h-5 text-burgundy-900" />,
          color: 'bg-white border-slate-200',
          link: '/customers'
        },
        {
          title: 'Total OK',
          value: okContactsCount,
          sub: 'Interested / positive contacts',
          icon: <CheckCircle className="w-5 h-5 text-emerald-700" />,
          color: 'bg-emerald-50/60 border-emerald-200',
          link: '/ok-field-visits',
          state: { statusFilter: 'OK' }
        },
        {
          title: 'Total Field Visit',
          value: fieldVisitContactsCount,
          sub: 'Contacts scheduled for field visit',
          icon: <MapPin className="w-5 h-5 text-purple-700" />,
          color: 'bg-purple-50/60 border-purple-200',
          link: '/ok-field-visits',
          state: { statusFilter: 'Field Visit' }
        },
        {
          title: 'Total Disbursed',
          value: `${totalDisbursedCount} (${formatCurrency(totalDisbursedAmount)})`,
          sub: 'Approved & disbursed bank files',
          icon: <TrendingUp className="w-5 h-5 text-emerald-700" />,
          color: 'bg-emerald-50/50 border-emerald-300',
          link: '/bank-logins',
          state: { routineTab: 'disbursed', statusFilter: 'Disbursed', dateRangeType: dateFilter, customStartDate, customEndDate }
        },
        {
          title: 'Total Bank Login',
          value: totalBankLogins,
          sub: 'All bank file logins submitted',
          icon: <Layers className="w-5 h-5 text-blue-700" />,
          color: 'bg-blue-50/50 border-blue-200',
          link: '/bank-logins',
          state: { routineTab: 'all', statusFilter: 'All', dateRangeType: dateFilter, customStartDate, customEndDate }
        },
        {
          title: 'Total Rejected',
          value: totalRejectedCount,
          sub: 'Declined bank file submissions',
          icon: <XCircle className="w-5 h-5 text-rose-700" />,
          color: 'bg-rose-50/50 border-rose-200',
          link: '/bank-logins',
          state: { routineTab: 'rejected', statusFilter: 'Rejected', dateRangeType: dateFilter, customStartDate, customEndDate }
        }
      ]
    : [
        {
          title: isAdmin ? 'Customers' : 'Total Customers',
          value: isAdmin ? officialCustomersCount : totalCustomers,
          sub: isAdmin ? 'Verified / converted CRM customers' : 'All active CRM database records',
          icon: <Users className="w-5 h-5 text-burgundy-900" />,
          color: 'bg-white border-slate-200',
          ...(isAdmin ? { link: '/customers' } : {})
        },
        {
          title: 'Known Contacts',
          value: knownCount,
          sub: 'Established & field-verified contacts',
          icon: <Database className="w-5 h-5 text-burgundy-800" />,
          color: 'bg-burgundy-50/50 border-burgundy-200',
          link: '/database',
          state: { customerType: 'known' }
        },
        {
          title: 'Unknown Leads',
          value: unknownCount,
          sub: 'Raw & open-source prospects to verify',
          icon: <Database className="w-5 h-5 text-amber-700" />,
          color: 'bg-amber-50/50 border-amber-200',
          link: '/database',
          state: { customerType: 'unknown' }
        },
        ...(isAdmin
          ? [
              {
                title: 'Contacts',
                value: knownCount + unknownCount,
                sub: 'All Known & Unknown database records',
                icon: <Database className="w-5 h-5 text-slate-700" />,
                color: 'bg-slate-50 border-slate-200',
                link: '/database',
                state: { customerType: 'all' }
              }
            ]
          : []),
        {
          title: isAdmin ? 'Tele calls' : 'Total Tele calls',
          value: totalCalls,
          sub: 'Lifetime calling entries logged',
          icon: <PhoneCall className="w-5 h-5 text-blue-700" />,
          color: 'bg-blue-50/50 border-blue-200'
        },
        {
          title: 'OK Contacts',
          value: okContactsCount,
          sub: 'Interested / positive telecalling contacts',
          icon: <CheckCircle className="w-5 h-5 text-emerald-700" />,
          color: 'bg-emerald-50/60 border-emerald-200',
          link: currentUser?.role === 'Manager' ? '/telecalling' : '/ok-field-visits',
          state: currentUser?.role === 'Manager'
            ? { activeTab: 'queue', queueFilter: 'ok' }
            : { statusFilter: 'OK' }
        },
        {
          title: 'Field Visit Status',
          value: fieldVisitContactsCount,
          sub: 'Contacts scheduled for field visit',
          icon: <MapPin className="w-5 h-5 text-purple-700" />,
          color: 'bg-purple-50/60 border-purple-200',
          link: currentUser?.role === 'Manager' ? '/telecalling' : '/ok-field-visits',
          state: currentUser?.role === 'Manager'
            ? { activeTab: 'queue', queueFilter: 'field-visit' }
            : { statusFilter: 'Field Visit' }
        },
        {
          title: 'Pending Follow-ups',
          value: pendingFollowUps.length,
          sub: 'Scheduled reminders requiring action',
          icon: <CalendarCheck className="w-5 h-5 text-amber-600" />,
          color: 'bg-amber-50 border-amber-300 ring-1 ring-amber-400/30'
        },
        ...(isAdmin
          ? [
              {
                title: 'Bank Login',
                value: totalBankLogins,
                sub: 'All bank file logins submitted',
                icon: <Layers className="w-5 h-5 text-blue-700" />,
                color: 'bg-blue-50/50 border-blue-200',
                link: '/bank-logins',
                state: { routineTab: 'all', statusFilter: 'All', dateRangeType: dateFilter, customStartDate, customEndDate }
              }
            ]
          : []),
        {
          title: isAdmin ? 'Disbursement' : 'Approved Cases',
          value: isAdmin ? totalDisbursedCount : `${approvedCases} (${formatCurrency(approvedVolume)})`,
          sub: isAdmin ? 'Disbursed bank files' : 'Sanctioned advisory portfolio',
          icon: <CheckCircle className="w-5 h-5 text-emerald-700" />,
          color: 'bg-emerald-50/50 border-emerald-300',
          ...(isAdmin ? { link: '/bank-logins', state: { routineTab: 'disbursed', statusFilter: 'Disbursed', dateRangeType: dateFilter, customStartDate, customEndDate } } : {})
        },
        ...(isAdmin
          ? [
              {
                title: 'Bank Login Pending',
                value: totalInProgressCount,
                sub: 'In-progress / pending bank files',
                icon: <Clock className="w-5 h-5 text-amber-700" />,
                color: 'bg-amber-50/50 border-amber-200',
                link: '/bank-logins',
                state: { routineTab: 'all', statusFilter: 'In Progress', dateRangeType: dateFilter, customStartDate, customEndDate }
              },
              {
                title: 'Bank Login Rejected',
                value: totalRejectedCount,
                sub: 'Declined bank file submissions',
                icon: <XCircle className="w-5 h-5 text-rose-700" />,
                color: 'bg-rose-50/50 border-rose-200',
                link: '/bank-logins',
                state: { routineTab: 'rejected', statusFilter: 'Rejected', dateRangeType: dateFilter, customStartDate, customEndDate }
              }
            ]
          : [])
      ];

  return (
    <div className="space-y-6">
      {/* Top Welcome & Quick Actions Bar */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            Welcome, {currentUser?.name}!
          </h2>
        </div>

        {/* Dashboard Filters & Refresh (All Roles) */}
        <div className="flex flex-col md:items-end gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-gold-300 text-xs font-bold uppercase tracking-wider">
              <Filter className="w-3.5 h-3.5 text-gold-400" />
              <span>Time Period:</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                setIsRefreshing(true);
                try {
                  await refreshMenuData?.('/dashboard');
                } finally {
                  setIsRefreshing(false);
                }
              }}
              disabled={isRefreshing}
              className="flex items-center gap-1.5 text-[11px] font-bold text-white bg-white/15 hover:bg-white/25 px-3 py-1 rounded-lg border border-white/25 transition cursor-pointer disabled:opacity-60"
              title="Refresh dashboard data"
            >
              {isRefreshing ? (
                <FadeArc className="w-3.5 h-3.5 text-gold-300" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-gold-300" />
              )}
              <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            {(dateFilter !== 'all' || customStartDate || customEndDate) && (
              <button
                type="button"
                onClick={() => {
                  setDateFilter('all');
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                className="flex items-center gap-1 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 px-2.5 py-1 rounded-lg border border-rose-700 shadow-sm transition cursor-pointer"
                title="Reset filters to All"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Segmented Pill Group (Replaces native select) */}
          <div className="inline-flex flex-wrap items-center bg-black/30 backdrop-blur-md p-1.5 rounded-2xl border border-gold-400/30 shadow-inner gap-1">
            {[
              { id: 'all', label: 'All' },
              { id: 'custom', label: 'Custom Range', icon: <Calendar className="w-3 h-3" /> }
            ].map(tab => {
              const isActive = dateFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDateFilter(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all duration-200 cursor-pointer ${
                    isActive
                      ? 'bg-gradient-to-r from-gold-400 to-amber-500 text-burgundy-950 shadow-md shadow-amber-500/30 scale-[1.02]'
                      : 'text-rose-100/90 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Custom Date Range Picker Tray */}
          {dateFilter === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 bg-black/40 backdrop-blur-md border border-gold-400/40 rounded-xl px-3 py-2 text-xs animate-in fade-in slide-in-from-top-1 duration-200">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-gold-300">From:</span>
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomStartDate(val);
                    if (val && customEndDate && customEndDate < val) {
                      setCustomEndDate(val);
                    }
                  }}
                  className="bg-burgundy-950/90 border border-gold-400/40 text-white rounded-lg px-2.5 py-1 text-xs font-medium focus:ring-1 focus:ring-gold-400 focus:outline-hidden cursor-pointer"
                  style={{ colorScheme: 'dark' }}
                />
              </div>
              <span className="text-gold-400/70 font-bold">→</span>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-gold-300">To:</span>
                <input
                  type="date"
                  min={customStartDate || undefined}
                  value={customEndDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomEndDate(customStartDate && val && val < customStartDate ? customStartDate : val);
                  }}
                  className="bg-burgundy-950/90 border border-gold-400/40 text-white rounded-lg px-2.5 py-1 text-xs font-medium focus:ring-1 focus:ring-gold-400 focus:outline-hidden cursor-pointer"
                  style={{ colorScheme: 'dark' }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Dashboard KPI Cards */}
      {!isInitialLoadDone ? (
        <div className="space-y-6 animate-pulse" aria-label="Loading dashboard data">
          <div className={`grid grid-cols-1 ${isAdmin ? 'xl:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4'} gap-4`}>
            {Array.from({ length: isAdmin ? 3 : 4 }).map((_, gi) => (
              <div key={gi} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="h-3 w-36 bg-slate-200 rounded mb-4" />
                {isAdmin ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    {Array.from({ length: 4 }).map((__, ci) => (
                      <div key={ci} className="rounded-xl bg-slate-100 p-3 space-y-2.5 h-20">
                        <div className="h-3 w-20 bg-slate-200 rounded" />
                        <div className="h-6 w-12 bg-slate-200 rounded" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="h-7 w-16 bg-slate-200 rounded" />
                    <div className="h-2.5 w-28 bg-slate-100 rounded" />
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 h-72 rounded-2xl border border-slate-200 bg-white p-5" />
            <div className="lg:col-span-5 h-72 rounded-2xl border border-slate-200 bg-white p-5" />
          </div>
        </div>
      ) : isAdmin ? (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {[
            {
              heading: 'Database & Customers',
              dot: 'bg-burgundy-800',
              cards: statCards.slice(0, 4).map((c, i) => ({
                ...c,
                accent: ['border-l-burgundy-800', 'border-l-rose-700', 'border-l-amber-500', 'border-l-slate-700'][i],
                iconBg: ['bg-burgundy-50', 'bg-rose-50', 'bg-amber-50', 'bg-slate-100'][i]
              }))
            },
            {
              heading: 'Telecalling & Follow-ups',
              dot: 'bg-emerald-600',
              cards: statCards.slice(4, 8).map((c, i) => ({
                ...c,
                accent: ['border-l-blue-600', 'border-l-emerald-600', 'border-l-purple-600', 'border-l-amber-600'][i],
                iconBg: ['bg-blue-50', 'bg-emerald-50', 'bg-purple-50', 'bg-amber-50'][i]
              }))
            },
            {
              heading: 'Bank Logins & Disbursements',
              dot: 'bg-blue-700',
              cards: statCards.slice(8, 12).map((c, i) => ({
                ...c,
                accent: ['border-l-blue-700', 'border-l-emerald-700', 'border-l-amber-600', 'border-l-rose-600'][i],
                iconBg: ['bg-blue-50', 'bg-emerald-50', 'bg-amber-50', 'bg-rose-50'][i]
              }))
            }
          ].map((group) => (
            <div key={group.heading} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col">
              <div className="flex items-center gap-2 pb-3 mb-3 border-b border-slate-100">
                <span className={`w-2 h-2 rounded-full ${group.dot}`} />
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  {group.heading}
                </h3>
              </div>
              <div className="grid grid-cols-2 gap-2.5 flex-1">
                {group.cards.map((card, idx) => (
                  <div
                    key={idx}
                    onClick={() => {
                      if (card.onClick) card.onClick();
                      else if (card.link) navigate(card.link, { state: card.state });
                    }}
                    title={card.sub}
                    className={`group rounded-xl bg-slate-50/70 hover:bg-white p-3 border border-slate-200/80 border-l-4 ${card.accent} transition hover:shadow-sm ${
                      card.onClick || card.link ? 'cursor-pointer hover:-translate-y-0.5' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5 mb-1.5 min-w-0">
                      <span className="text-[11px] font-bold leading-tight text-slate-700 break-words">{card.title}</span>
                      <div className={`p-1 rounded-lg ${card.iconBg} shrink-0`}>{card.icon}</div>
                    </div>
                    <div className="flex items-baseline justify-between gap-1 min-w-0">
                      <div
                        className="text-xl xl:text-2xl font-black text-slate-900 tracking-tight tabular-nums truncate"
                        title={String(card.value)}
                      >
                        {typeof card.value === 'number' && card.value >= 10000000
                          ? `${(card.value / 10000000).toFixed(2).replace(/\.00$/, '')}Cr`
                          : typeof card.value === 'number' && card.value >= 100000
                          ? `${(card.value / 100000).toFixed(2).replace(/\.00$/, '')}L`
                          : typeof card.value === 'number' && card.value >= 10000
                          ? `${(card.value / 1000).toFixed(1).replace(/\.0$/, '')}K`
                          : card.value}
                      </div>
                      {(card.onClick || card.link) && (
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-burgundy-800 transition shrink-0" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-3">

          </div>

          <div className={`grid grid-cols-2 ${(isRM || isSalesManager) ? 'lg:grid-cols-4' : isOps ? 'sm:grid-cols-3 lg:grid-cols-3' : 'sm:grid-cols-3 lg:grid-cols-4'} gap-3`}>
            {statCards.map((card, idx) => (
              <div
                key={idx}
                onClick={() => {
                  if (card.onClick) card.onClick();
                  else if (card.link) navigate(card.link, { state: card.state });
                }}
                className={`rounded-2xl p-4 border transition hover:shadow-md ${card.color} ${card.onClick || card.link ? 'cursor-pointer hover:scale-[1.02]' : ''}`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-600 truncate">{card.title}</span>
                  <div className="p-1.5 rounded-xl bg-white shadow-sm shrink-0">{card.icon}</div>
                </div>
                <div className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">
                  {card.value}
                </div>
                <p className="text-[10px] text-slate-500 truncate mt-1">{card.sub}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Charts Section: 3 Comprehensive Visualizations */}
      {isInitialLoadDone && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Call Activity & Disbursements Bar Chart (7 cols) */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div>
              <h4 className="text-sm font-bold text-burgundy-900 font-corporate">
                {isSalesManager
                  ? 'Monthly Contacts Added & Disbursements'
                  : isRM
                  ? 'Monthly Calls & Disbursements'
                  : isOps
                  ? 'Monthly Bank Logins & Disbursements'
                  : 'Daily Telecalling Volume & Conversions'}
              </h4>
            
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-3 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <span className="h-2.5 w-2.5 rounded-full bg-burgundy-800"></span>
                  {isSalesManager ? 'Contacts Added' : isOps ? 'Bank Logins' : 'Total Calls'}
                </span>
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500"></span>
                  {(isRM || isSalesManager || isOps) ? 'Disbursements' : 'OK / Converted'}
                </span>
              </div>
            </div>
          </div>

          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={isRM ? actualMonthlyRMData : isSalesManager ? actualMonthlySMData : isOps ? actualMonthlyOpsData : callActivityData}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#F1ECE1" vertical={false} />
                <XAxis
                  dataKey={(isRM || isSalesManager || isOps) ? 'month' : 'day'}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val, name) => [val, name]}
                  contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
                <Bar
                  dataKey={isSalesManager ? 'contactsAdded' : isOps ? 'bankLogins' : 'calls'}
                  name={isSalesManager ? 'Contacts Added' : isOps ? 'Bank Logins' : 'Total Calls'}
                  fill="#79091D"
                  radius={[6, 6, 0, 0]}
                  barSize={22}
                />
                <Bar
                  dataKey={(isRM || isSalesManager || isOps) ? 'disbursed' : 'converted'}
                  name={(isRM || isSalesManager || isOps) ? 'Disbursements' : 'OK Outcomes'}
                  fill="#10B981"
                  radius={[6, 6, 0, 0]}
                  barSize={22}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Known vs Unknown Customer Donut Chart (5 cols) */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
          <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-burgundy-900 font-corporate">
                  {isSalesManager
                    ? 'Daily Activities Added Contacts'
                    : isRM && rmPieMode === 'actionCalls'
                    ? 'RM Actioned Calls Breakdown'
                    : 'Customer Database Distribution'}
                </h4>
                {dateFilter !== 'all' && (
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {dateFilter === 'today' ? 'Today' : (customStartDate && customEndDate ? `${formatDate(customStartDate)} – ${formatDate(customEndDate)}` : 'Custom Range')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {isSalesManager
                  ? (smPieMode === 'source' ? 'Contacts added by lead source in daily activities' : 'Contacts added in daily activities (Known vs Unknown)')
                  : isRM && rmPieMode === 'actionCalls'
                  ? 'Partition & classification performance'
                  : 'Master Database (Known vs Unknown)'}
              </p>
            </div>
            {isRM && (
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setRmPieMode('database')}
                  className={`px-2 py-0.5 rounded transition ${rmPieMode === 'database' ? 'bg-burgundy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  Database
                </button>
                <button
                  type="button"
                  onClick={() => setRmPieMode('actionCalls')}
                  className={`px-2 py-0.5 rounded transition ${rmPieMode === 'actionCalls' ? 'bg-burgundy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  My Calls
                </button>
              </div>
            )}
            {isSalesManager && (
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setSmPieMode('classification')}
                  className={`px-2 py-0.5 rounded transition ${smPieMode === 'classification' ? 'bg-burgundy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  Type
                </button>
                <button
                  type="button"
                  onClick={() => setSmPieMode('source')}
                  className={`px-2 py-0.5 rounded transition ${smPieMode === 'source' ? 'bg-burgundy-900 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  Source
                </button>
              </div>
            )}
          </div>

          <div className="h-56 w-full flex items-center justify-center">
            {totalActivePieValue === 0 ? (
              <div className="h-full w-full flex flex-col items-center justify-center text-center p-4">
                <div className="w-14 h-14 rounded-full bg-slate-50 border-2 border-dashed border-slate-200 flex items-center justify-center mb-2">
                  <Database className="w-6 h-6 text-slate-400" />
                </div>
                <span className="text-xs font-bold text-slate-600">No Records Loaded Yet</span>
                <span className="text-[11px] text-slate-400 max-w-xs mt-0.5">
                  {isSalesManager
                    ? 'Log contacts in Daily Activities to view your distribution pie chart'
                    : rmPieMode === 'database'
                    ? 'Upload Old Database contacts or add new numbers to view distribution'
                    : 'Action telecalling calls to view your performance breakdown'}
                </span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activePieData.filter(d => d.value > 0)}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={activePieData.filter(d => d.value > 0).length > 1 ? 4 : 0}
                    dataKey="value"
                  >
                    {activePieData.filter(d => d.value > 0).map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val, name) => [`${val} ${isSalesManager ? 'Contacts Added' : (rmPieMode === 'actionCalls' ? 'Calls' : 'Contacts')}`, name]}
                    contentStyle={{ backgroundColor: '#fff', borderRadius: '12px', border: '1px solid #e2e8f0', fontSize: '12px' }}
                  />
                  <Legend
                    iconType="circle"
                    formatter={(val) => <span className="text-slate-600 font-medium ml-1 mr-3">{val}</span>}
                    wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          {isSalesManager ? (
            <div className="grid grid-cols-2 gap-2 text-center text-xs pt-2 border-t border-slate-100">
              <div className="p-2 rounded-xl bg-emerald-50">
                <span className="text-[10px] text-emerald-800 font-bold block uppercase">
                  {smPieMode === 'source' ? 'Reference + Bills' : 'Known Contacts'}
                </span>
                <span className="font-extrabold text-sm text-emerald-950">
                  {smPieMode === 'source' ? `${smActivitiesRef + smActivitiesBills} Leads` : `${smActivitiesKnown} Contacts`}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-purple-50">
                <span className="text-[10px] text-purple-800 font-bold block uppercase">
                  {smPieMode === 'source' ? 'Open Source / Activities' : 'Unknown Contacts'}
                </span>
                <span className="font-extrabold text-sm text-purple-950">
                  {smPieMode === 'source' ? `${smActivitiesOpen + smActivitiesActivities + smActivitiesOther} Leads` : `${smActivitiesUnknown} Contacts`}
                </span>
              </div>
            </div>
          ) : isRM && rmPieMode === 'actionCalls' ? (
            <div className="grid grid-cols-2 gap-2 text-center text-xs pt-2 border-t border-slate-100">
              <div className="p-2 rounded-xl bg-burgundy-50">
                <span className="text-[10px] text-burgundy-800 font-bold block uppercase">Known Calls</span>
                <span className="font-extrabold text-sm text-burgundy-950">{actionCallsKnown} Calls</span>
              </div>
              <div className="p-2 rounded-xl bg-gold-50">
                <span className="text-[10px] text-amber-800 font-bold block uppercase">Unknown Calls</span>
                <span className="font-extrabold text-sm text-amber-950">{actionCallsUnknown} Calls</span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2 text-center text-xs pt-2 border-t border-slate-100">
              <div className="p-2 rounded-xl bg-burgundy-50">
                <span className="text-[10px] text-burgundy-800 font-bold block uppercase">Known Contacts</span>
                <span className="font-extrabold text-sm text-burgundy-950">{knownCount} Contacts</span>
              </div>
              <div className="p-2 rounded-xl bg-gold-50">
                <span className="text-[10px] text-amber-800 font-bold block uppercase">Unknown Leads</span>
                <span className="font-extrabold text-sm text-amber-950">{unknownCount} Leads</span>
              </div>
            </div>
          )}
        </div>

        {/* Monthly Performance & Case Volume Chart (Full width) */}
        <div className="lg:col-span-12 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
            <div>
              <h4 className="text-sm font-bold text-burgundy-900 font-corporate">
                {isRM
                  ? 'Monthly Disbursements & Telecalling Trend'
                  : isSalesManager
                  ? 'Monthly Disbursements & Activity Trend'
                  : isOps
                  ? 'Monthly Disbursements & Bank Login Trend'
                  : 'Monthly Performance & Sanction Growth'}
              </h4>
             
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200">
                {(isRM || isSalesManager || isOps)
                  ? `Total Disbursed: ${totalDisbursedAmount >= 10000000 ? `₹${(totalDisbursedAmount / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr` : `₹${Math.round(totalDisbursedAmount / 100000).toLocaleString('en-IN')} Lakhs`} (${totalDisbursedCount} Cases)`
                  : `Total Disbursed: ${formatCurrency(totalDisbursedAmount + approvedVolume)} (${totalDisbursedCount} Disbursed)`}
              </span>
            </div>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyPerformanceData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorAmount" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D9A52E" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#D9A52E" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorApproved" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#79091D" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#79091D" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorDisbursed" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#10B981" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1ECE1" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val, name) => [name.includes('Lakhs') ? `₹${val} Lakhs` : val, name]}
                  contentStyle={{ backgroundColor: '#FFFFFF', borderRadius: '12px', border: '1px solid #E2E8F0', fontSize: '12px' }}
                />
                <Area type="monotone" dataKey="amountLakhs" name={(isRM || isSalesManager || isOps) ? 'Disbursed Amount (₹ Lakhs)' : 'Amount (₹ Lakhs)'} stroke="#D9A52E" strokeWidth={2.5} fillOpacity={1} fill="url(#colorAmount)" />
                {isRM ? (
                  <>
                    <Area type="monotone" dataKey="calls" name="Total Calls" stroke="#79091D" strokeWidth={2} fillOpacity={1} fill="url(#colorApproved)" />
                    <Area type="monotone" dataKey="disbursed" name="Disbursed Cases" stroke="#10B981" strokeWidth={2} fillOpacity={1} fill="url(#colorDisbursed)" />
                  </>
                ) : isSalesManager ? (
                  <>
                    <Area type="monotone" dataKey="contactsAdded" name="Contacts Added" stroke="#79091D" strokeWidth={2} fillOpacity={1} fill="url(#colorApproved)" />
                    <Area type="monotone" dataKey="disbursed" name="Disbursed Cases" stroke="#10B981" strokeWidth={2} fillOpacity={1} fill="url(#colorDisbursed)" />
                  </>
                ) : isOps ? (
                  <>
                    <Area type="monotone" dataKey="bankLogins" name="Bank Logins" stroke="#79091D" strokeWidth={2} fillOpacity={1} fill="url(#colorApproved)" />
                    <Area type="monotone" dataKey="disbursed" name="Disbursed Cases" stroke="#10B981" strokeWidth={2} fillOpacity={1} fill="url(#colorDisbursed)" />
                  </>
                ) : (
                  <Area type="monotone" dataKey="approved" name={isAdmin ? 'Disbursements' : 'Approved Cases'} stroke="#79091D" strokeWidth={2} fillOpacity={1} fill="url(#colorApproved)" />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      )}

      {/* Tables Section: Recent Activities & Pending Follow-ups (Hidden for RM, Sales Manager, Ops, and Admin) */}
      {isInitialLoadDone && !isRM && !isSalesManager && !isOps && !isAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Pending Follow-ups Action List (6 cols) */}
          <div className="lg:col-span-6 rounded-2xl border border-amber-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-amber-700" />
                <h4 className="text-sm font-bold text-slate-900 font-corporate">
                  Pending Follow-up Queue ({pendingFollowUps.length})
                </h4>
              </div>
              {pendingFollowUps.length > 0 && (
                <button
                  onClick={() => setShowFollowUpModal(true)}
                  className="text-xs font-bold text-burgundy-800 hover:underline"
                >
                  Open Full Modal →
                </button>
              )}
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {pendingFollowUps.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400 italic">
                  No pending follow-ups currently scheduled.
                </div>
              ) : (
                pendingFollowUps.slice(0, 5).map(c => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-[#FAF6EF]/60 hover:bg-[#FAF6EF] transition"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{c.name}</span>
                        <span className="text-[10px] text-burgundy-900 bg-burgundy-50 px-1.5 py-0.5 rounded font-semibold border border-burgundy-100">
                          {formatMobileNumber(c.mobile)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">
                        {c.business || c.city} • <span className="text-amber-800 font-medium">Due: {formatDate(c.reminderDate)}</span>
                      </div>
                      {c.reminderRemark && (
                        <div className="text-[10px] text-slate-600 italic mt-0.5 truncate max-w-xs">
                          "{c.reminderRemark}"
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setSelectedCustDetail(c)}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white border border-slate-200 px-2.5 py-1.5 rounded-lg"
                      >
                        View
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Recent Field Activities for Sales Manager / Admin */}
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-3">
              <h4 className="text-sm font-bold text-slate-900 font-corporate flex items-center gap-2">
                <span>Recent Field Activities & Lead Submissions</span>
                {isSalesManager && <span className="text-burgundy-900 text-xs font-semibold ml-1.5">(Your Submissions)</span>}
              </h4>
              <span className="text-xs font-semibold text-slate-500">Latest 5</span>
            </div>

            <div className="space-y-2.5 max-h-72 overflow-y-auto">
              {scopedActivities.length === 0 ? (
                <div className="text-center py-6 text-xs text-slate-400 italic">
                  No recent field submissions logged.
                </div>
              ) : (
                scopedActivities.slice(0, 5).map(act => (
                  <div
                    key={act.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900">{act.customerName}</span>
                        <span className="text-[10px] uppercase font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          {act.source}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatMobileNumber(act.mobile)} • By <span className="font-semibold text-slate-700">{act.submittedByName}</span>
                      </div>
                      <div
                        className={`text-[10px] font-medium ${
                          act.customerType === 'unknown' || act.classifiedTo?.toLowerCase().includes('unknown')
                            ? 'text-amber-700'
                            : 'text-emerald-800'
                        }`}
                      >
                        Auto Classified: {act.classifiedTo}
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 block">{formatDate(act.submissionDate)}</span>
                      <span className="text-[10px] text-slate-500">{act.submissionTime}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <CaseSubmissionModal
        isOpen={isCaseModalOpen}
        onClose={() => setIsCaseModalOpen(false)}
      />

      {selectedCustDetail && (
        <CustomerDetailModal
          customer={selectedCustDetail}
          onClose={() => setSelectedCustDetail(null)}
        />
      )}
    </div>
  );
};
