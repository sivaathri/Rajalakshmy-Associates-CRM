import React, { createContext, useContext, useState, useEffect } from 'react';
import { useAuth, isOpsOrAdmin } from './AuthContext';
import { formatDateDDMMYYYY, formatMobileNumber, isSundayDate, isHolidayDate, getHolidayForDate, getISTDateDDMMYYYY, getISTDateISO, formatISTTime, extractMobileFromRow, extractIndianMobile10 } from '../utils/formatters';
import { compressUploadFile, formatDocBytes } from '../utils/documentUtils';
import { api } from '../services/api';
import { initSocketClient, getSocket } from '../services/socket';
import { emitDomainChange } from '../utils/liveSync';

const normalizeRecordContacts = (item) => {
  if (!item || typeof item !== 'object') return item;
  const updated = { ...item };
  if (item.mobile) updated.mobile = formatMobileNumber(item.mobile);
  if (item.altMobile) updated.altMobile = formatMobileNumber(item.altMobile);
  return updated;
};

const CRMContext = createContext({});

const STORAGE_KEYS = {
  CUSTOMERS: 'rajalakshmy_customers_v2',
  CALLS: 'rajalakshmy_calls_v2',
  ACTIVITIES: 'rajalakshmy_activities_v2',
  PERFORMANCE: 'rajalakshmy_performance_v2',
  RESIGNATIONS: 'rajalakshmy_resignations_v2',
  ADVANCES: 'rajalakshmy_advances_v2',
  ATTENDANCE: 'rajalakshmy_attendance_v2',
  ENQUIRIES: 'rajalakshmy_enquiries_v2',
  LEADS: 'rajalakshmy_leads_v2',
  BANK_LOGINS: 'rajalakshmy_bank_logins_v2',
  LEAVES: 'rajalakshmy_leaves_v2',
  EMPLOYEES: 'rajalakshmy_employees_v2',
  HOLIDAYS: 'rajalakshmy_holidays_v1',
  REGULARIZATIONS: 'rajalakshmy_regularizations_v1',
  CALL_LOCKS: 'rajalakshmy_call_locks_v1',
  AUDIT_TRAIL: 'rajalakshmy_audit_trail_v1'
};

const getClean10Digits = (num) => String(num || '').replace(/\D/g, '').slice(-10);

// TODO (Node.js Backend Migration): Replace localStorage call locks + storage event sync with:
// 1. Atomic DB/Redis lock (e.g. locked_by + lock_expires_at, 45s TTL) on contact selection
// 2. Socket.IO real-time sync (lead:locked, lead:released, lead:saved) & socket disconnect auto-release
// 3. 15s server heartbeat & server-side per-RM round-robin queue ordering
const CALL_LOCK_TTL_MS = 45000; // 45s auto-expiry if app closes unexpectedly without firing beforeunload
const SESSION_ID = `SES-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const pruneExpiredCallLocks = (locksObj) => {
  const now = Date.now();
  const cleaned = {};
  Object.entries(locksObj || {}).forEach(([custId, lock]) => {
    if (lock && lock.userId && typeof lock.lockedAt === 'number' && (now - lock.lockedAt) < CALL_LOCK_TTL_MS) {
      cleaned[custId] = lock;
    }
  });
  return cleaned;
};

const readCallLocksFromStorage = () => {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEYS.CALL_LOCKS);
    return saved ? pruneExpiredCallLocks(JSON.parse(saved)) : {};
  } catch {
    return {};
  }
};

const writeCallLocksToStorage = (locksObj) => {
  try {
    sessionStorage.setItem(STORAGE_KEYS.CALL_LOCKS, JSON.stringify(locksObj));
  } catch (e) {
    console.warn('Could not persist call locks:', e);
  }
};

// Sequential ID helper starting from 1 (supports 1,00,000+ records cleanly)
const getNextSequentialLocalId = (list, prefix) => {
  let maxNum = 0;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}-(\\d+)$`, 'i');
  (list || []).forEach(item => {
    const candidates = [item?.id, item?.customerId, item?.databaseId, item?.loginId];
    candidates.forEach(val => {
      if (val && typeof val === 'string') {
        const m = val.match(re);
        if (m) {
          const num = parseInt(m[1], 10);
          if (!isNaN(num) && num > maxNum) maxNum = num;
        }
      }
    });
  });
  return `${prefix}-${maxNum + 1}`;
};

// Helper to guarantee strictly unique IDs while preserving DB-X vs RA-CUST-X distinction:
// - Database contacts use DB-1, DB-2... (customerId stays empty/null until Bank Login)
// - Official logged-in customers use RA-CUST-1, RA-CUST-2... mapped with databaseId
export const ensureUniqueCustomerIds = (customerList) => {
  const seenIds = new Set();
  let maxDbNum = 0;
  let maxCustNum = 0;

  const normalizedList = (customerList || []).filter(Boolean).map(c => {
    let item = { ...c };
    const isOff = Boolean(item.isCustomer) && String(item.customerId || item.id || '').startsWith('RA-CUST-');
    const databaseId = item.databaseId || (!String(item.id || '').startsWith('RA-CUST-') ? item.id : null);

    item.isCustomer = isOff;
    item.databaseId = databaseId || null;
    item.customerId = isOff ? (item.customerId || item.id) : null;

    if (item.city === 'Chennai' && !item.address && (item.submittedBy || item.referenceFrom)) {
      item.city = '';
      item.state = '';
    }
    return item;
  });

  normalizedList.forEach(c => {
    [c.id, c.databaseId].forEach(val => {
      if (val && typeof val === 'string') {
        const m = val.match(/^DB-(\d+)$/i);
        if (m) {
          const num = parseInt(m[1], 10);
          if (!isNaN(num) && num > maxDbNum) maxDbNum = num;
        }
      }
    });
    [c.id, c.customerId].forEach(val => {
      if (val && typeof val === 'string') {
        const m = val.match(/^RA-CUST-(\d+)$/i);
        if (m) {
          const num = parseInt(m[1], 10);
          if (!isNaN(num) && num > maxCustNum) maxCustNum = num;
        }
      }
    });
  });

  return normalizedList.map(c => {
    if (!c.id || seenIds.has(c.id)) {
      if (c.isCustomer) {
        maxCustNum += 1;
        const assignedId = `RA-CUST-${maxCustNum}`;
        seenIds.add(assignedId);
        return { ...c, id: assignedId, customerId: c.customerId || assignedId };
      } else {
        maxDbNum += 1;
        const assignedDbId = `DB-${maxDbNum}`;
        seenIds.add(assignedDbId);
        return { ...c, id: assignedDbId, databaseId: c.databaseId || assignedDbId, customerId: null };
      }
    }
    seenIds.add(c.id);
    return c;
  });
};

export const CRMProvider = ({ children }) => {
  const { currentUser, showToast, updateCurrentUser } = useAuth();

  // Guard: Only Admin and Ops roles are allowed to edit or delete records across all menus
  const checkCanEditOrDelete = (actionLabel = 'perform this action') => {
    if (!isOpsOrAdmin(currentUser)) {
      showToast(`Permission denied: Only Admin and Ops roles can ${actionLabel}`, 'error');
      return false;
    }
    return true;
  };

  // Clear all cached local storage data to ensure pure live MySQL synchronization
  useEffect(() => {
    try {
      const keysToClear = [
        'rajalakshmy_customers_v1', 'rajalakshmy_customers_v2',
        'rajalakshmy_calls_v1', 'rajalakshmy_calls_v2',
        'rajalakshmy_activities_v1', 'rajalakshmy_activities_v2',
        'rajalakshmy_performance_v1', 'rajalakshmy_performance_v2',
        'rajalakshmy_resignations_v1', 'rajalakshmy_resignations_v2',
        'rajalakshmy_advances_v1', 'rajalakshmy_advances_v2',
        'rajalakshmy_attendance_v1', 'rajalakshmy_attendance_v2',
        'rajalakshmy_enquiries_v1', 'rajalakshmy_enquiries_v2',
        'rajalakshmy_leads_v1', 'rajalakshmy_leads_v2',
        'rajalakshmy_bank_logins_v1', 'rajalakshmy_bank_logins_v2',
        'rajalakshmy_leaves_v1', 'rajalakshmy_leaves_v2',
        'rajalakshmy_audit_trail_v1', 'rajalakshmy_audit_trail_v2',
        'rajalakshmy_regularizations_v1', 'rajalakshmy_regularizations_v2',
        'rajalakshmy_employees_v1', 'rajalakshmy_employees_v2'
      ];
      keysToClear.forEach(k => localStorage.removeItem(k));
    } catch (e) {
      console.warn('Could not clear cached storage keys:', e);
    }
  }, []);

  // Pure React state hydrated exclusively from MySQL Database
  const [customers, setCustomers] = useState([]);
  const [calls, setCalls] = useState([]);
  const [activities, setActivities] = useState([]);
  const [performanceCases, setPerformanceCases] = useState([]);
  const [resignations, setResignations] = useState([]);
  const [advanceAmounts, setAdvanceAmounts] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [enquiries, setEnquiries] = useState([]);
  const [leads, setLeads] = useState([]);
  const [bankLogins, setBankLogins] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [regularizations, setRegularizations] = useState([]);
  const [auditTrail, setAuditTrail] = useState([]);
  const [dbNotifications, setDbNotifications] = useState([]);
  const [liveNotifications, setLiveNotifications] = useState([]);
  const [isInitialLoadDone, setIsInitialLoadDone] = useState(false);
  const [isAttendanceLoaded, setIsAttendanceLoaded] = useState(false);

  const recordLifecycleEvent = (eventData = {}) => {
    const now = new Date();
    const dateStr = eventData.date || getISTDateISO(now.getTime());
    const timeStr = eventData.time || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const entry = {
      id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: eventData.timestamp || now.toISOString(),
      date: dateStr,
      time: timeStr,
      mobile: eventData.mobile || '',
      cleanMobile: getClean10Digits(eventData.mobile),
      customerId: eventData.customerId || '',
      leadId: eventData.leadId || '',
      loginId: eventData.loginId || '',
      customerName: eventData.customerName || '',
      stage: eventData.stage || 'System',
      action: eventData.action || 'Updated',
      fromStatus: eventData.fromStatus || '',
      toStatus: eventData.toStatus || '',
      actorId: eventData.actorId || currentUser?.id || 'SYSTEM',
      actorName: eventData.actorName || currentUser?.name || 'System',
      actorRole: eventData.actorRole || currentUser?.role || '',
      assigneeId: eventData.assigneeId || '',
      assigneeName: eventData.assigneeName || '',
      assigneeRole: eventData.assigneeRole || '',
      bankName: eventData.bankName || '',
      loanAmount: eventData.loanAmount || '',
      reason: eventData.reason || '',
      details: eventData.details || ''
    };
    setAuditTrail(prev => [entry, ...prev]);
    return entry;
  };

  // Staff & Personnel State (Hydrated exclusively from MySQL Database — no static mock data)
  const [employees, setEmployees] = useState([]);

  // Active call state for RM telecalling
  const [activeCallContact, setActiveCallContact] = useState(null);
  const [isCallingModalOpen, setIsCallingModalOpen] = useState(false);
  const [callLocks, setCallLocks] = useState({});

  // Periodically prune expired locks & release any lock on tab/window unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      const sock = getSocket();
      if (sock && sock.connected) {
        sock.emit('call:release', { userId: currentUser?.id, sessionId: SESSION_ID });
      }
    };

    const expiryInterval = setInterval(() => {
      setCallLocks(prev => {
        const latest = pruneExpiredCallLocks(prev);
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(latest);
        if (prevKeys.length === nextKeys.length && prevKeys.every(k => prev[k]?.lockedAt === latest[k]?.lockedAt)) {
          return prev;
        }
        return latest;
      });
    }, 15000);

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);

    return () => {
      clearInterval(expiryInterval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
    };
  }, [currentUser?.id]);

  // Release any lock held by this window session whenever user logs out or switches accounts
  useEffect(() => {
    const sock = getSocket();
    if (sock && sock.connected) {
      sock.emit('call:release', { sessionId: SESSION_ID });
    }
    setCallLocks(prev => {
      const next = { ...prev };
      let changed = false;
      Object.keys(next).forEach(custId => {
        if (next[custId]?.sessionId === SESSION_ID && next[custId]?.userId !== currentUser?.id) {
          delete next[custId];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [currentUser?.id]);

  const applyAttendanceResponse = React.useCallback((attRes) => {
    if (attRes && attRes.success && Array.isArray(attRes.data)) {
      setAttendance(attRes.data.filter(a => a && !isSundayDate(a.date)));
      setIsAttendanceLoaded(true);
      return true;
    }
    return false;
  }, []);

  const activeUserIdRef = React.useRef(currentUser?.id || null);
  activeUserIdRef.current = currentUser?.id || null;
  const hydratedUserIdRef = React.useRef(null);
  const initialHydrationPromiseRef = React.useRef(null);
  const inFlightMenuRef = React.useRef({});

  const applyInitialStatePayload = React.useCallback((data = {}) => {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.employees)) {
      setEmployees(data.employees.map(normalizeRecordContacts));
    }
    if (Array.isArray(data.customers)) {
      setCustomers(ensureUniqueCustomerIds(data.customers));
    }
    if (Array.isArray(data.bankLogins)) {
      setBankLogins(data.bankLogins);
    }
    if (Array.isArray(data.leads)) {
      setLeads(data.leads);
    }
    if (Array.isArray(data.calls)) {
      setCalls(data.calls);
    }
    if (Array.isArray(data.dailyActivities)) {
      setActivities(data.dailyActivities);
    }
    if (Array.isArray(data.attendance)) {
      applyAttendanceResponse({ success: true, data: data.attendance });
    }
    if (Array.isArray(data.leaves)) {
      setLeaves(data.leaves);
    }
    if (Array.isArray(data.regularizations)) {
      setRegularizations(data.regularizations);
    }
    if (Array.isArray(data.advanceAmounts)) {
      setAdvanceAmounts(data.advanceAmounts);
    }
    if (Array.isArray(data.resignations)) {
      setResignations(data.resignations);
    }
    if (Array.isArray(data.performanceCases)) {
      setPerformanceCases(data.performanceCases.map(normalizePerformanceCase));
    }
    if (Array.isArray(data.holidays)) {
      setHolidays(data.holidays);
    }
    if (Array.isArray(data.notifications)) {
      setDbNotifications(data.notifications);
    }
  }, [applyAttendanceResponse]);

  const ensureInitialHydration = React.useCallback(async (userId) => {
    if (!userId) return false;
    if (initialHydrationPromiseRef.current?.userId === userId) {
      return initialHydrationPromiseRef.current.promise;
    }

    const promise = (async () => {
      try {
        // Fast single-roundtrip hydration via /api/init (avoids multi-request proxy bursts on login)
        const initRes = await api.init.getInitialState().catch(() => null);
        if (activeUserIdRef.current !== userId) return false;

        if (initRes && initRes.success && initRes.data) {
          applyInitialStatePayload(initRes.data);
          hydratedUserIdRef.current = userId;
          setIsInitialLoadDone(true);
          return true;
        }

        // Fallback staged hydration if /api/init fails
        const [attRes, holRes, loginsRes, custRes, callsRes, actRes, perfRes] = await Promise.all([
          api.attendance.getAll().catch(() => null),
          api.holidays.getAll().catch(() => null),
          api.bankLogins.getAll().catch(() => null),
          api.customers.getAll().catch(() => null),
          api.telecalling.getAllCalls().catch(() => null),
          api.dailyActivities.getAll().catch(() => null),
          api.performance.getAll().catch(() => null)
        ]);
        if (activeUserIdRef.current !== userId) return false;

        const attLoaded = applyAttendanceResponse(attRes);
        if (holRes && holRes.success && Array.isArray(holRes.data)) setHolidays(holRes.data);
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) setBankLogins(loginsRes.data);
        if (custRes && custRes.success && Array.isArray(custRes.data)) setCustomers(ensureUniqueCustomerIds(custRes.data));
        if (callsRes && callsRes.success && Array.isArray(callsRes.data)) setCalls(callsRes.data);
        if (actRes && actRes.success && Array.isArray(actRes.data)) setActivities(actRes.data);
        if (perfRes && perfRes.success && Array.isArray(perfRes.data)) setPerformanceCases(perfRes.data.map(normalizePerformanceCase));

        const [notifRes, levRes, advRes, regRes, leadsRes, resigRes, usersRes] = await Promise.all([
          api.notifications.getAll().catch(() => null),
          api.leaves.getAll().catch(() => null),
          api.advances.getAll().catch(() => null),
          api.regularizations.getAll().catch(() => null),
          api.leads.getAll().catch(() => null),
          api.resignations.getAll().catch(() => null),
          api.users.getAll().catch(() => null)
        ]);
        if (activeUserIdRef.current !== userId) return false;

        if (notifRes && notifRes.success && Array.isArray(notifRes.data)) setDbNotifications(notifRes.data);
        if (levRes && levRes.success && Array.isArray(levRes.data)) setLeaves(levRes.data);
        if (advRes && advRes.success && Array.isArray(advRes.data)) setAdvanceAmounts(advRes.data);
        if (regRes && regRes.success && Array.isArray(regRes.data)) setRegularizations(regRes.data);
        if (leadsRes && leadsRes.success && Array.isArray(leadsRes.data)) setLeads(leadsRes.data);
        if (resigRes && resigRes.success && Array.isArray(resigRes.data)) setResignations(resigRes.data);
        if (usersRes && usersRes.success && Array.isArray(usersRes.data)) setEmployees(usersRes.data.map(normalizeRecordContacts));

        const anyCoreSuccess = Boolean(
          attLoaded ||
          (custRes && custRes.success) ||
          (holRes && holRes.success) ||
          (loginsRes && loginsRes.success) ||
          (callsRes && callsRes.success)
        );
        if (anyCoreSuccess) {
          hydratedUserIdRef.current = userId;
          setIsInitialLoadDone(true);
        }
        return anyCoreSuccess;
      } finally {
        if (initialHydrationPromiseRef.current?.promise === promise) {
          initialHydrationPromiseRef.current = null;
        }
      }
    })();

    initialHydrationPromiseRef.current = { userId, promise };
    return promise;
  }, [applyAttendanceResponse, applyInitialStatePayload]);

  // Modular Menu-Specific MySQL API Hydration (hits only the selected sidebar menu API)
  const refreshMenuData = React.useCallback(async (pathname = '') => {
    const rawPath = pathname || (typeof window !== 'undefined' ? (window.location.hash.replace('#', '') || window.location.pathname) : '');
    const path = rawPath.toLowerCase();
    const uid = activeUserIdRef.current;

    if (uid && hydratedUserIdRef.current !== uid) {
      const ok = await ensureInitialHydration(uid);
      if (ok && (path.startsWith('/dashboard') || path === '/' || path === '')) {
        return;
      }
    }

    if (inFlightMenuRef.current[path]) {
      return inFlightMenuRef.current[path];
    }

    const run = (async () => {
    try {
      if (path.startsWith('/daily-activities')) {
        const res = await api.dailyActivities.getAll();
        if (res && res.success && Array.isArray(res.data)) {
          setActivities(res.data);
        }
      } else if (path.startsWith('/attendance') || path.startsWith('/approve-leaves')) {
        const [attRes, levRes, regRes, holRes] = await Promise.all([
          api.attendance.getAll().catch(() => null),
          api.leaves.getAll().catch(() => null),
          api.regularizations.getAll().catch(() => null),
          api.holidays.getAll().catch(() => null)
        ]);
        applyAttendanceResponse(attRes);
        if (levRes && levRes.success && Array.isArray(levRes.data)) {
          setLeaves(levRes.data);
        }
        if (regRes && regRes.success && Array.isArray(regRes.data)) {
          setRegularizations(regRes.data);
        }
        if (holRes && holRes.success && Array.isArray(holRes.data)) {
          setHolidays(holRes.data);
        }
      } else if (path.startsWith('/customers')) {
        const res = await api.customers.getAll();
        if (res && res.success && Array.isArray(res.data)) {
          setCustomers(ensureUniqueCustomerIds(res.data));
        }
      } else if (path === '/telecalling-customers') {
        const custRes = await api.customers.getAll().catch(() => null);
        if (custRes && custRes.success && Array.isArray(custRes.data)) {
          setCustomers(ensureUniqueCustomerIds(custRes.data));
        }
      } else if (path === '/telecalling-queue') {
        const [custRes, leadsRes] = await Promise.all([
          api.customers.getAll().catch(() => null),
          api.leads.getAll().catch(() => null)
        ]);
        if (custRes && custRes.success && Array.isArray(custRes.data)) {
          setCustomers(ensureUniqueCustomerIds(custRes.data));
        }
        if (leadsRes && leadsRes.success && Array.isArray(leadsRes.data)) {
          setLeads(leadsRes.data);
        }
      } else if (path === '/telecalling-calls') {
        const callsRes = await api.telecalling.getAllCalls().catch(() => null);
        if (callsRes && callsRes.success && Array.isArray(callsRes.data)) {
          setCalls(callsRes.data);
        }
      } else if (path.startsWith('/telecalling')) {
        const [custRes, callsRes, leadsRes, loginsRes, usersRes] = await Promise.all([
          api.customers.getAll().catch(() => null),
          api.telecalling.getAllCalls().catch(() => null),
          api.leads.getAll().catch(() => null),
          api.bankLogins.getAll().catch(() => null),
          api.users.getAll().catch(() => null)
        ]);
        if (custRes && custRes.success && Array.isArray(custRes.data)) {
          setCustomers(ensureUniqueCustomerIds(custRes.data));
        }
        if (callsRes && callsRes.success && Array.isArray(callsRes.data)) {
          setCalls(callsRes.data);
        }
        if (leadsRes && leadsRes.success && Array.isArray(leadsRes.data)) {
          setLeads(leadsRes.data);
        }
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) {
          setBankLogins(loginsRes.data);
        }
        if (usersRes && usersRes.success && Array.isArray(usersRes.data)) {
          setEmployees(usersRes.data.map(normalizeRecordContacts));
        }
      } else if (path.startsWith('/notifications')) {
        const [notifRes, custRes, loginsRes, advRes, levRes, regRes, holRes] = await Promise.all([
          api.notifications.getAll().catch(() => null),
          api.customers.getAll().catch(() => null),
          api.bankLogins.getAll().catch(() => null),
          api.advances.getAll().catch(() => null),
          api.leaves.getAll().catch(() => null),
          api.regularizations.getAll().catch(() => null),
          api.holidays.getAll().catch(() => null)
        ]);
        if (notifRes && notifRes.success && Array.isArray(notifRes.data)) {
          setDbNotifications(notifRes.data);
        }
        if (custRes && custRes.success && Array.isArray(custRes.data)) {
          setCustomers(ensureUniqueCustomerIds(custRes.data));
        }
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) {
          setBankLogins(loginsRes.data);
        }
        if (advRes && advRes.success && Array.isArray(advRes.data)) {
          setAdvanceAmounts(advRes.data);
        }
        if (levRes && levRes.success && Array.isArray(levRes.data)) {
          setLeaves(levRes.data);
        }
        if (regRes && regRes.success && Array.isArray(regRes.data)) {
          setRegularizations(regRes.data);
        }
        if (holRes && holRes.success && Array.isArray(holRes.data)) {
          setHolidays(holRes.data);
        }
      } else if (path.startsWith('/database') || path.startsWith('/customer-database')) {
        const res = await api.customers.getAll().catch(() => null);
        if (res && res.success && Array.isArray(res.data)) {
          setCustomers(ensureUniqueCustomerIds(res.data));
        }
      } else if (path.startsWith('/ok-field-visits')) {
        const [custRes, leadsRes, loginsRes] = await Promise.all([
          api.customers.getAll().catch(() => null),
          api.leads.getAll().catch(() => null),
          api.bankLogins.getAll().catch(() => null)
        ]);
        if (custRes && custRes.success && Array.isArray(custRes.data)) {
          setCustomers(ensureUniqueCustomerIds(custRes.data));
        }
        if (leadsRes && leadsRes.success && Array.isArray(leadsRes.data)) {
          setLeads(leadsRes.data);
        }
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) {
          setBankLogins(loginsRes.data);
        }
      } else if (path.startsWith('/bank-logins') || path.startsWith('/logins')) {
        const res = await api.bankLogins.getAll();
        if (res && res.success && Array.isArray(res.data)) {
          setBankLogins(res.data);
        }
      } else if (path.startsWith('/assigned-leads') || path.startsWith('/leads')) {
        const res = await api.leads.getAll();
        if (res && res.success && Array.isArray(res.data)) {
          setLeads(res.data);
        }
      } else if (path.startsWith('/performance')) {
        const [perfRes, loginsRes] = await Promise.all([
          api.performance.getAll().catch(() => null),
          api.bankLogins.getAll().catch(() => null)
        ]);
        if (perfRes && perfRes.success && Array.isArray(perfRes.data)) {
          setPerformanceCases(perfRes.data.map(normalizePerformanceCase));
        }
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) {
          setBankLogins(loginsRes.data);
        }
      } else if (path.startsWith('/resignation')) {
        const res = await api.resignations.getAll();
        if (res && res.success && Array.isArray(res.data)) {
          setResignations(res.data);
        }
      } else if (path.startsWith('/advance')) {
        const res = await api.advances.getAll();
        if (res && res.success && Array.isArray(res.data)) {
          setAdvanceAmounts(res.data);
        }
      } else if (path.startsWith('/users') || path.startsWith('/user-management')) {
        const roleLower = String(currentUser?.role || '').trim().toLowerCase();
        const canReadTelecalling = ['admin', 'manager', 'rm'].includes(roleLower);
        const canReadDailyActivities = ['admin', 'manager', 'sales manager'].includes(roleLower);
        const [usersRes, callsRes, actRes, loginsRes, attRes, advRes, levRes, regRes] = await Promise.all([
          api.users.getAll().catch(() => null),
          canReadTelecalling ? api.telecalling.getAllCalls().catch(() => null) : Promise.resolve(null),
          canReadDailyActivities ? api.dailyActivities.getAll().catch(() => null) : Promise.resolve(null),
          api.bankLogins.getAll().catch(() => null),
          api.attendance.getAll().catch(() => null),
          api.advances.getAll().catch(() => null),
          api.leaves.getAll().catch(() => null),
          api.resignations.getAll().catch(() => null)
        ]);
        if (usersRes && usersRes.success && Array.isArray(usersRes.data)) {
          setEmployees(usersRes.data.map(normalizeRecordContacts));
        }
        if (callsRes && callsRes.success && Array.isArray(callsRes.data)) {
          setCalls(callsRes.data);
        }
        if (actRes && actRes.success && Array.isArray(actRes.data)) {
          setActivities(actRes.data);
        }
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) {
          setBankLogins(loginsRes.data);
        }
        applyAttendanceResponse(attRes);
        if (advRes && advRes.success && Array.isArray(advRes.data)) {
          setAdvanceAmounts(advRes.data);
        }
        if (levRes && levRes.success && Array.isArray(levRes.data)) {
          setLeaves(levRes.data);
        }
        if (regRes && regRes.success && Array.isArray(regRes.data)) {
          setResignations(regRes.data);
        }
      } else if (path.startsWith('/dashboard') || path === '/' || path === '') {
        // Dashboard & Sidebar hydration: attendance, customers, telecalls, activities, bank logins, performance, leaves, advances, regularizations & holidays
        const roleLower = String(currentUser?.role || '').trim().toLowerCase();
        const canReadTelecalling = ['admin', 'manager', 'rm'].includes(roleLower);
        const canReadDailyActivities = ['admin', 'manager', 'sales manager'].includes(roleLower);
        const [attRes, custRes, holRes, loginsRes, callsRes, actRes, perfRes, levRes, advRes, regRes] = await Promise.all([
          api.attendance.getAll().catch(() => null),
          api.customers.getAll().catch(() => null),
          api.holidays.getAll().catch(() => null),
          api.bankLogins.getAll().catch(() => null),
          canReadTelecalling ? api.telecalling.getAllCalls().catch(() => null) : Promise.resolve(null),
          canReadDailyActivities ? api.dailyActivities.getAll().catch(() => null) : Promise.resolve(null),
          api.performance.getAll().catch(() => null),
          api.leaves.getAll().catch(() => null),
          api.advances.getAll().catch(() => null),
          api.regularizations.getAll().catch(() => null)
        ]);
        applyAttendanceResponse(attRes);
        if (custRes && custRes.success && Array.isArray(custRes.data)) {
          setCustomers(ensureUniqueCustomerIds(custRes.data));
        }
        if (holRes && holRes.success && Array.isArray(holRes.data)) {
          setHolidays(holRes.data);
        }
        if (loginsRes && loginsRes.success && Array.isArray(loginsRes.data)) {
          setBankLogins(loginsRes.data);
        }
        if (callsRes && callsRes.success && Array.isArray(callsRes.data)) {
          setCalls(callsRes.data);
        }
        if (actRes && actRes.success && Array.isArray(actRes.data)) {
          setActivities(actRes.data);
        }
        if (perfRes && perfRes.success && Array.isArray(perfRes.data)) {
          setPerformanceCases(perfRes.data.map(normalizePerformanceCase));
        }
        if (levRes && levRes.success && Array.isArray(levRes.data)) {
          setLeaves(levRes.data);
        }
        if (advRes && advRes.success && Array.isArray(advRes.data)) {
          setAdvanceAmounts(advRes.data);
        }
        if (regRes && regRes.success && Array.isArray(regRes.data)) {
          setRegularizations(regRes.data);
        }
      }
    } catch (err) {
      console.warn(`[CRM Context] Failed to fetch data for menu "${path}":`, err.message);
    } finally {
      setIsInitialLoadDone(true);
      delete inFlightMenuRef.current[path];
    }
    })();

    inFlightMenuRef.current[path] = run;
    return run;
  }, [applyAttendanceResponse, ensureInitialHydration]);

  const refreshData = refreshMenuData;

  // Live MySQL Database & Socket.io Real-Time Synchronization Engine
  useEffect(() => {
    const socket = initSocketClient(currentUser);
    let cancelled = false;
    let retryTimer = null;

    if (currentUser?.id) {
      if (hydratedUserIdRef.current !== currentUser.id) {
        setAttendance([]);
        setBankLogins([]);
        setIsAttendanceLoaded(false);
        setIsInitialLoadDone(false);
      }

      const hydrateWithRetry = async (attempt = 0) => {
        const ok = await ensureInitialHydration(currentUser.id);
        if (cancelled) return;
        if (!ok && attempt < 3) {
          const delayMs = attempt === 0 ? 800 : attempt === 1 ? 1800 : 3000;
          retryTimer = setTimeout(() => hydrateWithRetry(attempt + 1), delayMs);
        } else if (!ok) {
          setIsInitialLoadDone(true);
        }
      };

      if (hydratedUserIdRef.current !== currentUser.id) {
        hydrateWithRetry(0);
      }
    } else {
      hydratedUserIdRef.current = null;
      initialHydrationPromiseRef.current = null;
      inFlightMenuRef.current = {};
      setCustomers([]);
      setCalls([]);
      setActivities([]);
      setPerformanceCases([]);
      setResignations([]);
      setAdvanceAmounts([]);
      setAttendance([]);
      setLeads([]);
      setBankLogins([]);
      setLeaves([]);
      setHolidays([]);
      setRegularizations([]);
      setAuditTrail([]);
      setEmployees([]);
      setDbNotifications([]);
      setLiveNotifications([]);
      setIsAttendanceLoaded(false);
      setIsInitialLoadDone(false);
    }

    let socketEvents = [];
    let notifPollTimer = null;
    let handleFocusSync = null;
    let handleVisibilitySync = null;
    let handleSocketConnectSync = null;
    let notifSyncInFlight = false;

    const syncNotificationsFallback = async () => {
      if (cancelled || !currentUser?.id || notifSyncInFlight) return;
      notifSyncInFlight = true;
      try {
        const res = await api.notifications.getAll().catch(() => null);
        if (cancelled || activeUserIdRef.current !== currentUser.id) return;
        if (res && res.success && Array.isArray(res.data)) {
          const incoming = res.data;
          const seenIds = new Set(incoming.map(n => n?.id).filter(Boolean));
          const seenKeys = new Set(incoming.map(n => n?.notifKey).filter(Boolean));
          setDbNotifications(incoming);
          setLiveNotifications(prev =>
            (prev || []).filter(n => n && !seenIds.has(n.id) && (!n.notifKey || !seenKeys.has(n.notifKey)))
          );
        }
      } finally {
        notifSyncInFlight = false;
      }
    };

    if (currentUser?.id) {
      notifPollTimer = setInterval(() => {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
          syncNotificationsFallback();
        }
      }, 15000);

      handleFocusSync = () => {
        syncNotificationsFallback();
      };
      handleVisibilitySync = () => {
        if (document.visibilityState === 'visible') {
          syncNotificationsFallback();
        }
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', handleFocusSync);
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilitySync);
      }
    }

    if (socket) {
      socketEvents = [
        'call:locks_updated', 'notification:new', 'notification:deleted', 'notification:read', 'notification:read_all', 'notification:cleared_all',
        'customer:created', 'customer:updated', 'customer:deleted', 'customer:mapped',
        'customer:doc_added', 'customer:doc_deleted',
        'database:new_created', 'database:old_created',
        'bankLogin:created', 'bankLogin:updated', 'bankLogin:deleted',
        'lead:created', 'lead:updated', 'lead:deleted',
        'call:logged', 'activity:created',
        'attendance:punched', 'attendance:deleted',
        'leave:applied', 'leave:status_updated', 'leave:deleted',
        'regularization:requested', 'regularization:status_updated', 'regularization:deleted',
        'advance:requested', 'advance:status_updated', 'advance:deleted',
        'resignation:submitted', 'resignation:status_updated', 'resignation:deleted',
        'performance:created', 'performance:status_updated', 'performance:deleted',
        'holiday:published', 'holiday:deleted',
        'user:created', 'user:updated', 'user:deleted',
        'auth:session_superseded'
      ];
      socketEvents.forEach(ev => socket.off(ev));

      socket.on('call:locks_updated', (locksMap) => {
        setCallLocks(pruneExpiredCallLocks(locksMap || {}));
      });
      if (socket.connected) {
        socket.emit('call:sync');
      }
      handleSocketConnectSync = () => {
        if (currentUser?.id) {
          socket.emit('call:sync');
          syncNotificationsFallback();
        }
      };
      socket.on('connect', handleSocketConnectSync);

      socket.on('notification:new', (payload) => {
        if (!payload || !currentUser) return;
        const type = payload.type || 'info';
        const defaultLink =
          type === 'lead_assign' ? '/assigned-leads' :
          type === 'new_login' ? '/customers' :
          type === 'bank_login' ? '/bank-logins' :
          type === 'holiday' || payload.category === 'Attendance Regularization' ? '/attendance' :
          payload.category === 'Leave Approval' ? (['Admin', 'Manager'].includes(currentUser.role) ? '/approve-leaves' : '/attendance') :
          payload.category === 'Advance Request' ? (['Admin', 'Manager'].includes(currentUser.role) ? '/advance-requests' : '/advance') :
          payload.category === 'Performance' ? '/dashboard' :
          payload.category === 'Resignation' ? '/resignation' :
          '/notifications';

        const liveItem = {
          id: payload.id || `notif-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          notifKey: payload.notifKey || payload.id || '',
          type,
          category: payload.category || 'Real-time Update',
          title: payload.title || 'New CRM Notification',
          message: payload.message || '',
          time: 'Just now',
          link: payload.link || defaultLink,
          customerId: payload.customerId || '',
          priority: payload.priority || 'high',
          isRead: Boolean(payload.isRead),
          createdAt: payload.createdAt || new Date().toISOString()
        };

        setDbNotifications(prev => [
          liveItem,
          ...(prev || []).filter(n => n && n.id !== liveItem.id && (!liveItem.notifKey || n.notifKey !== liveItem.notifKey))
        ].slice(0, 250));
        setLiveNotifications(prev => [
          liveItem,
          ...(prev || []).filter(n => n && n.id !== liveItem.id && (!liveItem.notifKey || n.notifKey !== liveItem.notifKey))
        ].slice(0, 50));
        showToast(liveItem.message ? `${liveItem.title} — ${liveItem.message}` : liveItem.title, 'info');
      });

      socket.on('notification:deleted', (data) => {
        if (!data) return;
        setDbNotifications(prev => (prev || []).filter(n => n && n.id !== data.id && (!data.notifKey || n.notifKey !== data.notifKey)));
        setLiveNotifications(prev => (prev || []).filter(n => n && n.id !== data.id && (!data.notifKey || n.notifKey !== data.notifKey)));
      });

      socket.on('notification:read', (data) => {
        if (!data || !data.id) return;
        setDbNotifications(prev => (prev || []).map(n => (n && (n.id === data.id || n.notifKey === data.id)) ? { ...n, isRead: true } : n));
        setLiveNotifications(prev => (prev || []).map(n => (n && (n.id === data.id || n.notifKey === data.id)) ? { ...n, isRead: true } : n));
      });

      socket.on('notification:read_all', () => {
        setDbNotifications(prev => (prev || []).map(n => n ? { ...n, isRead: true } : n));
        setLiveNotifications(prev => (prev || []).map(n => n ? { ...n, isRead: true } : n));
      });

      socket.on('notification:cleared_all', () => {
        setDbNotifications([]);
        setLiveNotifications([]);
      });

      socket.on('database:new_created', (item) => {
        if (!item || !item.id) return;
        const normalized = { ...item, databaseType: 'new', databaseId: item.databaseId || item.id };
        setCustomers(prev => [normalized, ...(prev || []).filter(c => c && c.id !== normalized.id)]);
      });
      socket.on('database:old_created', (item) => {
        if (!item || !item.id) return;
        const normalized = { ...item, databaseType: 'old', databaseId: item.databaseId || item.id };
        setCustomers(prev => [normalized, ...(prev || []).filter(c => c && c.id !== normalized.id)]);
      });
      socket.on('customer:created', (newCust) => {
        if (!newCust || !newCust.id) return;
        setCustomers(prev => [newCust, ...(prev || []).filter(c => c && c.id !== newCust.id)]);
      });
      socket.on('customer:updated', (updatedCust) => {
        if (!updatedCust || !updatedCust.id) return;
        setCustomers(prev => (prev || []).map(c => (c && c.id === updatedCust.id) ? updatedCust : c));
      });
      socket.on('customer:deleted', (data) => {
        if (!data || !data.id) return;
        const { id } = data;
        setCustomers(prev => (prev || []).filter(c => c && c.id !== id && c.customerId !== id));
      });
      socket.on('customer:mapped', (payload) => {
        if (!payload || !payload.customerId) return;
        const { customerId, databaseId, mobile, customer } = payload;
        const mob10 = getClean10Digits(mobile);
        if (customer && customer.id) {
          setCustomers(prev => {
            const filtered = (prev || []).filter(c => c && c.id !== customer.id && (!databaseId || c.id !== databaseId));
            return [customer, ...filtered];
          });
        }
        setCalls(prev => (prev || []).map(call => {
          if (!call) return call;
          const matchesDb = databaseId && (call.databaseId === databaseId || call.customerId === databaseId);
          const matchesMob = mob10 && getClean10Digits(call.mobile) === mob10;
          if (matchesDb || matchesMob) {
            return { ...call, customerId, databaseId: call.databaseId || databaseId || null };
          }
          return call;
        }));
        setLeads(prev => (prev || []).map(lead => {
          if (!lead) return lead;
          const matchesDb = databaseId && (lead.databaseId === databaseId || lead.sourceCustomerId === databaseId);
          const matchesMob = mob10 && getClean10Digits(lead.mobile) === mob10;
          if (matchesDb || matchesMob) {
            return { ...lead, customerId, databaseId: lead.databaseId || databaseId || null, status: 'Converted to Login' };
          }
          return lead;
        }));
      });
      socket.on('customer:doc_added', (payload) => {
        if (!payload || !payload.customerId || !payload.document) return;
        const { customerId, document } = payload;
        const docDbId = document.databaseId;
        setCustomers(prev => (prev || []).map(c => {
          if (c && (c.id === customerId || c.customerId === customerId || c.databaseId === customerId || (docDbId && (c.id === docDbId || c.databaseId === docDbId)))) {
            const docs = c.documents || [];
            return { ...c, documents: [...docs.filter(d => d && d.id !== document.id), document] };
          }
          return c;
        }));
      });
      socket.on('customer:doc_deleted', (payload) => {
        if (!payload || !payload.customerId || !payload.docId) return;
        const { customerId, docId } = payload;
        setCustomers(prev => (prev || []).map(c => {
          if (c && (c.id === customerId || c.customerId === customerId || c.databaseId === customerId)) {
            return { ...c, documents: (c.documents || []).filter(d => d && d.id !== docId) };
          }
          return c;
        }));
      });
      socket.on('bankLogin:created', (item) => {
        if (!item || !item.id) return;
        setBankLogins(prev => [item, ...(prev || []).filter(b => b && b.id !== item.id)]);
      });
      socket.on('bankLogin:updated', (item) => {
        if (!item || !item.id) return;
        setBankLogins(prev => (prev || []).map(b => (b && b.id === item.id) ? item : b));
      });
      socket.on('bankLogin:deleted', (data) => {
        if (!data || !data.id) return;
        setBankLogins(prev => (prev || []).filter(b => b && b.id !== data.id));
      });
      socket.on('lead:created', (item) => {
        if (!item || !item.id) return;
        setLeads(prev => [item, ...(prev || []).filter(l => l && l.id !== item.id)]);
      });
      socket.on('lead:updated', (item) => {
        if (!item || !item.id) return;
        setLeads(prev => (prev || []).map(l => (l && l.id === item.id) ? item : l));
      });
      socket.on('lead:deleted', (data) => {
        if (!data || !data.id) return;
        setLeads(prev => (prev || []).filter(l => l && l.id !== data.id));
      });
      socket.on('call:logged', (item) => {
        if (!item) return;
        setCalls(prev => [item, ...(prev || []).filter(x => x && x.id !== item.id)]);
        const mob10 = getClean10Digits(item.mobile);
        const targetIds = new Set([item.customerId, item.databaseId].filter(Boolean));
        if (targetIds.size > 0 || mob10.length === 10) {
          const isOpenShared = item.outcome === 'Not Attend' || item.outcome === 'No Need';
          setCustomers(prev => (prev || []).map(c => {
            if (!c) return c;
            const matchId = targetIds.has(c.id) || targetIds.has(c.customerId) || targetIds.has(c.databaseId);
            const matchMob = mob10.length === 10 && getClean10Digits(c.mobile) === mob10;
            if (!matchId && !matchMob) return c;
            return {
              ...c,
              callingStatus: item.outcome || c.callingStatus,
              lastCallDate: item.callDate || (item.calledAt ? String(item.calledAt).slice(0, 10) : c.lastCallDate),
              reminderDate: item.reminderDate || c.reminderDate,
              reminderRemark: item.remarks || c.reminderRemark,
              actionedBy: isOpenShared ? c.actionedBy : (item.callerId || c.actionedBy),
              actionedByName: isOpenShared ? c.actionedByName : (item.callerName || c.actionedByName),
              lastActionedBy: item.callerId || c.lastActionedBy,
              lastActionedByName: item.callerName || c.lastActionedByName
            };
          }));
        }
      });
      socket.on('activity:created', (item) => {
        if (!item || item.bulkCount !== undefined || !item.id) return;
        setActivities(prev => [item, ...(prev || []).filter(x => x && x.id !== item.id)]);
      });
      socket.on('activities:bulk_created', () => {
        refreshMenuData('/daily-activities');
      });
      socket.on('attendance:punched', (item) => {
        if (!item || !item.employeeId) return;
        setAttendance(prev => [item, ...(prev || []).filter(a => a && !(a.employeeId === item.employeeId && a.date === item.date))]);
        if (currentUser && item.employeeId === currentUser.id) {
          const attKey = `notif-att-${item.date}`;
          setDbNotifications(prev => (prev || []).filter(n => n && n.notifKey !== attKey && !String(n.id || '').startsWith(attKey)));
          setLiveNotifications(prev => (prev || []).filter(n => n && n.notifKey !== attKey && !String(n.id || '').startsWith(attKey)));
        }
      });
      socket.on('attendance:deleted', (data) => {
        if (!data || !data.id) return;
        setAttendance(prev => (prev || []).filter(a => a && a.id !== data.id));
      });
      socket.on('leave:applied', (item) => {
        if (!item || !item.id) return;
        setLeaves(prev => [item, ...(prev || []).filter(l => l && l.id !== item.id)]);
      });
      socket.on('leave:status_updated', (item) => {
        if (!item || !item.id) return;
        setLeaves(prev => (prev || []).map(l => (l && l.id === item.id) ? item : l));
      });
      socket.on('leave:deleted', (data) => {
        if (!data || !data.id) return;
        setLeaves(prev => (prev || []).filter(l => l && l.id !== data.id));
      });
      socket.on('regularization:requested', (item) => {
        if (!item || !item.id) return;
        setRegularizations(prev => [item, ...(prev || []).filter(r => r && r.id !== item.id)]);
      });
      socket.on('regularization:status_updated', (item) => {
        if (!item || !item.id) return;
        setRegularizations(prev => (prev || []).map(r => (r && r.id === item.id) ? item : r));
      });
      socket.on('regularization:deleted', (data) => {
        if (!data || !data.id) return;
        setRegularizations(prev => (prev || []).filter(r => r && r.id !== data.id));
      });
      socket.on('advance:requested', (item) => {
        if (!item || !item.id) return;
        setAdvanceAmounts(prev => [item, ...(prev || []).filter(a => a && a.id !== item.id)]);
      });
      socket.on('advance:status_updated', (item) => {
        if (!item || !item.id) return;
        setAdvanceAmounts(prev => (prev || []).map(a => (a && a.id === item.id) ? item : a));
      });
      socket.on('advance:deleted', (data) => {
        if (!data || !data.id) return;
        setAdvanceAmounts(prev => (prev || []).filter(a => a && a.id !== data.id));
      });
      socket.on('resignation:submitted', (item) => {
        if (!item || !item.id) return;
        setResignations(prev => [item, ...(prev || []).filter(r => r && r.id !== item.id)]);
      });
      socket.on('resignation:status_updated', (item) => {
        if (!item || !item.id) return;
        setResignations(prev => (prev || []).map(r => (r && r.id === item.id) ? item : r));
      });
      socket.on('resignation:deleted', (data) => {
        if (!data || !data.id) return;
        setResignations(prev => (prev || []).filter(r => r && r.id !== data.id));
      });
      socket.on('performance:created', (item) => {
        if (!item || !item.id) return;
        const normalized = normalizePerformanceCase(item);
        setPerformanceCases(prev => [normalized, ...(prev || []).filter(p => p && p.id !== normalized.id)]);
      });
      socket.on('performance:status_updated', (item) => {
        if (!item || !item.id) return;
        const normalized = normalizePerformanceCase(item);
        setPerformanceCases(prev => (prev || []).map(p => (p && p.id === normalized.id) ? normalized : p));
      });
      socket.on('performance:deleted', (data) => {
        if (!data || !data.id) return;
        setPerformanceCases(prev => (prev || []).filter(p => p && p.id !== data.id));
      });
      socket.on('holiday:published', (item) => {
        if (!item || !item.id) return;
        setHolidays(prev => [item, ...(prev || []).filter(h => h && h.id !== item.id)]);
      });
      socket.on('holiday:deleted', (data) => {
        if (!data || !data.id) return;
        setHolidays(prev => (prev || []).filter(h => h && h.id !== data.id));
      });
      socket.on('user:created', (item) => {
        if (!item || !item.id) return;
        setEmployees(prev => [item, ...(prev || []).filter(e => e && e.id !== item.id)]);
      });
      socket.on('user:updated', (item) => {
        if (!item || !item.id) return;
        const normalizedUser = normalizeRecordContacts(item);
        setEmployees(prev => (prev || []).map(e => (e && e.id === item.id) ? { ...e, ...normalizedUser } : e));
        if (currentUser?.id && String(item.id).toLowerCase() === String(currentUser.id).toLowerCase()) {
          if (item.status === 'Inactive') {
            const reason = 'Account is Inactive. Please contact Admin.';
            try {
              sessionStorage.setItem('rajalakshmy_logout_reason', reason);
            } catch {}
            window.dispatchEvent(new CustomEvent('auth:session-expired', { detail: reason }));
          } else {
            updateCurrentUser(normalizedUser, { skipApiSync: true });
          }
        }
      });
      socket.on('user:deleted', (data) => {
        if (!data || !data.id) return;
        setEmployees(prev => (prev || []).filter(e => e && e.id !== data.id));
      });
      socket.on('auth:session_superseded', (payload) => {
        if (!payload || !currentUser?.id || payload.userId !== currentUser.id) return;
        try {
          const token = sessionStorage.getItem('rajalakshmy_token');
          if (token && payload.activeSessionId) {
            const parts = token.split('.');
            if (parts.length >= 2) {
              const decoded = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
              if (decoded?.jti && decoded.jti === payload.activeSessionId) {
                return; // This is the newly signed-in device/session; keep it active
              }
            }
          }
          const reason = payload.message || 'Logged out: Your account was signed in from another browser or device.';
          sessionStorage.setItem('rajalakshmy_logout_reason', reason);
          window.dispatchEvent(new CustomEvent('auth:session-expired', { detail: reason }));
        } catch {}
      });

    }

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (notifPollTimer) clearInterval(notifPollTimer);
      if (handleFocusSync && typeof window !== 'undefined') {
        window.removeEventListener('focus', handleFocusSync);
      }
      if (handleVisibilitySync && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilitySync);
      }
      if (socket) {
        if (handleSocketConnectSync) {
          socket.off('connect', handleSocketConnectSync);
        }
        socketEvents.forEach(ev => socket.off(ev));
      }
    };
  }, [currentUser?.id, currentUser?.role]);

  // Auto-broadcast domain changes whenever any CRM collection updates (via local action, API hydration, or Socket.IO)
  const useLiveSyncDomain = (dataRefValue, ...domains) => {
    const didMountRef = React.useRef(false);
    useEffect(() => {
      if (!didMountRef.current) {
        didMountRef.current = true;
        return;
      }
      emitDomainChange(...domains);
    }, [dataRefValue]);
  };

  useLiveSyncDomain(customers, 'customers');
  useLiveSyncDomain(bankLogins, 'bankLogins');
  useLiveSyncDomain(leads, 'leads');
  useLiveSyncDomain(calls, 'calls');
  useLiveSyncDomain(activities, 'activities');
  useLiveSyncDomain(attendance, 'attendance');
  useLiveSyncDomain(leaves, 'leaves');
  useLiveSyncDomain(regularizations, 'regularizations');
  useLiveSyncDomain(advanceAmounts, 'advances');
  useLiveSyncDomain(resignations, 'resignations');
  useLiveSyncDomain(performanceCases, 'performance');
  useLiveSyncDomain(employees, 'users');

  const claimCallLock = (customerId) => {
    if (!customerId || !currentUser?.id) return { ok: true };
    const current = pruneExpiredCallLocks(callLocks);
    const existing = current[customerId];
    if (existing && existing.userId !== currentUser.id) {
      setCallLocks(current);
      return { ok: false, lockedByName: existing.userName || 'another RM' };
    }

    // Optimistically release any previous lock held by this session and claim the new one
    const next = { ...current };
    Object.keys(next).forEach(id => {
      if (next[id]?.sessionId === SESSION_ID && id !== customerId) {
        delete next[id];
      }
    });
    next[customerId] = {
      userId: currentUser.id,
      userName: currentUser.name || 'RM',
      sessionId: SESSION_ID,
      lockedAt: Date.now()
    };
    setCallLocks(next);

    const sock = getSocket();
    if (sock && sock.connected) {
      sock.emit('call:lock', {
        customerId,
        userId: currentUser.id,
        userName: currentUser.name || 'RM',
        sessionId: SESSION_ID
      }, (ack) => {
        if (ack && ack.ok === false) {
          showToast(`This contact is currently selected by ${ack.lockedByName || 'another user'} for calling.`, 'info');
        }
      });
    }
    return { ok: true };
  };

  const releaseCallLock = (customerId = null) => {
    setCallLocks(prev => {
      const next = { ...prev };
      let changed = false;
      if (customerId) {
        if (next[customerId] && (next[customerId].sessionId === SESSION_ID || next[customerId].userId === currentUser?.id)) {
          delete next[customerId];
          changed = true;
        }
      } else {
        Object.keys(next).forEach(id => {
          if (next[id]?.sessionId === SESSION_ID) {
            delete next[id];
            changed = true;
          }
        });
      }
      return changed ? next : prev;
    });

    const sock = getSocket();
    if (sock && sock.connected) {
      sock.emit('call:release', {
        customerId: customerId || null,
        userId: currentUser?.id || null,
        sessionId: SESSION_ID
      });
    }
  };

  const refreshCallLock = (customerId) => {
    if (!customerId || !currentUser?.id) return;
    setCallLocks(prev => {
      if (prev[customerId] && prev[customerId].sessionId === SESSION_ID && prev[customerId].userId === currentUser.id) {
        return {
          ...prev,
          [customerId]: { ...prev[customerId], lockedAt: Date.now() }
        };
      }
      return prev;
    });
    const sock = getSocket();
    if (sock && sock.connected) {
      sock.emit('call:heartbeat', {
        customerId,
        userId: currentUser.id,
        sessionId: SESSION_ID
      });
    }
  };

  const isLockedByOther = (customerId) => {
    const lock = callLocks[customerId];
    if (!lock) return false;
    if ((Date.now() - lock.lockedAt) >= CALL_LOCK_TTL_MS) return false;
    return lock.userId !== currentUser?.id;
  };

  // Reset to clean state
  const resetToFactoryDefaults = () => {
    setCustomers([]);
    setCalls([]);
    setActivities([]);
    setPerformanceCases([]);
    setResignations([]);
    setAdvanceAmounts([]);
    setAttendance([]);
    setEnquiries([]);
    setLeads([]);
    setBankLogins([]);
    setLeaves([]);
    setRegularizations([]);
    setAuditTrail([]);
    setCallLocks({});
    Object.values(STORAGE_KEYS).forEach(k => {
      try {
        localStorage.removeItem(k);
      } catch (e) {
        console.warn(e);
      }
    });
    showToast('All state reset. Database synchronized with MySQL.', 'info');
  };

  // Helper to generate next sequential official Customer ID (RA-CUST-X) strictly for verified/converted customers starting from 1
  const generateOfficialCustomerId = (customerList) => {
    let maxNum = 0;
    (customerList || []).forEach(c => {
      if (c.isCustomer || (c.services && c.services.length > 0)) {
        const refId = c.customerId || c.id;
        if (refId && typeof refId === 'string') {
          const match = refId.match(/^RA-CUST-(\d+)$/i);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxNum) maxNum = num;
          }
        }
      }
    });
    return `RA-CUST-${maxNum + 1}`;
  };

  // ----------------------------------------------------
  // CUSTOMER MANAGEMENT
  // ----------------------------------------------------
  const addCustomer = async (customerData) => {
    const isOfficialCustomer = Boolean(customerData.isCustomer);
    let newId = customerData.id;

    if (isOfficialCustomer) {
      if (!newId || !String(newId).startsWith('RA-CUST-') || customers.some(c => c.id === newId || c.customerId === newId)) {
        newId = generateOfficialCustomerId(customers);
      }
    } else if (!newId || !/^DB-\d+$/i.test(String(newId)) || customers.some(c => c.id === newId)) {
      newId = getNextSequentialLocalId(customers, 'DB');
    }

    const isSalesMgr = currentUser?.role === 'Sales Manager';
    const resolvedDatabaseType = isSalesMgr ? 'new' : (customerData.databaseType || 'new');
    const resolvedDatabaseId = isOfficialCustomer ? (customerData.databaseId || getNextSequentialLocalId(customers, 'DB')) : newId;

    let newCustomer = normalizeRecordContacts({
      id: newId,
      databaseId: resolvedDatabaseId,
      isCustomer: isOfficialCustomer,
      customerId: isOfficialCustomer ? (customerData.customerId || newId) : null,
      name: customerData.name || (customerData.customerType === 'unknown' ? 'Unknown / Lead' : 'Customer'),
      mobile: customerData.mobile,
      altMobile: customerData.altMobile || '',
      business: customerData.business || 'General Business',
      state: customerData.state || '',
      city: customerData.city || '',
      address: customerData.address || '',
      panNumber: customerData.panNumber || '',
      databaseType: resolvedDatabaseType,
      customerType: customerData.customerType || 'known',
      source: customerData.source || 'Bills',
      referenceFrom: customerData.referenceFrom || '',
      assignedTo: customerData.assignedTo !== undefined ? customerData.assignedTo : (isSalesMgr ? '' : (currentUser?.id || '')),
      assignedName: customerData.assignedName !== undefined ? customerData.assignedName : (isSalesMgr ? '' : (currentUser?.name || '')),
      submittedBy: customerData.submittedBy || currentUser?.id || 'admin',
      submittedByName: customerData.submittedByName || currentUser?.name || 'Admin',
      callingStatus: 'Pending',
      lastCallDate: '',
      reminderDate: '',
      reminderRemark: '',
      createdAt: getISTDateISO(),
      documents: (customerData.documents || []).map(({ fileData, ...meta }) => meta),
      services: customerData.services || []
    });

    const tempId = newCustomer.id;
    setCustomers(prev => [newCustomer, ...prev]);

    // Persist Customer / Database contact (plus any attached binary KYC files) to MySQL Backend
    try {
      const payload = (customerData.documents && customerData.documents.some(d => d && d.fileData))
        ? { ...newCustomer, documents: customerData.documents }
        : newCustomer;
      const res = await api.customers.create(payload);
      if (res && res.success && res.data) {
        newCustomer = { ...newCustomer, ...res.data };
        setCustomers(prev => [newCustomer, ...prev.filter(c => c.id !== res.data.id && c.id !== tempId)]);
      } else {
        setCustomers(prev => prev.filter(c => c.id !== tempId));
        showToast(res?.message || 'Failed to save customer record', 'error');
        return null;
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist customer to MySQL:', err.message);
      setCustomers(prev => prev.filter(c => c.id !== tempId));
      showToast(err?.message || 'Failed to save customer record', 'error');
      return null;
    }

    if (!customerData._skipAudit) {
      recordLifecycleEvent({
        mobile: newCustomer.mobile,
        customerId: isOfficialCustomer ? newCustomer.customerId : '',
        customerName: newCustomer.name,
        stage: isOfficialCustomer ? 'Customer Profile' : 'Database Entry',
        action: customerData._fromActivity ? 'Number Added (Daily Field Activity)' : isOfficialCustomer ? 'Customer Registered' : 'Number Created',
        toStatus: 'Pending',
        actorId: newCustomer.submittedBy,
        actorName: newCustomer.submittedByName,
        actorRole: customerData.submittedByRole || currentUser?.role || '',
        assigneeId: newCustomer.assignedTo,
        assigneeName: newCustomer.assignedName,
        details: `Source: ${newCustomer.source}${newCustomer.referenceFrom ? ` (Ref: ${newCustomer.referenceFrom})` : ''} • Business: ${newCustomer.business || '—'}${newCustomer.city ? ` • Loc: ${newCustomer.city}` : ''}`
      });
    }

    // Also record into activities log if not already initiated from an activity
    if (!customerData._fromActivity) {
      const now = new Date();
      const dateStr = getISTDateISO(now.getTime());
      const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
      const isKnown = (customerData.customerType || 'known') === 'known';
      const classification = `New Database - ${isKnown ? 'Known' : 'Unknown'}`;

      const newAct = {
        id: `ACT-${Date.now().toString().slice(-4)}`,
        customerName: newCustomer.name,
        mobile: newCustomer.mobile,
        business: newCustomer.business,
        customerType: newCustomer.customerType,
        state: newCustomer.state,
        source: newCustomer.source,
        referenceFrom: newCustomer.referenceFrom || '',
        submittedBy: newCustomer.submittedBy,
        submittedByName: newCustomer.submittedByName,
        submissionDate: dateStr,
        submissionTime: timeStr,
        classifiedTo: classification,
        status: 'Direct Entry'
      };
      setActivities(prev => [newAct, ...prev]);
    }

    showToast(
      resolvedDatabaseType === 'new'
        ? `Added to New Database: ${newCustomer.name} (${newCustomer.id})`
        : `Added customer: ${newCustomer.name} (${newCustomer.id})`,
      'success'
    );
    return newCustomer;
  };

  const updateCustomer = async (id, updatedFields) => {
    const isTelecallingUpdate = Object.keys(updatedFields).every(k =>
      ['callingStatus', 'reminderDate', 'reminderRemark', 'lastCallDate', 'lastCalledDate', 'assignedTo', 'assignedName', 'lastActionedBy', 'lastActionedByName', 'docCollectionStatus'].includes(k)
    );
    if (!isTelecallingUpdate && !checkCanEditOrDelete('edit customer records')) return false;
    const normalizedFields = normalizeRecordContacts(updatedFields);
    const prevCustomer = customers.find(c => c.id === id) || null;
    setCustomers(prev => prev.map(c => c.id === id ? { ...c, ...normalizedFields } : c));
    try {
      await api.customers.update(id, normalizedFields);
      showToast('Customer record updated successfully', 'success');
      return true;
    } catch (err) {
      if (prevCustomer) {
        setCustomers(prev => prev.map(c => (c.id === id ? prevCustomer : c)));
      }
      console.warn('[CRM Context] Failed to update customer in MySQL:', err.message);
      showToast(err?.message || 'Failed to update customer in database', 'error');
      throw err;
    }
  };

  const deleteCustomer = async (id) => {
    if (!checkCanEditOrDelete('delete customer records')) return;
    setCustomers(prev => prev.filter(c => c.id !== id));
    try {
      await api.customers.delete(id);
    } catch (err) {
      console.warn('[CRM Context] Failed to delete customer in MySQL:', err.message);
    }
    showToast('Customer record removed', 'info');
  };

  const addCustomerDocument = async (customerId, doc) => {
    const tempDocId = `DOC-${Date.now().toString().slice(-4)}`;
    const { file: rawFile, fileData, ...docMeta } = doc || {};
    const targetCust = customers.find(
      c => c && (c.id === customerId || c.customerId === customerId || c.databaseId === customerId)
    );
    const apiCustomerId = targetCust?.customerId || targetCust?.id || customerId;

    let uploadFile = rawFile || null;
    if (rawFile && (rawFile instanceof File || rawFile instanceof Blob)) {
      try {
        uploadFile = await compressUploadFile(rawFile);
      } catch (compErr) {
        showToast(compErr?.message || 'File exceeds maximum upload limit.', 'error');
        return null;
      }
    }

    const wasClientCompressed = Boolean(rawFile && uploadFile && uploadFile.size < rawFile.size);
    const optimisticDoc = {
      id: tempDocId,
      customerId: apiCustomerId,
      databaseId: targetCust?.databaseId || null,
      category: docMeta.category || 'Other Documents',
      name: wasClientCompressed ? uploadFile.name : (docMeta.name || uploadFile?.name || 'document_upload.pdf'),
      docTitle: docMeta.docTitle || docMeta.name || rawFile?.name || 'Document',
      size: uploadFile?.size
        ? formatDocBytes(uploadFile.size)
        : (docMeta.size || '—'),
      mimeType: uploadFile?.type || docMeta.mimeType || '',
      hasFile: Boolean(uploadFile || fileData),
      uploadDate: docMeta.uploadDate || getISTDateISO(),
      url: docMeta.url || ''
    };

    const matchesOwner = (c) =>
      c && (c.id === customerId || c.customerId === customerId || c.databaseId === customerId || c.id === apiCustomerId);

    setCustomers(prev => prev.map(c => {
      if (matchesOwner(c)) {
        const newDocs = c.documents || [];
        return { ...c, documents: [...newDocs, optimisticDoc] };
      }
      return c;
    }));

    try {
      const res = await api.customers.addDocument(apiCustomerId, {
        ...optimisticDoc,
        file: uploadFile,
        fileData
      });
      const savedDoc = res?.data || optimisticDoc;
      if (res && res.success && res.data) {
        setCustomers(prev => prev.map(c => {
          if (matchesOwner(c)) {
            const docs = (c.documents || []).filter(d => d && d.id !== tempDocId && d.id !== savedDoc.id);
            return { ...c, documents: [...docs, savedDoc] };
          }
          return c;
        }));
      }
      if (!doc?.silent) {
        showToast('KYC document uploaded successfully.', 'success');
      }
      return savedDoc;
    } catch (err) {
      setCustomers(prev => prev.map(c =>
        matchesOwner(c)
          ? { ...c, documents: (c.documents || []).filter(d => d && d.id !== tempDocId) }
          : c
      ));
      showToast(err?.message || 'Failed to save document to database', 'error');
      return null;
    }
  };

  const deleteCustomerDocument = async (customerId, docId) => {
    if (!checkCanEditOrDelete('delete customer documents')) return;
    setCustomers(prev => prev.map(c => {
      if (c && (c.id === customerId || c.customerId === customerId || c.databaseId === customerId)) {
        return {
          ...c,
          documents: (c.documents || []).filter(d => d.id !== docId)
        };
      }
      return c;
    }));
    try {
      await api.customers.deleteDocument(customerId, docId);
    } catch (err) {
      console.warn('[CRM Context] Failed to delete document in MySQL:', err.message);
    }
    showToast('Document removed', 'info');
  };

  const addCustomerService = async (customerId, service) => {
    const tempId = `SRV-${Date.now().toString().slice(-4)}`;
    const newServiceItem = {
      id: tempId,
      serviceName: service.serviceName,
      requestDate: service.requestDate || getISTDateISO(),
      details: service.details || '',
      status: service.status || 'In Review',
      remarks: service.remarks || ''
    };
    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        const newServices = c.services || [];
        return { ...c, services: [newServiceItem, ...newServices] };
      }
      return c;
    }));
    try {
      const res = await api.customers.addService(customerId, {
        ...newServiceItem,
        createdBy: currentUser?.id || null,
        createdByName: currentUser?.name || null
      });
      if (res && res.success && res.data) {
        setCustomers(prev => prev.map(c => {
          if (c.id === customerId) {
            return {
              ...c,
              services: (c.services || []).map(s => (s.id === tempId ? res.data : s))
            };
          }
          return c;
        }));
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist service in MySQL:', err.message);
    }
    showToast('Service history entry recorded', 'success');
  };

  const updateCustomerService = async (customerId, serviceId, updates) => {
    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        return {
          ...c,
          services: (c.services || []).map(s => (s.id === serviceId ? { ...s, ...updates } : s))
        };
      }
      return c;
    }));
    try {
      const res = await api.customers.updateService(customerId, serviceId, updates);
      if (res && res.success && res.data) {
        setCustomers(prev => prev.map(c => {
          if (c.id === customerId) {
            return {
              ...c,
              services: (c.services || []).map(s => (s.id === serviceId ? res.data : s))
            };
          }
          return c;
        }));
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to update service in MySQL:', err.message);
    }
    showToast('Service history updated', 'success');
  };

  const deleteCustomerService = async (customerId, serviceId) => {
    if (!checkCanEditOrDelete('delete service history')) return;
    setCustomers(prev => prev.map(c => {
      if (c && (c.id === customerId || c.customerId === customerId || c.databaseId === customerId)) {
        return { ...c, services: (c.services || []).filter(s => s && s.id !== serviceId) };
      }
      return c;
    }));
    try {
      await api.customers.deleteService(customerId, serviceId);
    } catch (err) {
      console.warn('[CRM Context] Failed to delete service in MySQL:', err.message);
    }
    showToast('Service history entry deleted', 'info');
  };

  // Ops feature: distribute customer contacts to RM
  const assignCustomersToRM = (customerIds, rmEmployeeId) => {
    const rm = employees.find(e => e.id === rmEmployeeId);
    if (!rm) return;

    setCustomers(prev => prev.map(c => {
      if (customerIds.includes(c.id)) {
        return {
          ...c,
          assignedTo: rm.id,
          assignedName: rm.name
        };
      }
      return c;
    }));
    showToast(`Assigned ${customerIds.length} contact(s) to ${rm.name}`, 'success');
  };

  // User Management Actions (Add, Edit, Delete, Toggle Status — persisted to MySQL)
  const addEmployee = async (employeeData) => {
    let empId = (employeeData.id || '').trim().toUpperCase();

    // Auto-generate sequential ID if empty (e.g. EMP001, EMP002)
    if (!empId) {
      let maxNum = 0;
      employees.forEach(e => {
        const match = e.id?.match(/^EMP(\d+)$/i);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > maxNum) maxNum = num;
        }
      });
      empId = `EMP${String(maxNum + 1).padStart(3, '0')}`;
    }

    // Check duplicate ID
    if (employees.some(e => String(e?.id || '').toUpperCase() === empId)) {
      showToast(`Employee ID ${empId} already exists! Please use a unique ID.`, 'error');
      return { success: false, message: 'Employee ID already exists' };
    }

    let newEmp = {
      id: empId,
      name: (employeeData.name || '').trim() || 'New Staff',
      role: employeeData.role || 'RM',
      title: (employeeData.title || '').trim() || `${employeeData.role || 'Relationship'} Specialist`,
      department: (employeeData.department || '').trim() || 'Operations & Client Services',
      email: (employeeData.email || '').trim() || `${empId.toLowerCase()}@rajalakshmy.com`,
      mobile: employeeData.mobile?.trim() ? formatMobileNumber(employeeData.mobile.trim()) : '',
      location: (employeeData.location || '').trim(),
      password: employeeData.password || '',
      status: employeeData.status || 'Active',
      resignationDate: employeeData.status === 'Inactive' ? (employeeData.resignationDate || null) : null,
      createdAt: new Date().toISOString()
    };

    setEmployees(prev => [newEmp, ...prev]);

    try {
      const res = await api.users.create(newEmp);
      if (res && res.success && res.data) {
        newEmp = { ...newEmp, ...normalizeRecordContacts(res.data) };
        setEmployees(prev => [newEmp, ...prev.filter(e => e.id !== newEmp.id)]);
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist new user to MySQL:', err.message);
      setEmployees(prev => prev.filter(e => e.id !== empId));
      showToast(err.message || 'Failed to create user in database', 'error');
      return { success: false, message: err.message };
    }

    showToast(`Staff member ${newEmp.name} (${newEmp.id}) added successfully`, 'success');
    return { success: true, employee: newEmp };
  };

  const updateEmployee = async (id, updatedFields) => {
    const isOwnProfile = currentUser?.id === id;
    if (!isOwnProfile && !checkCanEditOrDelete('edit staff profiles')) return false;
    const normalizedFields = normalizeRecordContacts(updatedFields);
    const previousEmployee = (employees || []).find(e => e.id === id);

    setEmployees(prev => prev.map(e => {
      if (e.id === id) {
        return { ...e, ...normalizedFields };
      }
      return e;
    }));

    try {
      const res = await api.users.update(id, updatedFields);
      if (res && res.success === false) {
        throw new Error(res.message || 'Failed to update user profile');
      }
      if (res && res.data) {
        const synced = normalizeRecordContacts(res.data);
        setEmployees(prev => prev.map(e => e.id === id ? { ...e, ...synced } : e));
        if (isOwnProfile) {
          updateCurrentUser(synced, { skipApiSync: true });
        }
      } else if (isOwnProfile) {
        updateCurrentUser(normalizedFields, { skipApiSync: true });
      }
      showToast(`User ${id} profile updated`, 'success');
      return true;
    } catch (err) {
      if (previousEmployee) {
        setEmployees(prev => prev.map(e => e.id === id ? previousEmployee : e));
      }
      showToast(err?.message || 'Failed to persist user update to database', 'error');
      return false;
    }
  };

  const deleteEmployee = async (id) => {
    if (String(currentUser?.role || '').toLowerCase() !== 'admin') {
      showToast('Access Denied: Only Admin can delete staff accounts.', 'error');
      return false;
    }
    if (id === 'admin' || id === currentUser?.id) {
      showToast('Cannot delete primary Admin or your active account', 'error');
      return false;
    }
    const previousEmployees = employees;
    setEmployees(prev => prev.filter(e => e.id !== id));
    try {
      const res = await api.users.delete(id);
      if (res && res.success === false) {
        throw new Error(res.message || 'Failed to delete user');
      }
      showToast(`User ${id} removed from system`, 'info');
      return true;
    } catch (err) {
      setEmployees(previousEmployees);
      showToast(err?.message || 'Failed to delete user from database', 'error');
      return false;
    }
  };

  const toggleEmployeeStatus = async (id) => {
    if (String(currentUser?.role || '').toLowerCase() !== 'admin') {
      showToast('Access Denied: Only Admin can change account status.', 'error');
      return false;
    }
    if (id === 'admin' || id === currentUser?.id) {
      showToast('Cannot deactivate primary Admin or your active account', 'error');
      return false;
    }
    const target = employees.find(e => e.id === id);
    const previousStatus = target?.status || 'Active';
    const nextStatus = previousStatus === 'Active' ? 'Inactive' : 'Active';
    setEmployees(prev => prev.map(e => (e.id === id ? { ...e, status: nextStatus } : e)));
    try {
      const res = await api.users.update(id, { status: nextStatus });
      if (res && res.success === false) {
        throw new Error(res.message || 'Failed to update user status');
      }
      showToast(`User ${target?.name || id} account is now ${nextStatus}`, 'info');
      return true;
    } catch (err) {
      setEmployees(prev => prev.map(e => (e.id === id ? { ...e, status: previousStatus } : e)));
      showToast(err?.message || 'Failed to update user status in database', 'error');
      return false;
    }
  };

  // ----------------------------------------------------
  // TELECALLING & CALL OUTCOMES
  // ----------------------------------------------------
  const logCall = async ({
    customerId,
    outcome,
    duration = '1m 30s',
    remarks = '',
    reminderDate = '',
    assignmentType = 'none',
    assigneeId = '',
    docCollectionNote = '',
    silent = false
  }) => {
    const customer = customers.find(c => c.id === customerId || c.databaseId === customerId || c.customerId === customerId);
    if (!customer) return false;

    const now = new Date();
    const callDate = getISTDateISO(now.getTime());
    const callTime = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const actionUser = currentUser || { id: 'admin', name: 'Admin', role: 'Admin' };
    const isPositiveLead = outcome === 'OK' || outcome === 'Field Visit';
    const targetAssignee = isPositiveLead && (assignmentType === 'collect_docs' || assignmentType === 'transfer_case') && assigneeId
      ? employees.find(e => e.id === assigneeId)
      : null;
    const effectiveAssign = targetAssignee ? assignmentType : 'none';

    // Only set customerId in calls if the contact has ALREADY converted/logged in (RA-CUST-*);
    // otherwise keep customerId null and track via databaseId (DB-*)!
    const isOfficialCust = Boolean(customer.isCustomer && String(customer.customerId || customer.id || '').startsWith('RA-CUST-'));
    const officialCustomerId = isOfficialCust ? (customer.customerId || customer.id) : null;
    const mappedDatabaseId = customer.databaseId || (!String(customer.id || '').startsWith('RA-CUST-') ? customer.id : null);

    const tempCallId = getNextSequentialLocalId(calls, 'CALL');
    let newCall = {
      id: tempCallId,
      databaseId: mappedDatabaseId,
      customerId: officialCustomerId,
      customerName: customer.name,
      mobile: customer.mobile,
      employeeId: actionUser.id,
      employeeName: actionUser.name,
      callerId: actionUser.id,
      callerName: actionUser.name,
      callDate,
      callTime,
      duration,
      outcome, // 'OK' | 'Not Attend' | 'No Need' | 'Reminder' | 'Field Visit'
      remarks,
      assignmentType: effectiveAssign,
      assigneeName: targetAssignee?.name || '',
      assigneeRole: targetAssignee?.role || '',
      reminderDate: (outcome === 'Reminder' || outcome === 'Field Visit') ? reminderDate : ''
    };

    setCalls(prev => [newCall, ...prev]);

    const prevCallingStatus = customer.callingStatus || 'Pending';
    recordLifecycleEvent({
      mobile: customer.mobile,
      customerId: officialCustomerId || '',
      customerName: customer.name,
      stage: 'Telecalling',
      action: `Call Attended (${outcome})`,
      fromStatus: prevCallingStatus,
      toStatus: outcome,
      actorId: actionUser.id,
      actorName: actionUser.name,
      actorRole: actionUser.role || 'RM',
      assigneeId: targetAssignee?.id || actionUser.id,
      assigneeName: targetAssignee?.name || actionUser.name,
      assigneeRole: targetAssignee?.role || actionUser.role || 'RM',
      details: `${remarks ? `Response: "${remarks}"` : 'No remarks'}${reminderDate ? ` • Follow-up date: ${reminderDate}` : ''}${effectiveAssign === 'collect_docs' ? ` • Doc Collection Assigned to ${targetAssignee.name} (${targetAssignee.role})` : effectiveAssign === 'transfer_case' ? ` • Case Assigned to ${targetAssignee.name} (${targetAssignee.role})` : ''} • Duration: ${duration}`
    });

    const isOpenSharedOutcome = outcome === 'Not Attend' || outcome === 'No Need';

    // Update customer's status AND ownership/assignment metadata
    // Note: Not Attend / No Need contacts are NOT claimed exclusively — they stay open & visible to all users
    const customerUpdates = {
      callingStatus: outcome,
      lastCallDate: callDate,
      lastActionedBy: actionUser.id,
      lastActionedByName: actionUser.name,
      assignedTo: isOpenSharedOutcome ? '' : (effectiveAssign === 'transfer_case' ? targetAssignee.id : actionUser.id),
      assignedName: isOpenSharedOutcome ? '' : (effectiveAssign === 'transfer_case' ? targetAssignee.name : actionUser.name),
      actionedBy: isOpenSharedOutcome ? '' : (effectiveAssign === 'transfer_case' ? targetAssignee.id : actionUser.id),
      actionedByName: isOpenSharedOutcome ? '' : (effectiveAssign === 'transfer_case' ? targetAssignee.name : actionUser.name)
    };

    if (effectiveAssign === 'collect_docs') {
      customerUpdates.assignmentType = 'collect_docs';
      customerUpdates.docCollectionAssigneeId = targetAssignee.id;
      customerUpdates.docCollectionAssigneeName = targetAssignee.name;
      customerUpdates.docCollectionAssigneeRole = targetAssignee.role || '';
      customerUpdates.docCollectionAssignedById = actionUser.id;
      customerUpdates.docCollectionAssignedByName = actionUser.name;
      customerUpdates.docCollectionAssignedAt = callDate;
      customerUpdates.docCollectionNote = docCollectionNote || '';
      customerUpdates.docCollectionStatus = 'Pending Collection';
      customerUpdates.originalRmId = actionUser.id;
      customerUpdates.originalRmName = actionUser.name;
    } else if (effectiveAssign === 'transfer_case') {
      customerUpdates.assignmentType = 'transfer_case';
      customerUpdates.assignedBy = actionUser.id;
      customerUpdates.assignedByName = actionUser.name;
      customerUpdates.originalRmId = actionUser.id;
      customerUpdates.originalRmName = actionUser.name;
      customerUpdates.transferredAt = callDate;
    }

    if (outcome === 'Reminder' || outcome === 'Field Visit') {
      customerUpdates.reminderDate = reminderDate;
      customerUpdates.reminderRemark = remarks;
    } else {
      // Clear reminder if marked something else
      customerUpdates.reminderDate = '';
      customerUpdates.reminderRemark = '';
    }

    if (outcome === 'OK' || outcome === 'Field Visit') {
      customerUpdates.status = 'Lead';
      customerUpdates.isLead = true;
    }

    const prevCustomerSnapshot = { ...customer };
    setCustomers(prev => prev.map(c => (c.id === customer.id || c.id === customerId) ? { ...c, ...customerUpdates } : c));
    releaseCallLock(customer.id);

    // Persist call log and customer updates directly into MySQL Backend Database
    try {
      const callRes = await api.telecalling.logCall({
        databaseId: mappedDatabaseId,
        customerId: officialCustomerId,
        customerName: customer.name,
        mobile: customer.mobile,
        type: 'Outgoing',
        outcome,
        remarks: remarks || '',
        reminderDate: (outcome === 'Reminder' || outcome === 'Field Visit') ? reminderDate : null,
        reminderRemark: remarks || null,
        duration,
        calledAt: now.toISOString(),
        callerId: actionUser.id,
        callerName: actionUser.name
      });
      if (callRes && callRes.success && callRes.data) {
        setCalls(prev => [callRes.data, ...prev.filter(x => x.id !== tempCallId && x.id !== callRes.data.id)]);
      }
      const dbCustomerPayload = {
        callingStatus: customerUpdates.callingStatus,
        lastCallDate: customerUpdates.lastCallDate,
        lastActionedBy: customerUpdates.lastActionedBy,
        lastActionedByName: customerUpdates.lastActionedByName,
        assignedTo: customerUpdates.assignedTo,
        assignedName: customerUpdates.assignedName,
        actionedBy: customerUpdates.actionedBy,
        actionedByName: customerUpdates.actionedByName,
        reminderDate: customerUpdates.reminderDate,
        reminderRemark: customerUpdates.reminderRemark
      };
      if (customerUpdates.docCollectionStatus !== undefined) {
        dbCustomerPayload.docCollectionStatus = customerUpdates.docCollectionStatus;
      }
      await api.customers.update(customer.id, dbCustomerPayload);
    } catch (err) {
      setCalls(prev => prev.filter(x => x.id !== tempCallId));
      setCustomers(prev => prev.map(c => (c.id === prevCustomerSnapshot.id ? prevCustomerSnapshot : c)));
      console.warn('[CRM Context] Failed to persist telecalling action to MySQL:', err.message);
      if (!silent) {
        showToast(err?.message || 'Failed to persist telecalling action to database', 'error');
      }
      return false;
    }

    // Save to assign_leads table ONLY when user explicitly selects "Assign Case to User" (or doc collection)
    if (outcome === 'OK' || outcome === 'Field Visit') {
      const leadStatus = outcome === 'Field Visit' ? 'Field Visit Scheduled' : 'Discussion in Progress';
      const cleanCustomerMobile = customer.mobile ? customer.mobile.replace(/\D/g, '') : '';
      const currentLeadRemarks = remarks ? remarks.trim() : '';

      if (effectiveAssign === 'collect_docs' || effectiveAssign === 'transfer_case') {
        const assignmentLeadFields = effectiveAssign === 'collect_docs'
          ? {
              assignmentType: 'collect_docs',
              docCollectionAssigneeId: targetAssignee.id,
              docCollectionAssigneeName: targetAssignee.name,
              docCollectionAssigneeRole: targetAssignee.role || '',
              docCollectionAssignedById: actionUser.id,
              docCollectionAssignedByName: actionUser.name,
              docCollectionAssignedAt: callDate,
              docCollectionNote: docCollectionNote || '',
              docCollectionStatus: 'Pending Collection',
              assignedToId: targetAssignee.id,
              assignedToName: targetAssignee.name,
              assignedToRole: targetAssignee.role || '',
              assignedBy: actionUser.id,
              assignedById: actionUser.id,
              assignedByName: actionUser.name,
              originalRmId: actionUser.id,
              originalRmName: actionUser.name,
              originalRmRole: actionUser.role || 'RM',
              assignedAt: callDate,
              callOutcome: outcome
            }
          : {
              assignmentType: 'transfer_case',
              assignedToId: targetAssignee.id,
              assignedToName: targetAssignee.name,
              assignedToRole: targetAssignee.role || '',
              assignedBy: actionUser.id,
              assignedById: actionUser.id,
              assignedByName: actionUser.name,
              originalRmId: actionUser.id,
              originalRmName: actionUser.name,
              originalRmRole: actionUser.role || 'RM',
              assignedAt: callDate,
              transferredAt: callDate,
              callOutcome: outcome
            };

        const existingLead = leads.find(l =>
          (mappedDatabaseId && (l.databaseId === mappedDatabaseId || l.sourceCustomerId === mappedDatabaseId)) ||
          (officialCustomerId && l.customerId === officialCustomerId) ||
          (cleanCustomerMobile && l.mobile && l.mobile.replace(/\D/g, '') === cleanCustomerMobile)
        );

        if (existingLead) {
          const prevLeadSnapshot = { ...existingLead };
          const updatedLeadObj = {
            ...existingLead,
            databaseId: existingLead.databaseId || mappedDatabaseId,
            sourceCustomerId: existingLead.sourceCustomerId || mappedDatabaseId || customer.id,
            customerId: officialCustomerId || existingLead.customerId || null,
            status: leadStatus,
            actionedBy: targetAssignee.id,
            actionedByName: targetAssignee.name,
            remarks: currentLeadRemarks || existingLead.remarks || '',
            ...assignmentLeadFields
          };
          setLeads(prevLeads => prevLeads.map(l => l.id === existingLead.id ? updatedLeadObj : l));
          try {
            const leadRes = await api.leads.update(existingLead.id, updatedLeadObj);
            if (leadRes && leadRes.success && leadRes.data) {
              setLeads(prevLeads => prevLeads.map(l => l.id === existingLead.id ? leadRes.data : l));
            }
          } catch (err) {
            setLeads(prevLeads => prevLeads.map(l => l.id === existingLead.id ? prevLeadSnapshot : l));
            console.warn('[CRM Context] Failed to update assigned lead in MySQL:', err.message);
            if (!silent) showToast(err?.message || 'Failed to save lead assignment to database', 'error');
            return false;
          }
        } else {
          const isUnknown = customer.customerType === 'unknown' || customer.name === 'Unknown / Lead';
          const tempLeadId = getNextSequentialLocalId(leads, 'LEAD');
          const newLead = {
            id: tempLeadId,
            databaseId: mappedDatabaseId,
            sourceCustomerId: mappedDatabaseId || customer.id,
            customerId: officialCustomerId,
            customerName: isUnknown ? 'Unknown / Lead' : (customer.name || 'Prospect Client'),
            customerType: customer.customerType || (isUnknown ? 'unknown' : 'known'),
            mobile: customer.mobile,
            business: customer.business || '',
            city: customer.city || '',
            state: customer.state || '',
            databaseType: customer.databaseType || '',
            referenceFrom: customer.referenceFrom || '',
            documents: customer.documents || [],
            requiredService: customer.services?.[0]?.name || customer.requiredService || '',
            estimatedAmount: Number(customer.loanRequirement) || Number(customer.estimatedAmount) || 0,
            source: customer.source || 'Database',
            status: leadStatus,
            actionedBy: targetAssignee.id,
            actionedByName: targetAssignee.name,
            remarks: currentLeadRemarks,
            ...assignmentLeadFields
          };
          setLeads(prevLeads => [newLead, ...prevLeads]);
          try {
            const res = await api.leads.create(newLead);
            if (res && res.success && res.data) {
              setLeads(prevLeads => [res.data, ...prevLeads.filter(l => l.id !== tempLeadId && l.id !== res.data.id)]);
            }
          } catch (err) {
            setLeads(prevLeads => prevLeads.filter(l => l.id !== tempLeadId));
            console.warn('[CRM Context] Failed to persist assigned lead to MySQL:', err.message);
            if (!silent) showToast(err?.message || 'Failed to save lead assignment to database', 'error');
            return false;
          }
        }

        if (effectiveAssign === 'collect_docs') {
          recordLifecycleEvent({
            mobile: customer.mobile,
            customerId: customer.isCustomer ? (customer.customerId || customer.id) : '',
            customerName: customer.name,
            stage: 'Document Collection',
            action: 'Assigned to Collect Documents Only',
            fromStatus: leadStatus,
            toStatus: 'Pending Collection',
            actorId: actionUser.id,
            actorName: actionUser.name,
            actorRole: actionUser.role || 'RM',
            assigneeId: targetAssignee.id,
            assigneeName: targetAssignee.name,
            assigneeRole: targetAssignee.role || '',
            details: docCollectionNote
              ? `Docs needed: ${docCollectionNote}${currentLeadRemarks ? ` • Call notes: ${currentLeadRemarks}` : ''}`
              : `Assigned to ${targetAssignee.name} (${targetAssignee.role}) for document collection`
          });
          if (!silent) showToast(`Sent for Document Collection to ${targetAssignee.name} (${targetAssignee.role})!`, 'success');
        } else {
          recordLifecycleEvent({
            mobile: customer.mobile,
            customerId: customer.isCustomer ? (customer.customerId || customer.id) : '',
            customerName: customer.name,
            stage: 'Lead Assignment',
            action: 'Case Assigned to Other User',
            fromStatus: leadStatus,
            toStatus: `Assigned to ${targetAssignee.name} (${targetAssignee.role})`,
            actorId: actionUser.id,
            actorName: actionUser.name,
            actorRole: actionUser.role || 'RM',
            assigneeId: targetAssignee.id,
            assigneeName: targetAssignee.name,
            assigneeRole: targetAssignee.role || '',
            details: `Transferred to ${targetAssignee.name} (${targetAssignee.role})${currentLeadRemarks ? ` • ${currentLeadRemarks}` : ''}`
          });
          if (!silent) showToast(`Case assigned to ${targetAssignee.name} (${targetAssignee.role})! Notification sent.`, 'success');
        }
      } else {
        // Handle Myself: keep response in calls table only (do not insert into assign_leads)
        recordLifecycleEvent({
          mobile: customer.mobile,
          customerId: customer.isCustomer ? (customer.customerId || customer.id) : '',
          customerName: customer.name,
          stage: 'Telecalling',
          action: `Status Changed to ${leadStatus}`,
          fromStatus: customer.callingStatus || 'Pending',
          toStatus: leadStatus,
          actorId: actionUser.id,
          actorName: actionUser.name,
          actorRole: actionUser.role || 'RM',
          assigneeId: actionUser.id,
          assigneeName: actionUser.name,
          assigneeRole: actionUser.role || 'RM',
          details: currentLeadRemarks || `Saved response (${outcome}) for self follow-up`
        });
        if (!silent) showToast(`Contact saved as ${outcome}!`, 'success');
      }
    } else if (isOpenSharedOutcome) {
      if (!silent) showToast(`Response (${outcome}) saved! Number remains visible to all users.`, 'success');
    } else {
      if (!silent) showToast(`Response saved! Number now follows you (${currentUser?.name || 'RM'})`, 'success');
    }
    return true;
  };

  // ----------------------------------------------------
  // DAILY ACTIVITIES & BULK EXCEL UPLOAD
  // ----------------------------------------------------
  const addDailyActivity = async (activity) => {
    const cleanMobile = String(activity.mobile || '').replace(/\D/g, '').slice(-10);
    if (cleanMobile.length === 10) {
      const existingCust = customers.find(
        c =>
          (c.mobile && c.mobile.replace(/\D/g, '').slice(-10) === cleanMobile) ||
          (c.altMobile && c.altMobile.replace(/\D/g, '').slice(-10) === cleanMobile)
      );
      if (existingCust) {
        showToast(
          `Mobile number already exists in ${existingCust.databaseType ? existingCust.databaseType.toUpperCase() + ' ' : ''}Database (${existingCust.name || 'Unknown'})`,
          'error'
        );
        return null;
      }
    }

    const now = new Date();
    const dateStr = getISTDateISO();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    const isKnown = activity.customerType === 'known';
    const classification = isKnown ? 'New Database - Known' : 'New Database - Unknown';

    const resolvedReference = (activity.source === 'Reference' || activity.source === 'Bills') ? (activity.referenceFrom || '') : '';
    const resolvedCity = activity.city || activity.location || '';

    const tempDbId = getNextSequentialLocalId(customers, 'DB');
    let newActivity = normalizeRecordContacts({
      id: tempDbId,
      databaseId: tempDbId,
      customerId: null,
      customerName: isKnown ? (activity.customerName || 'Customer') : 'Unknown / Lead',
      mobile: activity.mobile,
      business: activity.business || 'Business / Trading',
      customerType: activity.customerType,
      city: resolvedCity,
      location: resolvedCity,
      state: activity.state || '',
      source: activity.source,
      referenceFrom: resolvedReference,
      submittedBy: currentUser?.id || 'admin',
      submittedByName: currentUser?.name || 'Admin',
      submissionDate: dateStr,
      submissionTime: timeStr,
      classifiedTo: classification,
      status: 'Saved'
    });

    setActivities(prev => [newActivity, ...prev]);

    // Persist Daily Activity to MySQL Backend (saves directly into new_database table, NOT customers table)
    try {
      const res = await api.dailyActivities.create(newActivity);
      if (res && res.success && res.data) {
        newActivity = { ...newActivity, ...res.data };
        setActivities(prev => [newActivity, ...prev.filter(a => a.id !== res.data.id && a.id !== tempDbId)]);
      } else {
        throw new Error(res?.message || 'Failed to save daily activity to database');
      }
    } catch (err) {
      setActivities(prev => prev.filter(a => a.id !== tempDbId));
      showToast(err?.message || 'Failed to save daily activity to database.', 'error');
      return null;
    }

    // Keep in-memory database view updated for CustomerDatabasePage (as raw database contact, NOT official customer)
    const newDbContact = {
      id: newActivity.id,
      databaseId: newActivity.databaseId || newActivity.id,
      customerId: null,
      isCustomer: false,
      name: newActivity.customerName,
      mobile: newActivity.mobile,
      business: newActivity.business,
      location: resolvedCity,
      customerType: activity.customerType,
      contactType: isKnown ? 'Known Contact' : 'Unknown Contact',
      databaseType: 'new',
      source: activity.source,
      referenceFrom: resolvedReference,
      submittedBy: newActivity.submittedBy,
      submittedByName: newActivity.submittedByName,
      submissionDate: dateStr,
      submissionTime: timeStr,
      createdAt: dateStr
    };
    setCustomers(prev => [newDbContact, ...prev.filter(c => c.id !== newDbContact.id && c.id !== tempDbId)]);

    showToast(`Activity saved to New Database (${isKnown ? 'Known' : 'Unknown'})`, 'success');
    return newActivity;
  };

  // Bulk Excel import processor with mobile validation and duplicate detection
  const processBulkExcelImport = (rawRows, extraExistingMobiles = []) => {
    const existingMobiles = new Set();
    customers.forEach(c => {
      const m1 = (c.mobile || '').replace(/\D/g, '').slice(-10);
      const m2 = (c.altMobile || '').replace(/\D/g, '').slice(-10);
      if (m1.length === 10) existingMobiles.add(m1);
      if (m2.length === 10) existingMobiles.add(m2);
    });
    (activities || []).forEach(a => {
      const m = (a.mobile || '').replace(/\D/g, '').slice(-10);
      if (m.length === 10) existingMobiles.add(m);
    });
    (extraExistingMobiles || []).forEach(m => {
      const m10 = String(m || '').replace(/\D/g, '').slice(-10);
      if (m10.length === 10) existingMobiles.add(m10);
    });

    let importedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const newCustomersToAdd = [];
    const previewList = [];

    rawRows.forEach((row, idx) => {
      // Find mobile column regardless of header case, spacing, or suffix (e.g. "MOBILE NO", "Mobile No.", "Phone Number")
      // Strip Excel XML control escape artifacts like _x001A_ / _x0005_
      const cleanExcelText = (val) =>
        String(val ?? '').replace(/_x[0-9a-fA-F]{4}_/g, '').replace(/\s+/g, ' ').trim();

      const mobileRaw = cleanExcelText(extractMobileFromRow(row));
      const allDigits = mobileRaw.replace(/\D/g, '');
      const hasAnyNumber = allDigits.length > 0;

      const tenDigit = extractIndianMobile10(mobileRaw);
      const isValidIndian = tenDigit.length === 10;
      const dedupeKey = isValidIndian ? tenDigit : (allDigits.length >= 6 ? `raw:${allDigits}` : '');
      const isDuplicate = Boolean(dedupeKey && existingMobiles.has(dedupeKey));

      const rawName = cleanExcelText(
        row['Customer / Proprietor Name'] || row['Customer Name'] || row['Proprietor Name'] || row.Name || row.name || ''
      );
      const name = rawName;
      const business = cleanExcelText(
        row['Business / Occupation'] || row.Business || row.business || row['Occupation'] || ''
      );
      const state = cleanExcelText(row.State || row.state || '');
      const source = row.Source || row.source || 'Bills';
      const referenceFrom = cleanExcelText(row.Reference || row.reference || row.referenceFrom || row['Reference Name'] || '');
      const type = (row.Type || row.type || (rawName.toLowerCase().includes('unknown') ? 'unknown' : 'known')).toLowerCase();

      const formattedMobile = isValidIndian ? `+91 ${tenDigit}` : mobileRaw;

      let status = 'valid';
      if (!hasAnyNumber) {
        status = 'invalid';
        invalidCount++;
      } else if (isDuplicate) {
        status = 'duplicate';
        duplicateCount++;
      } else {
        status = 'valid';
        importedCount++;
        if (dedupeKey) existingMobiles.add(dedupeKey); // prevent within-file duplicate

        newCustomersToAdd.push({
          name: type === 'unknown' ? 'Unknown / Lead' : name,
          mobile: formattedMobile,
          business,
          state,
          databaseType: 'new',
          customerType: type === 'unknown' ? 'unknown' : 'known',
          source: ['Bills', 'Open Source', 'Reference'].includes(source) ? source : 'Bills',
          referenceFrom,
          assignedTo: currentUser?.id || '',
          assignedName: currentUser?.name || ''
        });
      }

      previewList.push({
        id: idx + 1,
        name,
        rawMobile: mobileRaw,
        mobileFormatted: formattedMobile,
        business,
        state,
        type,
        source,
        referenceFrom,
        sheetName: row.SheetName || '',
        status
      });
    });

    return {
      previewList,
      importedCount,
      duplicateCount,
      invalidCount,
      summary: {
        total: rawRows.length,
        imported: importedCount,
        duplicates: duplicateCount,
        invalid: invalidCount
      },
      commitImport: async (overrideReferenceFrom = '') => {
        if (newCustomersToAdd.length === 0) return;

        const nowStr = getISTDateISO();
        const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
        const resolvedRef = String(overrideReferenceFrom || '').trim();

        const payloadItems = newCustomersToAdd.map(cust => ({
          ...cust,
          referenceFrom: resolvedRef || cust.referenceFrom || '',
          submittedBy: currentUser?.id || 'admin',
          submittedByName: currentUser?.name || 'Admin',
          submissionDate: nowStr,
          submissionTime: timeStr,
          callingStatus: 'Pending',
          lastCallDate: '',
          reminderDate: '',
          reminderRemark: '',
          createdAt: nowStr,
          documents: cust.documents || [],
          services: cust.services || []
        }));

        try {
          const res = await api.dailyActivities.createBulk(payloadItems);
          const savedRows = Array.isArray(res?.data) ? res.data : [];

          if (savedRows.length > 0) {
            const normalizedSavedCustomers = savedRows.map(row => ({
              ...row,
              databaseId: row.databaseId || row.id,
              customerId: null,
              databaseType: 'new',
              isCustomer: false,
              documents: [],
              services: []
            }));
            setCustomers(prev => [...normalizedSavedCustomers, ...prev]);
            setActivities(prev => [...savedRows, ...prev]);
          }

          showToast(
            `Successfully imported ${savedRows.length} records into New Database (Skipped ${duplicateCount} duplicates)`,
            'success'
          );
        } catch (err) {
          console.error('[Bulk Import Error]', err);
          showToast(err?.message || 'Failed to save bulk Excel records to database.', 'error');
        }
      }
    };
  };

  // ----------------------------------------------------
  // PERFORMANCE - CASE DISPOSITION
  // ----------------------------------------------------
  const normalizePerformanceCase = (c) => {
    if (!c) return c;
    return normalizeRecordContacts({
      ...c,
      submittedBy: c.submittedBy || c.employeeId || '',
      submittedByName: c.submittedByName || c.employeeName || 'Staff',
      employeeId: c.employeeId || c.submittedBy || '',
      employeeName: c.employeeName || c.submittedByName || 'Staff',
      mobile: c.mobile || c.customerMobile || '',
      customerMobile: c.customerMobile || c.mobile || '',
      details: c.details || c.remarks || '',
      caseAmount: Number(c.caseAmount) || 0,
      approvedBy: c.approvedBy || c.actionedBy || '',
      rejectionRemarks: c.rejectionRemarks || (c.status === 'Rejected' ? (c.remarks || '') : '')
    });
  };

  const submitPerformanceCase = async (data) => {
    const tempId = `CASE-${Date.now().toString().slice(-4)}`;
    const todayStr = getISTDateISO();
    const empId = data.submittedBy || data.employeeId || currentUser?.id || '';
    const empName = data.submittedByName || data.employeeName || currentUser?.name || 'Staff';
    const newCase = normalizePerformanceCase({
      id: tempId,
      employeeId: empId,
      employeeName: empName,
      employeeRole: currentUser?.role || '',
      customerName: data.customerName,
      customerMobile: data.mobile || data.customerMobile || '',
      mobile: data.mobile || data.customerMobile || '',
      caseType: data.caseType || 'Loan / Advisory Case',
      caseAmount: Number(data.caseAmount) || 0,
      bankName: data.bankName || '',
      caseDate: data.caseDate || todayStr,
      details: data.details || '',
      remarks: data.details || '',
      submittedBy: empId,
      submittedByName: empName,
      status: 'Pending Approval',
      approvedBy: '',
      approvalDate: '',
      rejectionRemarks: ''
    });

    setPerformanceCases(prev => [newCase, ...(prev || [])]);
    try {
      const res = await api.performance.create({
        employeeId: empId,
        employeeName: empName,
        employeeRole: currentUser?.role || '',
        customerName: data.customerName,
        customerMobile: data.mobile || data.customerMobile || '',
        caseType: data.caseType || 'Loan / Advisory Case',
        caseAmount: Number(data.caseAmount) || 0,
        bankName: data.bankName || '',
        caseDate: data.caseDate || todayStr,
        remarks: data.details || ''
      });
      if (res && res.success && res.data) {
        const saved = normalizePerformanceCase(res.data);
        setPerformanceCases(prev => [saved, ...(prev || []).filter(c => c.id !== tempId && c.id !== saved.id)]);
      }
      showToast('Case submitted for Admin/Manager approval', 'success');
    } catch (err) {
      showToast(err?.message || 'Failed to save performance case to database', 'error');
    }
  };

  const approvePerformanceCase = async (caseId) => {
    const now = getISTDateISO();
    const approverName = currentUser?.name ? `${currentUser.name} (${currentUser.role})` : 'Admin';

    setPerformanceCases(prev => (prev || []).map(c => {
      if (c.id === caseId) {
        return {
          ...c,
          status: 'Approved',
          approvedBy: approverName,
          actionedBy: approverName,
          approvalDate: now,
          rejectionRemarks: ''
        };
      }
      return c;
    }));
    try {
      const res = await api.performance.updateStatus(caseId, {
        status: 'Approved',
        actionedBy: approverName,
        approvalDate: now,
        remarks: null
      });
      if (res && res.success && res.data) {
        const saved = normalizePerformanceCase(res.data);
        setPerformanceCases(prev => (prev || []).map(c => (c.id === caseId ? saved : c)));
      }
      showToast('Case Approved successfully! Performance totals updated.', 'success');
    } catch (err) {
      showToast(err?.message || 'Failed to approve performance case', 'error');
    }
  };

  const rejectPerformanceCase = async (caseId, remarks) => {
    const now = getISTDateISO();
    const approverName = currentUser?.name ? `${currentUser.name} (${currentUser.role})` : 'Admin';
    const finalRemarks = remarks || 'Does not meet credit norms';

    setPerformanceCases(prev => (prev || []).map(c => {
      if (c.id === caseId) {
        return {
          ...c,
          status: 'Rejected',
          approvedBy: approverName,
          actionedBy: approverName,
          approvalDate: now,
          rejectionRemarks: finalRemarks,
          remarks: finalRemarks
        };
      }
      return c;
    }));
    try {
      const res = await api.performance.updateStatus(caseId, {
        status: 'Rejected',
        actionedBy: approverName,
        approvalDate: now,
        remarks: finalRemarks
      });
      if (res && res.success && res.data) {
        const saved = normalizePerformanceCase(res.data);
        setPerformanceCases(prev => (prev || []).map(c => (c.id === caseId ? saved : c)));
      }
      showToast('Case marked as Rejected', 'info');
    } catch (err) {
      showToast(err?.message || 'Failed to reject performance case', 'error');
    }
  };

  // ----------------------------------------------------
  // RESIGNATION & ADVANCE
  // ----------------------------------------------------
  const submitResignation = async (data) => {
    if (!currentUser) return null;
    const todayStr = data.resignationDate || getISTDateISO();
    const tempId = `RES-TMP-${Date.now().toString().slice(-4)}`;
    const lastWorking = data.expectedLastWorkingDate || data.lastWorkingDate || '';
    const newRes = {
      id: tempId,
      employeeId: currentUser?.id || '',
      employeeName: currentUser?.name || 'Staff',
      employeeRole: currentUser?.role || 'Staff',
      role: currentUser?.role || 'Staff',
      department: currentUser?.department || '',
      resignationDate: todayStr,
      lastWorkingDate: lastWorking,
      expectedLastWorkingDate: lastWorking,
      reason: data.reason || '',
      status: 'Pending Approval',
      reviewedBy: ''
    };
    setResignations(prev => [newRes, ...(prev || [])]);

    try {
      const res = await api.resignations.submit({
        employeeId: newRes.employeeId,
        employeeName: newRes.employeeName,
        employeeRole: newRes.employeeRole,
        resignationDate: todayStr,
        expectedLastWorkingDate: lastWorking || null,
        lastWorkingDate: lastWorking || null,
        reason: newRes.reason
      });
      if (res && res.success && res.data) {
        const saved = {
          ...res.data,
          lastWorkingDate: res.data.lastWorkingDate || res.data.expectedLastWorkingDate || lastWorking
        };
        setResignations(prev => [saved, ...(prev || []).filter(r => r && r.id !== tempId && r.id !== saved.id)]);
        showToast('Resignation request submitted', 'success');
        return saved;
      }
      throw new Error(res?.message || 'Failed to save resignation to database.');
    } catch (err) {
      setResignations(prev => (prev || []).filter(r => r && r.id !== tempId));
      showToast(err?.message || 'Failed to save resignation to database.', 'error');
      return null;
    }
  };

  const updateResignationStatus = async (id, status, remarks = '') => {
    const actor = `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`;
    const nowIso = new Date().toISOString();
    setResignations(prev => (prev || []).map(r => r.id === id ? {
      ...r,
      status,
      actionedBy: actor,
      actionedAt: nowIso,
      actionRemarks: remarks || r.actionRemarks || '',
      reviewedBy: actor
    } : r));

    try {
      const res = await api.resignations.updateStatus(id, {
        status,
        actionedBy: actor,
        actionRemarks: remarks || ''
      });
      if (res && res.success && res.data) {
        setResignations(prev => (prev || []).map(r => r.id === id ? {
          ...r,
          ...res.data,
          lastWorkingDate: res.data.lastWorkingDate || res.data.expectedLastWorkingDate || r.lastWorkingDate
        } : r));
      }
      showToast(`Resignation ${status}`, 'info');
    } catch (err) {
      showToast(err?.message || 'Failed to update resignation status in database.', 'error');
    }
  };

  const submitAdvance = async (data) => {
    if (!currentUser) return null;
    const todayStr = getISTDateISO();
    const tempId = `ADV-TMP-${Date.now().toString().slice(-4)}`;
    const newAdv = {
      id: tempId,
      employeeId: currentUser?.id || '',
      employeeName: currentUser?.name || 'Staff',
      employeeRole: currentUser?.role || '',
      requestedAmount: Number(data.requestedAmount) || 0,
      requestDate: todayStr,
      neededByDate: data.neededByDate || '',
      reason: data.reason || '',
      status: 'Pending Approval',
      reviewedBy: '',
      reviewDate: ''
    };
    setAdvanceAmounts(prev => [newAdv, ...(prev || [])]);

    try {
      const res = await api.advances.request({
        employeeId: newAdv.employeeId,
        employeeName: newAdv.employeeName,
        employeeRole: newAdv.employeeRole,
        requestedAmount: newAdv.requestedAmount,
        reason: newAdv.reason,
        neededByDate: newAdv.neededByDate || null,
        requestDate: todayStr
      });
      if (res && res.success && res.data) {
        const saved = res.data;
        setAdvanceAmounts(prev => [saved, ...(prev || []).filter(a => a && a.id !== tempId && a.id !== saved.id)]);
        showToast('Advance amount request submitted', 'success');
        return saved;
      }
      throw new Error(res?.message || 'Failed to save advance request to database.');
    } catch (err) {
      setAdvanceAmounts(prev => (prev || []).filter(a => a && a.id !== tempId));
      showToast(err?.message || 'Failed to save advance request to database.', 'error');
      return null;
    }
  };

  const updateAdvanceStatus = async (id, status, remarks = '', { approvalType = 'Full', approvedAmount = null } = {}) => {
    const actor = `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`;
    const nowIso = new Date().toISOString();
    const prevAdvances = advanceAmounts;
    const targetAdv = (advanceAmounts || []).find(a => a.id === id);
    const reqAmt = Number(targetAdv?.requestedAmount || 0);
    const finalApprovedAmt = status === 'Approved'
      ? (approvalType === 'Partial' ? Number(approvedAmount || 0) : reqAmt)
      : 0;

    setAdvanceAmounts(prev => (prev || []).map(a => a.id === id ? {
      ...a,
      status,
      approvalType: status === 'Approved' ? approvalType : null,
      approvedAmount: finalApprovedAmt,
      paymentStatus: status === 'Approved' ? 'Pending Payout' : 'Cancelled',
      actionedBy: actor,
      actionedAt: nowIso,
      actionRemarks: remarks || a.actionRemarks || '',
      reviewedBy: actor,
      reviewDate: getISTDateISO()
    } : a));

    try {
      const res = await api.advances.updateStatus(id, {
        status,
        actionedBy: actor,
        actionRemarks: remarks || '',
        approvalType: status === 'Approved' ? approvalType : undefined,
        approvedAmount: status === 'Approved' ? finalApprovedAmt : undefined
      });
      if (res && res.success && res.data) {
        setAdvanceAmounts(prev => (prev || []).map(a => a.id === id ? { ...a, ...res.data } : a));
      }
      showToast(`Advance request ${status}`, 'info');
      return res?.data || true;
    } catch (err) {
      setAdvanceAmounts(prevAdvances);
      showToast(err?.message || 'Failed to update advance status in database.', 'error');
      return null;
    }
  };

  const recordAdvancePayout = async (id, { paymentMode, paymentReference = '', paymentRemarks = '' }) => {
    const prevAdvance = (advanceAmounts || []).find(a => a.id === id) || null;
    if (prevAdvance && prevAdvance.paymentStatus === 'Paid') {
      showToast('Advance payout has already been recorded.', 'error');
      return null;
    }
    const actor = `${currentUser?.name || 'Ops'} (${currentUser?.role || 'Ops'})`;
    const nowIso = new Date().toISOString();
    setAdvanceAmounts(prev => (prev || []).map(a => a.id === id ? {
      ...a,
      paymentStatus: 'Paid',
      paymentMode,
      paymentReference,
      paymentRemarks,
      paidBy: actor,
      paidAt: nowIso
    } : a));

    try {
      const res = await api.advances.recordPayout(id, {
        paymentMode,
        paymentReference,
        paymentRemarks,
        paidBy: actor
      });
      if (res && res.success && res.data) {
        setAdvanceAmounts(prev => (prev || []).map(a => a.id === id ? { ...a, ...res.data } : a));
      }
      showToast(`Advance payout recorded via ${paymentMode}!`, 'success');
      return res?.data || true;
    } catch (err) {
      if (prevAdvance) {
        setAdvanceAmounts(prev => (prev || []).map(a => (a.id === id ? prevAdvance : a)));
      }
      showToast(err?.message || 'Failed to record payout in database.', 'error');
      return null;
    }
  };

  // Punch In Action (Punch Only for In Time, tracked with 24-hour timestamp)
  // Date format strictly: DD-MM-YYYY
  const punchIn = async () => {
    if (!currentUser) return { success: false, message: 'Please log in to punch attendance' };
    const nowMs = Date.now();
    const todayIso = getISTDateISO(nowMs);
    if (isSundayDate(todayIso)) {
      showToast('Today is Sunday (Weekly Holiday). Attendance punch is not required.', 'info');
      return { success: false, message: 'Today is Sunday (Weekly Holiday).' };
    }
    const todayHoliday = getHolidayForDate(todayIso, holidays);
    if (todayHoliday) {
      showToast(`Today is a company holiday: ${todayHoliday.name}. Attendance punch is not required.`, 'info');
      return { success: false, message: `Today is a holiday: ${todayHoliday.name}`, holiday: todayHoliday };
    }
    if (currentUser?.role === 'Admin') {
      showToast('Admin accounts are exempted from attendance in-punch.', 'info');
      return { success: false, message: 'Admin accounts are exempted from attendance in-punch.' };
    }
    const todayDate = getISTDateDDMMYYYY(nowMs); // Strictly IST (UTC+05:30) DD-MM-YYYY
    const nowTime = formatISTTime(nowMs, false);

    // Check if user already punched in for TODAY's calendar date (DD-MM-YYYY) directly from MySQL state
    const todayPunch = attendance.find(a =>
      a.employeeId === currentUser.id && formatDateDDMMYYYY(a.date) === todayDate
    );

    if (todayPunch) {
      showToast(`Already Punched In (${todayPunch.date} at ${todayPunch.inTime})`, 'info');
      return { success: false, alreadyPunched: true, record: todayPunch };
    }

    let savedRecord = {
      id: `ATT-${currentUser.id}-${todayDate}`,
      employeeId: currentUser.id,
      employeeName: currentUser.name,
      employeeRole: currentUser.role,
      role: currentUser.role,
      date: todayDate, // Format strictly DD-MM-YYYY
      inTime: nowTime,
      inTimestamp: nowMs,
      punchedAt: nowMs,
      punchedAtIso: new Date(nowMs).toISOString(),
      status: 'Present',
      punchMode: 'Direct Web In-Punch',
      remarks: 'Punch In Completed'
    };

    // Optimistically update React state
    setAttendance(prev => [savedRecord, ...prev.filter(a => !(a.employeeId === currentUser.id && formatDateDDMMYYYY(a.date) === todayDate))]);

    // Persist to MySQL Backend Database
    try {
      const res = await api.attendance.punchIn({
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeRole: currentUser.role,
        date: todayDate,
        inTime: nowTime,
        inTimestamp: nowMs,
        remarks: 'Punch In Completed'
      });
      if (res && res.success && res.data) {
        savedRecord = { ...savedRecord, ...res.data };
        setAttendance(prev => [savedRecord, ...prev.filter(a => a.id !== res.data.id && !(a.employeeId === currentUser.id && formatDateDDMMYYYY(a.date) === todayDate))]);
        if (res.alreadyPunched) {
          showToast(`Already Punched In (${savedRecord.date} at ${savedRecord.inTime})`, 'info');
          return { success: false, alreadyPunched: true, record: savedRecord };
        }
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist attendance punch to MySQL:', err.message);
    }

    showToast(`Punch In Successful at ${nowTime} (${todayDate})`, 'success');
    return { success: true, record: savedRecord };
  };

  // ----------------------------------------------------
  // LEAVE MANAGEMENT & APPROVAL WORKFLOW
  // ----------------------------------------------------
  const requestLeave = async (leaveData) => {
    if (!currentUser) return null;
    if (currentUser?.role === 'Admin') {
      showToast('Admin accounts do not submit leave applications.', 'info');
      return null;
    }
    const todayStr = getISTDateISO();
    const startIso = String(leaveData.startDate || '').slice(0, 10);
    const endIso = String(leaveData.endDate || leaveData.startDate || '').slice(0, 10);
    if (!startIso || startIso < todayStr || endIso < todayStr) {
      showToast('Past dates are not allowed for leave requests.', 'error');
      return null;
    }

    const isHalfDay = !!leaveData.isHalfDay;
    const rawDays = Number(leaveData.daysCount);
    const daysCount = isHalfDay ? 0.5 : rawDays;
    if (!Number.isFinite(daysCount) || daysCount <= 0) {
      showToast('Leave request must have at least 0.5 working days.', 'error');
      return null;
    }

    const hasOverlap = (leaves || []).some(l => {
      if (!l || l.employeeId !== currentUser.id) return false;
      if (!['Pending Approval', 'Approved'].includes(l.status)) return false;
      const exStart = String(l.startDate || '').slice(0, 10);
      const exEnd = String(l.endDate || l.startDate || '').slice(0, 10);
      return exStart && exEnd && startIso <= exEnd && endIso >= exStart;
    });
    if (hasOverlap) {
      showToast('You already have a Pending or Approved leave overlapping these dates.', 'error');
      return null;
    }

    const tempId = `LV-TMP-${Date.now().toString().slice(-4)}`;
    const halfDaySession = leaveData.halfDaySession || '';
    const duration = isHalfDay
      ? `0.5 Day (${halfDaySession || 'Half Day'})`
      : `${daysCount} Day${daysCount > 1 ? 's' : ''}`;

    const newLeave = {
      id: tempId,
      employeeId: currentUser.id,
      employeeName: currentUser.name,
      employeeRole: currentUser.role,
      leaveType: leaveData.leaveType || 'Casual Leave (CL)',
      startDate: leaveData.startDate,
      endDate: leaveData.endDate || leaveData.startDate,
      daysCount,
      isHalfDay,
      halfDaySession,
      duration,
      reason: leaveData.reason || '',
      status: 'Pending Approval',
      requestedAt: new Date().toISOString(),
      appliedOn: todayStr,
      actionedBy: '',
      actionedAt: '',
      actionRemarks: ''
    };

    setLeaves(prev => [newLeave, ...(prev || [])]);

    try {
      const res = await api.leaves.apply({
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeRole: currentUser.role,
        leaveType: newLeave.leaveType,
        startDate: newLeave.startDate,
        endDate: newLeave.endDate,
        daysCount,
        isHalfDay,
        halfDaySession,
        duration,
        reason: newLeave.reason,
        appliedOn: todayStr
      });
      if (res && res.success && res.data) {
        const saved = { ...newLeave, ...res.data, daysCount, isHalfDay, halfDaySession };
        setLeaves(prev => [saved, ...(prev || []).filter(l => l.id !== tempId && l.id !== saved.id)]);
        showToast(`Leave application submitted (${saved.id}) for ${duration}! Waiting for Admin approval.`, 'success');
        try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
        return saved;
      }
    } catch (err) {
      setLeaves(prev => (prev || []).filter(l => l.id !== tempId));
      showToast(err?.message || 'Failed to save leave application to database.', 'error');
      return null;
    }

    return newLeave;
  };

  const updateLeaveDecision = async (leaveId, status, remarks = '') => {
    const nowIso = new Date().toISOString();
    const actor = `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`;
    const defaultRemark = status === 'Approved' ? 'Leave request approved' : 'Leave request declined';
    const finalRemarks = remarks || defaultRemark;

    setLeaves(prev => (prev || []).map(l => l.id === leaveId ? {
      ...l,
      status,
      actionedBy: actor,
      actionedAt: nowIso,
      actionRemarks: finalRemarks
    } : l));

    try {
      const res = await api.leaves.updateStatus(leaveId, {
        status,
        actionedBy: actor,
        actionRemarks: finalRemarks
      });
      if (res && res.success && res.data) {
        setLeaves(prev => (prev || []).map(l => l.id === leaveId ? { ...l, ...res.data } : l));
      }
    } catch (err) {
      showToast(err?.message || `Failed to update leave status in database.`, 'error');
    }

    showToast(`Leave requisition ${leaveId} has been ${status.toUpperCase()}!`, status === 'Approved' ? 'success' : 'info');
    try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
  };

  const approveLeave = (leaveId, remarks = '') => updateLeaveDecision(leaveId, 'Approved', remarks);
  const rejectLeave = (leaveId, remarks = '') => updateLeaveDecision(leaveId, 'Rejected', remarks);

  // ----------------------------------------------------
  // COMPANY HOLIDAY MANAGEMENT (Admin only, visible to all users)
  // ----------------------------------------------------
  const addHoliday = async (holidayData) => {
    if (!currentUser || (currentUser.role !== 'Admin' && currentUser.role !== 'Manager')) {
      showToast('Only Admin / Manager can declare company holidays.', 'error');
      return null;
    }
    if (!holidayData.name?.trim() || !holidayData.date) {
      showToast('Please provide both holiday title and date.', 'error');
      return null;
    }
    const todayIso = getISTDateISO();
    if (holidayData.date < todayIso) {
      showToast('Past dates cannot be declared as holidays.', 'error');
      return null;
    }
    const existingHoliday = (holidays || []).find(h => h.date === holidayData.date);
    if (existingHoliday) {
      showToast(`A holiday ("${existingHoliday.name}") already exists on ${formatDateDDMMYYYY(holidayData.date)}.`, 'error');
      return null;
    }
    const tempId = `HOL-TMP-${Date.now().toString().slice(-4)}`;
    const actor = `${currentUser.name} (${currentUser.role})`;
    const newHoliday = {
      id: tempId,
      name: holidayData.name.trim(),
      date: holidayData.date, // format YYYY-MM-DD
      type: holidayData.type || 'Company Declared Holiday',
      declaredBy: actor,
      createdBy: actor,
      createdAt: new Date().toISOString(),
      notes: holidayData.notes || '',
      description: holidayData.notes || ''
    };
    setHolidays(prev => [...(prev || []), newHoliday].sort((a, b) => a.date.localeCompare(b.date)));
    try {
      const res = await api.holidays.create(newHoliday);
      if (res && res.success && res.data) {
        setHolidays(prev => {
          const filtered = (prev || []).filter(h => h.id !== tempId && h.id !== res.data.id && h.date !== res.data.date);
          return [...filtered, res.data].sort((a, b) => a.date.localeCompare(b.date));
        });
        showToast(`Holiday "${res.data.name}" declared for ${formatDateDDMMYYYY(res.data.date)}! Notification sent to all users.`, 'success');
        try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
        return res.data;
      }
      throw new Error(res?.message || 'Failed to save holiday to database.');
    } catch (err) {
      setHolidays(prev => (prev || []).filter(h => h.id !== tempId));
      showToast(err?.message || 'Failed to save holiday to database.', 'error');
      return null;
    }
  };

  const deleteHoliday = async (holidayId) => {
    if (!checkCanEditOrDelete('remove company holidays')) return;
    setHolidays(prev => (prev || []).filter(h => h.id !== holidayId));
    try {
      await api.holidays.delete(holidayId);
    } catch (err) {
      showToast(err?.message || 'Failed to delete holiday from database.', 'error');
    }
    showToast('Company holiday removed.', 'info');
    try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
  };

  // ----------------------------------------------------
  // ATTENDANCE REGULARIZATION WORKFLOW (Missed punch due to power cut, field visit, etc.)
  // ----------------------------------------------------
  const requestRegularization = async (regData) => {
    if (!currentUser) return null;
    if (currentUser?.role === 'Admin') {
      showToast('Admin accounts do not submit attendance regularization requests.', 'info');
      return null;
    }

    const missedDate = regData.missedDate; // YYYY-MM-DD
    if (!missedDate) {
      showToast('Please select a valid missed date.', 'error');
      return null;
    }

    // Convert to DD-MM-YYYY
    const formattedDate = formatDateDDMMYYYY(missedDate);

    // Validate not Sunday
    if (isSundayDate(missedDate) || isSundayDate(formattedDate)) {
      showToast('Sundays are weekly holidays. Attendance regularization is not applicable.', 'error');
      return null;
    }

    // Validate not company holiday
    if (isHolidayDate(missedDate, holidays) || isHolidayDate(formattedDate, holidays)) {
      const hol = getHolidayForDate(missedDate, holidays);
      showToast(`${formattedDate} was an official company holiday (${hol?.name || 'Office Closed'}). Regularization is not required.`, 'error');
      return null;
    }

    // Validate not already Present
    const alreadyPunched = attendance.some(a => a.employeeId === currentUser.id && a.date === formattedDate && a.status === 'Present');
    if (alreadyPunched) {
      showToast(`You already have an attendance record marked as Present on ${formattedDate}.`, 'info');
      return null;
    }

    // Validate not duplicate pending/approved request
    const existingReq = regularizations.find(r => r.employeeId === currentUser.id && (r.missedDate === missedDate || r.formattedDate === formattedDate) && r.status !== 'Rejected');
    if (existingReq) {
      showToast(`A regularization request for ${formattedDate} is already ${existingReq.status.toLowerCase()}.`, 'warning');
      return null;
    }

    const tempId = `REG-TMP-${Date.now().toString().slice(-4)}`;
    const nowIso = new Date().toISOString();

    const newRegularization = {
      id: tempId,
      employeeId: currentUser.id,
      employeeName: currentUser.name,
      employeeRole: currentUser.role,
      missedDate,
      formattedDate,
      expectedInTime: regData.expectedInTime || '09:30 AM',
      reason: regData.reason || 'Whole Day Field Visit',
      remarks: regData.remarks || '',
      status: 'Pending Approval',
      requestedAt: nowIso,
      actionedBy: '',
      actionedAt: '',
      actionRemarks: ''
    };

    setRegularizations(prev => [newRegularization, ...(prev || [])]);

    try {
      const res = await api.regularizations.request({
        employeeId: currentUser.id,
        employeeName: currentUser.name,
        employeeRole: currentUser.role,
        missedDate,
        formattedDate,
        expectedInTime: newRegularization.expectedInTime,
        reason: newRegularization.reason,
        remarks: newRegularization.remarks,
        requestedAt: nowIso
      });
      if (res && res.success && res.data) {
        const saved = { ...newRegularization, ...res.data };
        setRegularizations(prev => [saved, ...(prev || []).filter(r => r.id !== tempId && r.id !== saved.id)]);
        showToast(`Regularization request (${saved.id}) for ${formattedDate} submitted! Waiting for Admin approval.`, 'success');
        try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
        return saved;
      }
    } catch (err) {
      setRegularizations(prev => (prev || []).filter(r => r.id !== tempId));
      showToast(err?.message || 'Failed to save regularization request to database.', 'error');
      return null;
    }

    return newRegularization;
  };

  const approveRegularization = async (regId, adminRemarks = '') => {
    const targetReg = regularizations.find(r => r.id === regId);
    if (!targetReg) return;

    const todayStr = getISTDateISO();
    const targetDate = targetReg.formattedDate || formatDateDDMMYYYY(targetReg.missedDate);
    const actor = `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`;
    const finalRemarks = adminRemarks || 'Attendance regularized and approved';

    // 1. Update regularization status optimistically
    const nowIso = new Date().toISOString();
    setRegularizations(prev => (prev || []).map(r => r.id === regId ? {
      ...r,
      status: 'Approved',
      actionedBy: actor,
      actionedAt: nowIso,
      actionRemarks: finalRemarks
    } : r));

    // 2. Automatically create Present attendance record optimistically
    const regularizedPunch = {
      id: `ATT-REG-${Date.now().toString().slice(-6)}`,
      employeeId: targetReg.employeeId,
      employeeName: targetReg.employeeName,
      role: targetReg.employeeRole,
      date: targetDate, // Strictly DD-MM-YYYY
      inTime: targetReg.expectedInTime || '09:30 AM',
      punchedAt: Date.now(),
      punchedAtIso: new Date().toISOString(),
      status: 'Present',
      isRegularized: true,
      regularizationId: targetReg.id,
      regularizationReason: targetReg.reason,
      regularizedBy: currentUser?.name || 'Admin',
      punchMode: 'Regularized In-Punch'
    };

    setAttendance(prev => {
      const filtered = (prev || []).filter(a => !(a.employeeId === targetReg.employeeId && a.date === targetDate));
      return [regularizedPunch, ...filtered];
    });

    try {
      const res = await api.regularizations.updateStatus(regId, {
        status: 'Approved',
        actionedBy: actor,
        actionRemarks: finalRemarks
      });
      if (res && res.success && res.data) {
        setRegularizations(prev => (prev || []).map(r => r.id === regId ? { ...r, ...res.data } : r));
        const attRes = await api.attendance.getAll().catch(() => null);
        if (attRes && attRes.success && Array.isArray(attRes.data)) {
          applyAttendanceResponse(attRes);
        }
      }
    } catch (err) {
      showToast(err?.message || 'Failed to save regularization approval to database.', 'error');
    }

    showToast(`Attendance regularized for ${targetReg.employeeName} on ${targetDate}. Marked as PRESENT!`, 'success');
    try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
  };

  const rejectRegularization = async (regId, adminRemarks = '') => {
    const targetReg = regularizations.find(r => r.id === regId);
    if (!targetReg) return;

    const nowIso = new Date().toISOString();
    const actor = `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`;
    const finalRemarks = adminRemarks || 'Regularization request rejected';

    setRegularizations(prev => (prev || []).map(r => r.id === regId ? {
      ...r,
      status: 'Rejected',
      actionedBy: actor,
      actionedAt: nowIso,
      actionRemarks: finalRemarks
    } : r));

    try {
      const res = await api.regularizations.updateStatus(regId, {
        status: 'Rejected',
        actionedBy: actor,
        actionRemarks: finalRemarks
      });
      if (res && res.success && res.data) {
        setRegularizations(prev => (prev || []).map(r => r.id === regId ? { ...r, ...res.data } : r));
      }
    } catch (err) {
      showToast(err?.message || 'Failed to save regularization rejection to database.', 'error');
    }

    showToast(`Regularization request for ${targetReg.employeeName} has been REJECTED.`, 'info');
    try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
  };

  // ----------------------------------------------------
  // WEBSITE INBOUND ENQUIRIES (https://rajalakshmyassociates.com/)
  // ----------------------------------------------------
  const addEnquiry = (data) => {
    const now = new Date();
    const formattedDate = formatDateDDMMYYYY(now);
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const newEnquiry = normalizeRecordContacts({
      id: `ENQ-${Date.now().toString().slice(-4)}`,
      name: data.name || 'Website Visitor',
      mobile: data.mobile || '',
      email: data.email || '',
      service: data.service || 'Financial Advisory',
      sourceWebsite: 'https://rajalakshmyassociates.com/',
      sourcePage: data.sourcePage || 'Contact Us Form',
      message: data.message || '',
      submittedAt: `${formattedDate} ${timeStr}`,
      status: 'New',
      assignedTo: data.assignedTo || currentUser?.id || '',
      assignedName: data.assignedName || currentUser?.name || '',
      notes: data.notes || ''
    });

    setEnquiries(prev => [newEnquiry, ...prev]);
    showToast(`New Website Enquiry captured from ${newEnquiry.name}`, 'success');
    return newEnquiry;
  };

  const updateEnquiryStatus = (id, status, notes) => {
    setEnquiries(prev => prev.map(e => e.id === id ? {
      ...e,
      status,
      notes: notes !== undefined ? notes : e.notes
    } : e));
    showToast(`Enquiry marked as ${status}`, 'info');
  };

  const convertEnquiryToLead = (enquiryId, databaseType = 'new', customerType = 'known') => {
    const found = enquiries.find(e => e.id === enquiryId);
    if (!found) return;

    // Check if phone number already exists in database
    const cleanFound = found.mobile ? found.mobile.replace(/\D/g, '') : '';
    const alreadyExists = customers.some(c => c.mobile && c.mobile.replace(/\D/g, '') === cleanFound);
    if (alreadyExists) {
      showToast(`Contact number ${found.mobile} already exists in Database`, 'info');
      updateEnquiryStatus(enquiryId, 'Converted', 'Number already in Database');
      return;
    }

    addCustomer({
      name: found.name,
      mobile: found.mobile,
      business: found.service,
      customerType,
      databaseType,
      source: 'Website Enquiry',
      referenceFrom: 'https://rajalakshmyassociates.com/ Contact Us'
    });

    updateEnquiryStatus(enquiryId, 'Converted', `Converted to ${databaseType} Database on ${formatDateDDMMYYYY(new Date())}`);
    showToast(`Enquiry moved to ${databaseType === 'new' ? 'New' : 'Old'} Database!`, 'success');
  };

  // ----------------------------------------------------
  // LEADS PIPELINE MANAGEMENT (Req 2 & 7)
  // ----------------------------------------------------
  const addLead = async (leadData) => {
    const tempId = getNextSequentialLocalId(leads, 'LEAD');
    const resolvedCustId = (leadData.customerId && String(leadData.customerId).startsWith('RA-CUST-')) ? leadData.customerId : null;
    const resolvedDbId = leadData.databaseId || leadData.sourceCustomerId || (!String(leadData.customerId || '').startsWith('RA-CUST-') ? leadData.customerId : null);

    let newLead = normalizeRecordContacts({
      id: tempId,
      databaseId: resolvedDbId || null,
      sourceCustomerId: resolvedDbId || null,
      customerId: resolvedCustId,
      customerName: leadData.customerName || 'Prospect Lead',
      mobile: leadData.mobile,
      altMobile: leadData.altMobile || '',
      business: leadData.business || 'General Business',
      city: leadData.city || '',
      state: leadData.state || '',
      requiredService: leadData.requiredService || 'Business Loan',
      estimatedAmount: Number(leadData.estimatedAmount) || 1000000,
      source: leadData.source || 'Direct',
      status: leadData.status || 'New Lead',
      assignedToRole: leadData.assignedToRole || (currentUser?.role === 'Sales Manager' ? 'Sales Manager' : 'RM'),
      assignedToId: leadData.assignedToId || currentUser?.id || 'admin',
      assignedToName: leadData.assignedToName || currentUser?.name || 'Admin',
      assignedBy: currentUser?.id || 'admin',
      assignedByName: currentUser?.name || 'Admin',
      assignedAt: getISTDateISO(),
      remarks: leadData.remarks || 'New lead registered'
    });

    setLeads(prev => [newLead, ...prev]);
    try {
      const res = await api.leads.create(newLead);
      if (res && res.success && res.data) {
        newLead = { ...newLead, ...res.data };
        setLeads(prev => [newLead, ...prev.filter(l => l.id !== tempId && l.id !== res.data.id)]);
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist lead to MySQL:', err.message);
    }

    recordLifecycleEvent({
      mobile: newLead.mobile,
      customerId: newLead.customerId || '',
      leadId: newLead.id,
      customerName: newLead.customerName,
      stage: 'Lead Pipeline',
      action: 'Lead Created',
      toStatus: newLead.status,
      actorId: currentUser?.id || 'admin',
      actorName: currentUser?.name || 'Admin',
      actorRole: currentUser?.role || '',
      assigneeId: newLead.assignedToId,
      assigneeName: newLead.assignedToName,
      assigneeRole: newLead.assignedToRole,
      details: `${newLead.requiredService} • Est: ${newLead.estimatedAmount} • ${newLead.remarks}`
    });
    showToast(`Lead created for ${newLead.customerName}!`, 'success');
    return newLead;
  };

  // Assign Lead (Req 7: RM can assign to himself or assign person of the Sales Manager role)
  const assignLead = (leadId, assigneeId, assigneeName, assigneeRole) => {
    const existingLead = leads.find(l => l.id === leadId);
    const assignedAt = getISTDateISO();
    const nextRemarks = existingLead
      ? `${existingLead.remarks ? existingLead.remarks + ' | ' : ''}Assigned to ${assigneeName} (${assigneeRole}) by ${currentUser?.name || 'RM'}`
      : '';
    setLeads(prev => prev.map(l => {
      if (l.id === leadId) {
        return {
          ...l,
          assignedToId: assigneeId,
          assignedToName: assigneeName,
          assignedToRole: assigneeRole,
          assignedBy: currentUser?.id || 'admin',
          assignedByName: currentUser?.name || 'Admin',
          assignedAt,
          remarks: `${l.remarks ? l.remarks + ' | ' : ''}Assigned to ${assigneeName} (${assigneeRole}) by ${currentUser?.name || 'RM'}`
        };
      }
      return l;
    }));
    api.leads.update(leadId, {
      assignedToId: assigneeId,
      assignedToName: assigneeName,
      assignedToRole: assigneeRole,
      assignedById: currentUser?.id || 'admin',
      assignedByName: currentUser?.name || 'Admin',
      assignedAt,
      remarks: nextRemarks
    }).catch(() => {});
    if (existingLead) {
      recordLifecycleEvent({
        mobile: existingLead.mobile,
        customerId: existingLead.customerId || '',
        leadId: existingLead.id,
        customerName: existingLead.customerName,
        stage: 'Lead Assignment',
        action: existingLead.assignedToId ? 'Lead Reassigned' : 'Lead Assigned',
        fromStatus: existingLead.assignedToName || 'Unassigned',
        toStatus: `${assigneeName} (${assigneeRole})`,
        actorId: currentUser?.id || 'admin',
        actorName: currentUser?.name || 'Admin',
        actorRole: currentUser?.role || 'RM',
        assigneeId,
        assigneeName,
        assigneeRole,
        details: `Assigned to ${assigneeName} (${assigneeRole}) by ${currentUser?.name || 'RM'}`
      });
    }
    showToast(`Lead assigned to ${assigneeName} (${assigneeRole})`, 'success');
  };

  const updateLead = async (leadId, updates) => {
    if (!checkCanEditOrDelete('edit leads')) return;
    const normalizedUpdates = normalizeRecordContacts(updates);
    const existingLead = leads.find(l => l.id === leadId);
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...normalizedUpdates } : l));
    api.leads.update(leadId, normalizedUpdates).catch(() => {});

    if (existingLead) {
      const statusChanged = normalizedUpdates.status && normalizedUpdates.status !== existingLead.status;
      recordLifecycleEvent({
        mobile: normalizedUpdates.mobile || existingLead.mobile,
        customerId: existingLead.customerId || '',
        leadId: existingLead.id,
        customerName: normalizedUpdates.customerName || existingLead.customerName,
        stage: 'Lead Pipeline',
        action: statusChanged ? `Lead Status Changed to ${normalizedUpdates.status}` : 'Lead Profile Updated',
        fromStatus: statusChanged ? (existingLead.status || '') : '',
        toStatus: statusChanged ? normalizedUpdates.status : '',
        actorId: currentUser?.id || 'admin',
        actorName: currentUser?.name || 'Admin',
        actorRole: currentUser?.role || '',
        details: normalizedUpdates.remarks || (statusChanged ? `Status updated from ${existingLead.status} to ${normalizedUpdates.status}` : 'Customer/service details updated in Lead profile')
      });
    }

    const linkedCustId = existingLead?.customerId || existingLead?.databaseId || existingLead?.sourceCustomerId;
    if (linkedCustId) {
      if (Array.isArray(normalizedUpdates.documents)) {
        const nextDocIds = new Set(normalizedUpdates.documents.map(d => d?.id).filter(Boolean));
        const prevLeadDocs = Array.isArray(existingLead?.documents) ? existingLead.documents : [];
        const removedDocs = prevLeadDocs.filter(d => d?.id && !nextDocIds.has(d.id));
        for (const rem of removedDocs) {
          api.customers.deleteDocument(linkedCustId, rem.id).catch(() => {});
        }
      }

      const custUpdates = {};
      if (normalizedUpdates.customerName !== undefined) custUpdates.name = normalizedUpdates.customerName;
      if (normalizedUpdates.mobile !== undefined) custUpdates.mobile = normalizedUpdates.mobile;
      if (normalizedUpdates.altMobile !== undefined) custUpdates.altMobile = normalizedUpdates.altMobile;
      if (normalizedUpdates.business !== undefined) custUpdates.business = normalizedUpdates.business;
      if (normalizedUpdates.city !== undefined) custUpdates.city = normalizedUpdates.city;
      if (normalizedUpdates.state !== undefined) custUpdates.state = normalizedUpdates.state;
      if (normalizedUpdates.address !== undefined) custUpdates.address = normalizedUpdates.address;
      if (normalizedUpdates.requiredService !== undefined) custUpdates.requiredService = normalizedUpdates.requiredService;
      if (normalizedUpdates.estimatedAmount !== undefined) custUpdates.loanRequirement = normalizedUpdates.estimatedAmount;

      if (Object.keys(custUpdates).length > 0) {
        api.customers.update(linkedCustId, custUpdates).catch(() => {});
      }

      if (normalizedUpdates.documents !== undefined) {
        custUpdates.documents = normalizedUpdates.documents;
      }

      if (Object.keys(custUpdates).length > 0) {
        setCustomers(prev => prev.map(c => (c.id === linkedCustId || c.databaseId === linkedCustId || c.customerId === linkedCustId) ? { ...c, ...custUpdates } : c));
      }
    }

    showToast('Lead details updated', 'success');
  };

  const deleteLead = (leadId) => {
    if (!checkCanEditOrDelete('delete leads')) return;
    setLeads(prev => prev.filter(l => l.id !== leadId));
    api.leads.delete(leadId).catch(() => {});
    showToast('Lead record removed', 'info');
  };

  // ----------------------------------------------------
  // BANK / FILE LOGINS & 2-DAY REMINDERS (Req 2, 4, 5, 6)
  // ----------------------------------------------------
  const addTwoDays = (dateStr) => {
    const raw = dateStr ? String(dateStr).slice(0, 10) : '';
    const baseIso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : getISTDateISO();
    const [y, m, d] = baseIso.split('-').map(Number);
    const target = new Date(Date.UTC(y, m - 1, d + 2));
    return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(target.getUTCDate()).padStart(2, '0')}`;
  };

  // Add Bank Login (Generates Customer ID RA-CUST-X ONLY upon login & maps with databaseId DB-X)
  const addBankLogin = async (loginData) => {
    const todayStr = getISTDateISO();
    const cleanMobile = loginData.mobile ? loginData.mobile.replace(/\D/g, '').slice(-10) : '';

    // Find linked database/customer record
    const existingCust = customers.find(c =>
      (loginData.databaseId && (c.databaseId === loginData.databaseId || c.id === loginData.databaseId)) ||
      (loginData.sourceCustomerId && (c.id === loginData.sourceCustomerId || c.databaseId === loginData.sourceCustomerId)) ||
      (loginData.customerId && String(loginData.customerId).startsWith('RA-CUST-') && (c.id === loginData.customerId || c.customerId === loginData.customerId)) ||
      (cleanMobile && c.mobile?.replace(/\D/g, '').slice(-10) === cleanMobile)
    );

    const resolvedDbId =
      loginData.databaseId ||
      existingCust?.databaseId ||
      (existingCust && !String(existingCust.id || '').startsWith('RA-CUST-') ? existingCust.id : null) ||
      (loginData.sourceCustomerId && !String(loginData.sourceCustomerId).startsWith('RA-CUST-') ? loginData.sourceCustomerId : null) ||
      getNextSequentialLocalId(customers, 'DB');

    const hasConfirmedCustomerId = Boolean(
      (loginData.customerId && String(loginData.customerId).startsWith('RA-CUST-')) ||
      (existingCust?.isCustomer && String(existingCust.customerId || existingCust.id || '').startsWith('RA-CUST-'))
    );
    let custId = (loginData.customerId && String(loginData.customerId).startsWith('RA-CUST-'))
      ? loginData.customerId
      : (existingCust?.isCustomer && String(existingCust.customerId || existingCust.id || '').startsWith('RA-CUST-'))
      ? (existingCust.customerId || existingCust.id)
      : generateOfficialCustomerId(customers);

    if (existingCust) {
      setCustomers(prev => prev.map(c => c.id === existingCust.id ? {
        ...c,
        id: custId,
        isCustomer: true,
        customerId: custId,
        databaseId: resolvedDbId,
        name: loginData.customerName || c.name,
        dob: loginData.dob || c.dob,
        business: loginData.business || c.business,
        city: loginData.city || c.city,
        address: loginData.address || c.address
      } : c));
    } else if (!loginData._skipCustomerUpsert) {
      const optimisticCustomer = normalizeRecordContacts({
        id: custId,
        customerId: custId,
        databaseId: resolvedDbId,
        isCustomer: true,
        name: loginData.customerName || 'New Loan Client',
        dob: loginData.dob || '',
        mobile: loginData.mobile,
        business: loginData.business || 'General Client',
        city: loginData.city || '',
        address: loginData.address || '',
        state: loginData.state || '',
        customerType: 'known',
        databaseType: 'new',
        source: loginData.source || 'Bank Login',
        createdAt: todayStr
      });
      setCustomers(prev => [optimisticCustomer, ...prev]);
    }

    // Map generated customerId with databaseId across local calls & leads immediately
    setCalls(prev => prev.map(call => {
      const matchesDb = resolvedDbId && (call.databaseId === resolvedDbId || call.customerId === resolvedDbId);
      const matchesMob = cleanMobile && getClean10Digits(call.mobile) === cleanMobile;
      return (matchesDb || matchesMob)
        ? { ...call, customerId: custId, databaseId: call.databaseId || resolvedDbId }
        : call;
    }));
    setLeads(prev => prev.map(lead => {
      const matchesDb = resolvedDbId && (lead.databaseId === resolvedDbId || lead.sourceCustomerId === resolvedDbId);
      const matchesMob = cleanMobile && getClean10Digits(lead.mobile) === cleanMobile;
      return (matchesDb || matchesMob)
        ? { ...lead, customerId: custId, databaseId: lead.databaseId || resolvedDbId }
        : lead;
    }));

    // Determine sequential file number for this customer (1st created: 1, 2nd: 2, 3rd: 3...)
    const custExistingLogins = bankLogins.filter(b => {
      const bMobile = b.mobile ? b.mobile.replace(/\D/g, '').slice(-10) : '';
      return (cleanMobile && bMobile === cleanMobile) || (b.customerId && b.customerId === custId);
    });
    const maxExistingFileNum = custExistingLogins.reduce((max, l) => Math.max(max, l.fileNumber || 0), 0);
    const nextFileNumber = Math.max(maxExistingFileNum + 1, custExistingLogins.length + 1);

    const tempLoginId = getNextSequentialLocalId(bankLogins, 'LOGIN');
    let newLogin = {
      id: tempLoginId,
      loginId: tempLoginId,
      databaseId: resolvedDbId,
      customerId: custId,
      sourceCustomerId: existingCust?.id || loginData.sourceCustomerId || resolvedDbId,
      fileNumber: nextFileNumber,
      createdAt: new Date().toISOString(),
      customerName: loginData.customerName,
      dob: loginData.dob || '',
      mobile: loginData.mobile
        ? (loginData.mobile.replace(/\D/g, '').slice(-10).length === 10
            ? `+91 ${loginData.mobile.replace(/\D/g, '').slice(-10)}`
            : loginData.mobile.replace(/(\d{5})\s+(\d{5})/g, '$1$2').trim())
        : '',
      business: loginData.business || 'General Business',
      city: loginData.city || '',
      address: loginData.address || '',
      bankName: loginData.bankName || 'State Bank of India',
      bankId: loginData.bankId || '',
      interestRate: loginData.interestRate || '',
      loanType: loginData.loanType || 'Business Loan',
      loanAmount: loginData.loanAmount || '',
      loginDate: loginData.loginDate || todayStr,
      lastUpdateDate: todayStr,
      nextFollowUpDate: addTwoDays(loginData.loginDate || todayStr), // Every 2 days reminder (Req 4)
      status: loginData.status || 'In Progress',
      remarks: loginData.remarks || '',
      assignedRMId: loginData.assignedRMId || currentUser?.id || 'admin',
      assignedRMName: loginData.assignedRMName || currentUser?.name || 'Admin',
      assignedToRole: loginData.assignedToRole || currentUser?.role || 'Admin',
      createdBy: loginData.createdBy || currentUser?.id || 'admin',
      createdByName: loginData.createdByName || currentUser?.name || 'Admin',
      createdByRole: loginData.createdByRole || currentUser?.role || 'Admin',
      submittedBy: loginData.submittedBy || currentUser?.id || 'admin',
      submittedByName: loginData.submittedByName || currentUser?.name || 'Admin',
      updates: [
        {
          id: 'UPD-1',
          date: todayStr,
          note: loginData.notes || `File logged in with ${loginData.bankName || 'Bank'}`,
          updatedBy: currentUser?.name || 'RM'
        }
      ],
      disbursementDetails: null,
      rejectionRemarks: ''
    };

    setBankLogins(prev => [newLogin, ...prev]);

    // Persist Bank Login to MySQL (Backend generates/confirms sequential RA-CUST-X and maps databaseId across all tables)
    try {
      const res = await api.bankLogins.create({
        ...newLogin,
        customerId: hasConfirmedCustomerId ? custId : '',
        notes: loginData.notes || `File logged in with ${newLogin.bankName}`
      });
      if (res && res.success && res.data) {
        newLogin = { ...newLogin, ...res.data };
        custId = res.data.customerId || custId;
        const confirmedDbId = res.data.databaseId || resolvedDbId;

        setBankLogins(prev => [newLogin, ...prev.filter(b => b.id !== tempLoginId && b.id !== newLogin.id)]);
        if (res.mappedCustomer && res.mappedCustomer.id) {
          setCustomers(prev => [
            res.mappedCustomer,
            ...prev.filter(c => c.id !== res.mappedCustomer.id && c.id !== custId && (!confirmedDbId || c.id !== confirmedDbId))
          ]);
        }
        setCalls(prev => prev.map(call => {
          const matchesDb = confirmedDbId && (call.databaseId === confirmedDbId || call.customerId === confirmedDbId);
          const matchesMob = cleanMobile && getClean10Digits(call.mobile) === cleanMobile;
          return (matchesDb || matchesMob)
            ? { ...call, customerId: custId, databaseId: call.databaseId || confirmedDbId }
            : call;
        }));
        setLeads(prev => prev.map(lead => {
          const matchesLeadId = loginData.leadId && lead.id === loginData.leadId;
          const matchesDb = confirmedDbId && (lead.databaseId === confirmedDbId || lead.sourceCustomerId === confirmedDbId);
          const matchesCust = custId && lead.customerId === custId;
          const matchesMob = cleanMobile && getClean10Digits(lead.mobile) === cleanMobile;
          return (matchesLeadId || matchesDb || matchesCust || matchesMob)
            ? { ...lead, customerId: custId, databaseId: lead.databaseId || confirmedDbId, status: 'Converted to Login' }
            : lead;
        }));
        if (loginData.leadId) {
          api.leads.update(loginData.leadId, {
            customerId: custId,
            databaseId: confirmedDbId,
            status: 'Converted to Login'
          }).catch(() => {});
        }
      } else {
        setBankLogins(prev => prev.filter(b => b.id !== tempLoginId));
        showToast(res?.message || 'Failed to save bank login to database.', 'error');
        return null;
      }
    } catch (err) {
      setBankLogins(prev => prev.filter(b => b.id !== tempLoginId));
      showToast(err?.message || 'Failed to save bank login to database.', 'error');
      return null;
    }

    if (!loginData._skipAudit) {
      recordLifecycleEvent({
        mobile: newLogin.mobile,
        customerId: custId,
        loginId: newLogin.id,
        customerName: newLogin.customerName,
        stage: 'Bank Login',
        action: `Logged In with ${newLogin.bankName}`,
        toStatus: 'In Progress',
        actorId: newLogin.createdBy,
        actorName: newLogin.createdByName,
        actorRole: newLogin.createdByRole,
        assigneeId: newLogin.assignedRMId,
        assigneeName: newLogin.assignedRMName,
        assigneeRole: newLogin.assignedToRole,
        bankName: newLogin.bankName,
        loanAmount: newLogin.loanAmount,
        details: `${newLogin.loanType} • ${newLogin.bankName}${newLogin.loanAmount ? ` • ₹${newLogin.loanAmount}` : ''}`
      });
    }
    showToast(`Registered Customer ${custId} into Bank Login with ${newLogin.bankName}!`, 'success');
    return newLogin;
  };

  // Convert Lead to Login (Auto-generates Customer ID RA-CUST-X upon Bank Login & maps with databaseId)
  const convertLeadToLogin = async (leadId, loginData) => {
    const lead = leads.find(l => l.id === leadId);
    if (!lead) return;

    const cleanLeadMob = getClean10Digits(lead.mobile);
    const existingCust = customers.find(c =>
      (lead.databaseId && (c.databaseId === lead.databaseId || c.id === lead.databaseId)) ||
      (lead.sourceCustomerId && (c.id === lead.sourceCustomerId || c.databaseId === lead.sourceCustomerId)) ||
      (lead.customerId && String(lead.customerId).startsWith('RA-CUST-') && (c.id === lead.customerId || c.customerId === lead.customerId)) ||
      (cleanLeadMob && getClean10Digits(c.mobile) === cleanLeadMob)
    );

    const databaseId = lead.databaseId || existingCust?.databaseId || (existingCust && !String(existingCust.id || '').startsWith('RA-CUST-') ? existingCust.id : null) || lead.sourceCustomerId || null;
    const targetAssigneeId = loginData.assignedRMId || currentUser?.id || lead.assignedToId;
    const targetAssigneeName = loginData.assignedRMName || currentUser?.name || lead.assignedToName;
    const targetAssigneeRole = loginData.assignedToRole || currentUser?.role || lead.assignedToRole || 'RM';

    const createdLogin = await addBankLogin({
      databaseId,
      customerId: (lead.customerId && String(lead.customerId).startsWith('RA-CUST-')) ? lead.customerId : undefined,
      sourceCustomerId: existingCust?.id || lead.sourceCustomerId || databaseId,
      customerName: lead.customerName,
      mobile: lead.mobile,
      business: lead.business,
      city: lead.city,
      state: lead.state,
      bankName: loginData.bankName,
      loanType: loginData.loanType || lead.requiredService,
      loanAmount: loginData.loanAmount || lead.estimatedAmount,
      loginDate: loginData.loginDate || getISTDateISO(),
      assignedRMId: targetAssigneeId,
      assignedRMName: targetAssigneeName,
      assignedToRole: targetAssigneeRole,
      createdBy: currentUser?.id || lead.assignedBy || 'admin',
      createdByName: currentUser?.name || lead.assignedByName || 'Admin',
      createdByRole: currentUser?.role || 'RM',
      submittedBy: currentUser?.id || 'admin',
      submittedByName: currentUser?.name || 'Admin',
      notes: loginData.notes || `Converted from Lead #${lead.id}`,
      _skipAudit: true
    });

    const custId = createdLogin?.customerId || lead.customerId || generateOfficialCustomerId(customers);
    const updatedLeadPayload = {
      customerId: custId,
      databaseId: createdLogin?.databaseId || databaseId,
      assignedToId: targetAssigneeId,
      assignedToName: targetAssigneeName,
      assignedToRole: targetAssigneeRole,
      status: 'Converted to Login',
      remarks: `${lead.remarks ? lead.remarks + ' | ' : ''}Customer ID: ${custId} (Bank Login with ${loginData.bankName})`
    };

    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updatedLeadPayload } : l));
    api.leads.update(leadId, updatedLeadPayload).catch(() => {});

    recordLifecycleEvent({
      mobile: lead.mobile,
      customerId: custId,
      leadId: lead.id,
      loginId: createdLogin?.id || '',
      customerName: lead.customerName,
      stage: 'Bank Login',
      action: `Status Changed to Login (${loginData.bankName})`,
      fromStatus: lead.status || 'Lead',
      toStatus: 'Converted to Login',
      actorId: currentUser?.id || 'admin',
      actorName: currentUser?.name || 'Admin',
      actorRole: currentUser?.role || 'RM',
      assigneeId: targetAssigneeId,
      assigneeName: targetAssigneeName,
      assigneeRole: targetAssigneeRole,
      bankName: loginData.bankName,
      loanAmount: loginData.loanAmount || lead.estimatedAmount,
      details: `Generated Customer ID ${custId} • ${loginData.loanType || lead.requiredService} • Bank: ${loginData.bankName}`
    });

    showToast(`Customer ID ${custId} auto-generated! Registered in Bank Login with ${loginData.bankName}.`, 'success');
    return createdLogin;
  };

  // Upload Document / Mark Document Collection Completed for Assigned Leads (Option 1: Collect Documents Only)
  const collectAssignedLeadDocument = async (leadId, doc) => {
    const existingLead = leads.find(l => l.id === leadId);
    if (!existingLead) return;

    const todayStr = getISTDateISO();
    const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const ownerId = existingLead.customerId || existingLead.databaseId || existingLead.sourceCustomerId;
    let savedDoc = null;
    if (ownerId) {
      savedDoc = await addCustomerDocument(ownerId, {
        ...doc,
        category: doc.category || 'KYC 1',
        uploadDate: todayStr
      });
      if (!savedDoc) return;
    }

    const newDocItem = savedDoc || {
      id: `DOC-${Date.now().toString().slice(-4)}`,
      category: doc.category || 'KYC 1',
      name: doc.name || 'document_upload.pdf',
      size: doc.size || '—',
      uploadDate: todayStr,
      uploadedBy: currentUser?.name || 'Staff',
      url: doc.url || ''
    };

    setLeads(prev => prev.map(l => {
      if (l.id === leadId) {
        return {
          ...l,
          documents: [...(l.documents || []), newDocItem],
          docCollectionStatus: 'Documents Collected',
          docCollectedBy: currentUser?.name || 'Staff',
          docCollectedById: currentUser?.id || '',
          docCollectedAt: todayStr
        };
      }
      return l;
    }));

    const cleanMob = getClean10Digits(existingLead.mobile);
    setCustomers(prev => prev.map(c => {
      const matches =
        (existingLead.sourceCustomerId && c.id === existingLead.sourceCustomerId) ||
        (existingLead.customerId && (c.id === existingLead.customerId || c.customerId === existingLead.customerId)) ||
        (cleanMob && getClean10Digits(c.mobile) === cleanMob);
      if (matches) {
        return {
          ...c,
          documents: [...(c.documents || []).filter(d => d && d.id !== newDocItem.id), newDocItem],
          docCollectionStatus: 'Documents Collected',
          docCollectedBy: currentUser?.name || 'Staff',
          docCollectedAt: todayStr
        };
      }
      return c;
    }));

    recordLifecycleEvent({
      mobile: existingLead.mobile,
      customerId: existingLead.customerId || '',
      leadId: existingLead.id,
      customerName: existingLead.customerName,
      stage: 'Document Collection',
      action: `Document Uploaded (${newDocItem.category})`,
      fromStatus: existingLead.docCollectionStatus || 'Pending Collection',
      toStatus: 'Documents Collected',
      date: todayStr,
      time: timeStr,
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'Staff',
      actorRole: currentUser?.role || '',
      details: `${newDocItem.name} (${newDocItem.size})`
    });

    try {
      await api.leads.update(leadId, {
        docCollectionStatus: 'Documents Collected'
      });
    } catch (err) {
      console.warn('[CRM Context] Failed to persist lead doc collection status:', err?.message);
    }

    showToast(`Document "${newDocItem.name}" uploaded & synced to Lead`, 'success');
  };

  const markAssignedDocsCompleted = async (leadId, note = '', nextStatus = 'Documents Collected') => {
    const existingLead = leads.find(l => l.id === leadId);
    if (!existingLead) return;

    const todayStr = getISTDateISO();
    const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const resolvedStatus = nextStatus || 'Documents Collected';
    const resolvedNote = note || existingLead.docCollectionCompletionNote || existingLead.docCollectionNote || '';
    const collectorName = currentUser?.name || 'Staff';
    const collectorId = currentUser?.id || '';

    const prevLeadSnapshot = { ...existingLead };
    setLeads(prev => prev.map(l => l.id === leadId ? {
      ...l,
      docCollectionStatus: resolvedStatus,
      docCollectedBy: collectorName,
      docCollectedById: collectorId,
      docCollectedAt: todayStr,
      docCollectionNote: resolvedNote,
      docCollectionCompletionNote: resolvedNote
    } : l));

    const cleanMob = getClean10Digits(existingLead.mobile);
    const matchedCustomer = (customers || []).find(c =>
      (existingLead.sourceCustomerId && c.id === existingLead.sourceCustomerId) ||
      (existingLead.databaseId && (c.id === existingLead.databaseId || c.databaseId === existingLead.databaseId)) ||
      (existingLead.customerId && (c.id === existingLead.customerId || c.customerId === existingLead.customerId)) ||
      (cleanMob && getClean10Digits(c.mobile) === cleanMob)
    );
    const prevMatchedCustomers = new Map();
    setCustomers(prev => prev.map(c => {
      const matches =
        (existingLead.sourceCustomerId && c.id === existingLead.sourceCustomerId) ||
        (existingLead.databaseId && (c.id === existingLead.databaseId || c.databaseId === existingLead.databaseId)) ||
        (existingLead.customerId && (c.id === existingLead.customerId || c.customerId === existingLead.customerId)) ||
        (cleanMob && getClean10Digits(c.mobile) === cleanMob);
      if (matches) {
        prevMatchedCustomers.set(c.id, c);
        return {
          ...c,
          docCollectionStatus: resolvedStatus,
          docCollectedBy: collectorName,
          docCollectedAt: todayStr,
          docCollectionCompletionNote: resolvedNote
        };
      }
      return c;
    }));

    try {
      const leadUpdatePromise = api.leads.update(leadId, {
        docCollectionStatus: resolvedStatus,
        docCollectionNote: resolvedNote,
        docCollectedBy: collectorName,
        docCollectedById: collectorId,
        docCollectedAt: todayStr,
        docCollectionCompletionNote: resolvedNote
      });
      const targetCustId = matchedCustomer?.id || existingLead.customerId || existingLead.databaseId || existingLead.sourceCustomerId;
      const custUpdatePromise = targetCustId
        ? api.customers.update(targetCustId, { docCollectionStatus: resolvedStatus }).catch((err) => {
            if (err?.status === 404) return null;
            throw err;
          })
        : Promise.resolve(null);
      const [res] = await Promise.all([leadUpdatePromise, custUpdatePromise]);
      if (res && res.success && res.data) {
        setLeads(prev => prev.map(l => l.id === leadId ? {
          ...l,
          ...res.data,
          docCollectionCompletionNote: res.data.docCollectionCompletionNote || res.data.docCollectionNote || resolvedNote
        } : l));
      }
      recordLifecycleEvent({
        mobile: existingLead.mobile,
        customerId: existingLead.customerId || '',
        leadId: existingLead.id,
        customerName: existingLead.customerName,
        stage: 'Document Collection',
        action: `Doc Collection Response (${resolvedStatus})`,
        fromStatus: existingLead.docCollectionStatus || 'Pending Collection',
        toStatus: resolvedStatus,
        date: todayStr,
        time: timeStr,
        actorId: collectorId,
        actorName: collectorName,
        actorRole: currentUser?.role || '',
        details: note || `Marked as ${resolvedStatus}`
      });
      showToast(`Document collection response saved (${resolvedStatus})!`, 'success');
    } catch (err) {
      setLeads(prev => prev.map(l => (l.id === leadId ? prevLeadSnapshot : l)));
      if (prevMatchedCustomers.size > 0) {
        setCustomers(prev => prev.map(c => (prevMatchedCustomers.has(c.id) ? prevMatchedCustomers.get(c.id) : c)));
      }
      showToast(err?.message || 'Failed to save document collection response to database', 'error');
    }
  };

  // Reject an assigned lead with reason (marks lead Rejected, NOT converted to Customer)
  const rejectAssignedLead = async (leadId, reason = '') => {
    const existingLead = leads.find(l => l.id === leadId);
    if (!existingLead) return false;

    const trimmedReason = String(reason || '').trim();
    if (!trimmedReason) {
      showToast('Please enter a rejection reason.', 'error');
      return false;
    }

    const todayStr = getISTDateISO();
    const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    const actorName = currentUser?.name || 'Staff';
    const actorId = currentUser?.id || '';
    const updatedRemarks = existingLead.remarks
      ? `${existingLead.remarks} | Rejected (${actorName}): ${trimmedReason}`
      : `Rejected (${actorName}): ${trimmedReason}`;

    const prevLeadSnapshot = { ...existingLead };
    setLeads(prev => prev.map(l => l.id === leadId ? {
      ...l,
      status: 'Rejected',
      remarks: updatedRemarks,
      actionedBy: actorId,
      actionedByName: actorName
    } : l));

    try {
      const res = await api.leads.update(leadId, {
        status: 'Rejected',
        remarks: updatedRemarks,
        actionedBy: actorId,
        actionedByName: actorName
      });
      if (res && res.success && res.data) {
        setLeads(prev => prev.map(l => (l.id === leadId ? { ...l, ...res.data } : l)));
      }
      recordLifecycleEvent({
        mobile: existingLead.mobile,
        customerId: existingLead.customerId || '',
        leadId: existingLead.id,
        customerName: existingLead.customerName,
        stage: 'Lead Rejected',
        action: 'Assigned Lead Rejected',
        fromStatus: existingLead.status || 'Assigned',
        toStatus: 'Rejected',
        date: todayStr,
        time: timeStr,
        actorId,
        actorName,
        actorRole: currentUser?.role || '',
        details: trimmedReason
      });
      showToast(`Lead rejected: ${existingLead.customerName || existingLead.id}`, 'info');
      return true;
    } catch (err) {
      setLeads(prev => prev.map(l => (l.id === leadId ? prevLeadSnapshot : l)));
      showToast(err?.message || 'Failed to reject assigned lead', 'error');
      return false;
    }
  };

  // Add 2-Day Update / Note (Req 4: remind every 2 days for do next or wt today update)
  const addLoginUpdate = async (loginId, updateNote) => {
    const todayStr = getISTDateISO();
    const nextDate = addTwoDays(todayStr);
    const login = bankLogins.find(l => l.id === loginId || l.loginId === loginId);
    const prevLogin = login ? { ...login } : null;

    const newUpdate = {
      id: `UPD-${((login?.updates?.length || 0) + 1)}`,
      date: todayStr,
      note: updateNote,
      updatedBy: currentUser?.name || 'RM'
    };
    const nextUpdates = [newUpdate, ...(login?.updates || [])];

    setBankLogins(prev => prev.map(l => {
      if (l.id === loginId || l.loginId === loginId) {
        return {
          ...l,
          lastUpdateDate: todayStr,
          nextFollowUpDate: nextDate,
          updates: nextUpdates
        };
      }
      return l;
    }));

    try {
      const res = await api.bankLogins.update(login?.id || loginId, {
        lastUpdateDate: todayStr,
        nextFollowUpDate: nextDate,
        updates: nextUpdates
      });
      if (!res || res.success === false) {
        throw new Error(res?.message || 'Failed to save bank update');
      }
    } catch (err) {
      if (prevLogin) {
        setBankLogins(prev => prev.map(l => (l.id === loginId || l.loginId === loginId ? prevLogin : l)));
      }
      showToast(err?.message || 'Failed to save update to database.', 'error');
      return false;
    }

    if (login) {
      recordLifecycleEvent({
        mobile: login.mobile,
        customerId: login.customerId,
        loginId: login.id,
        customerName: login.customerName,
        stage: 'Bank Follow-up',
        action: '2-Day Bank File Update',
        fromStatus: login.status,
        toStatus: login.status,
        actorId: currentUser?.id || 'admin',
        actorName: currentUser?.name || 'RM',
        actorRole: currentUser?.role || 'RM',
        bankName: login.bankName,
        details: updateNote
      });
    }

    showToast(`Update saved! Next follow-up reminder scheduled for ${nextDate}`, 'success');
    return true;
  };

  // Disburse Login (Req 5: convert to Disposement with bank name, loan amount, type of loan)
  const disburseLogin = async (loginId, { bankName, loanAmount, loanType, interestRate = '', disbursementDate, remarks = '' }) => {
    const now = new Date();
    const todayStr = getISTDateISO();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const login = bankLogins.find(l => l.id === loginId || l.loginId === loginId);
    if (!login) return false;
    const prevLogin = { ...login };

    const resolvedInterestRate = (interestRate || login.interestRate || '').trim();
    const disburseData = {
      bankName: bankName || login.bankName,
      loanAmount: loanAmount || login.loanAmount,
      loanType: loanType || login.loanType,
      interestRate: resolvedInterestRate,
      disbursementDate: disbursementDate || todayStr,
      disbursedTime: timeStr,
      disbursedById: currentUser?.id || 'admin',
      disbursedByName: currentUser?.name || 'RM',
      disbursedByRole: currentUser?.role || 'RM',
      remarks: remarks || ''
    };

    const numClean = typeof disburseData.loanAmount === 'number'
      ? disburseData.loanAmount
      : Number(String(disburseData.loanAmount).replace(/[^\d.-]/g, '')) || 0;

    const displayAmt = typeof disburseData.loanAmount === 'number'
      ? `₹${disburseData.loanAmount.toLocaleString('en-IN')}`
      : String(disburseData.loanAmount).startsWith('₹')
      ? disburseData.loanAmount
      : `₹ ${disburseData.loanAmount}`;

    const disburseUpdate = {
      id: `UPD-${((login.updates?.length || 0) + 1)}`,
      date: todayStr,
      note: `Loan Disbursed: ${displayAmt} via ${disburseData.bankName} (${disburseData.loanType}${resolvedInterestRate ? ` @ ${resolvedInterestRate}` : ''})${remarks ? `. ${remarks}` : ''}`,
      updatedBy: currentUser?.name || 'RM'
    };
    const nextUpdates = [disburseUpdate, ...(login.updates || [])];

    setBankLogins(prev => prev.map(l => {
      if (l.id === loginId || l.loginId === loginId) {
        return {
          ...l,
          status: 'Disbursed',
          interestRate: resolvedInterestRate || l.interestRate || '',
          lastUpdateDate: todayStr,
          disbursementDetails: disburseData,
          updates: nextUpdates
        };
      }
      return l;
    }));

    try {
      const res = await api.bankLogins.update(login.id || loginId, {
        status: 'Disbursed',
        interestRate: resolvedInterestRate || login.interestRate || '',
        lastUpdateDate: todayStr,
        disbursementDetails: disburseData,
        updates: nextUpdates
      });
      if (!res || res.success === false) {
        throw new Error(res?.message || 'Failed to save disbursement');
      }
    } catch (err) {
      setBankLogins(prev => prev.map(l => (l.id === loginId || l.loginId === loginId ? prevLogin : l)));
      showToast(err?.message || 'Failed to save disbursement to database.', 'error');
      return false;
    }

    recordLifecycleEvent({
      mobile: login.mobile,
      customerId: login.customerId,
      loginId: login.id,
      customerName: login.customerName,
      stage: 'Disbursement',
      action: `Disbursed ${displayAmt} (${disburseData.bankName})`,
      fromStatus: login.status || 'In Progress',
      toStatus: 'Disbursed',
      date: disburseData.disbursementDate,
      time: timeStr,
      actorId: currentUser?.id || 'admin',
      actorName: currentUser?.name || 'RM',
      actorRole: currentUser?.role || 'RM',
      bankName: disburseData.bankName,
      loanAmount: disburseData.loanAmount,
      details: `${disburseData.loanType} • ${displayAmt}${resolvedInterestRate ? ` • ROI: ${resolvedInterestRate}` : ''}${remarks ? ` • Remarks: ${remarks}` : ''}`
    });

    // Record into Performance Case Dispositions
    submitPerformanceCase({
      customerName: login.customerName,
      mobile: login.mobile,
      caseAmount: numClean,
      details: `${disburseData.bankName} - ${disburseData.loanType} Disbursement (from Login #${login.id})`,
      caseDate: disburseData.disbursementDate
    });

    showToast(`Login #${loginId} converted to Disbursement (${displayAmt})!`, 'success');
    return true;
  };

  // Reject Login (Req 5: if reject enter remarks)
  const rejectLogin = async (loginId, { remarks }) => {
    const now = new Date();
    const todayStr = getISTDateISO();
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const login = bankLogins.find(l => l.id === loginId || l.loginId === loginId);
    const prevLogin = login ? { ...login } : null;

    const rejectUpdate = {
      id: `UPD-${((login?.updates?.length || 0) + 1)}`,
      date: todayStr,
      note: `File Rejected: ${remarks}`,
      updatedBy: currentUser?.name || 'RM'
    };
    const nextUpdates = [rejectUpdate, ...(login?.updates || [])];

    setBankLogins(prev => prev.map(l => {
      if (l.id === loginId || l.loginId === loginId) {
        return {
          ...l,
          status: 'Rejected',
          lastUpdateDate: todayStr,
          rejectionRemarks: remarks,
          rejectedById: currentUser?.id || 'admin',
          rejectedByName: currentUser?.name || 'RM',
          rejectedByRole: currentUser?.role || 'RM',
          rejectedDate: todayStr,
          rejectedTime: timeStr,
          updates: nextUpdates
        };
      }
      return l;
    }));

    try {
      const res = await api.bankLogins.update(login?.id || loginId, {
        status: 'Rejected',
        lastUpdateDate: todayStr,
        rejectionRemarks: remarks,
        rejectedById: currentUser?.id || 'admin',
        rejectedByName: currentUser?.name || 'RM',
        rejectedByRole: currentUser?.role || 'RM',
        rejectedDate: todayStr,
        rejectedTime: timeStr,
        updates: nextUpdates
      });
      if (!res || res.success === false) {
        throw new Error(res?.message || 'Failed to reject bank login');
      }
    } catch (err) {
      if (prevLogin) {
        setBankLogins(prev => prev.map(l => (l.id === loginId || l.loginId === loginId ? prevLogin : l)));
      }
      showToast(err?.message || 'Failed to save rejection to database.', 'error');
      return false;
    }

    if (login) {
      recordLifecycleEvent({
        mobile: login.mobile,
        customerId: login.customerId,
        loginId: login.id,
        customerName: login.customerName,
        stage: 'Rejected',
        action: `Bank File Rejected (${login.bankName})`,
        fromStatus: login.status || 'In Progress',
        toStatus: 'Rejected',
        date: todayStr,
        time: timeStr,
        actorId: currentUser?.id || 'admin',
        actorName: currentUser?.name || 'RM',
        actorRole: currentUser?.role || 'RM',
        bankName: login.bankName,
        loanAmount: login.loanAmount,
        reason: remarks,
        details: `Rejection Reason: ${remarks}`
      });
    }

    showToast(`Login #${loginId} marked as Rejected. Remarks logged.`, 'info');
    return true;
  };

  const updateBankLogin = async (loginId, updates) => {
    if (!checkCanEditOrDelete('edit bank login specifications')) return null;
    const prevSnapshot = bankLogins;
    setBankLogins(prev =>
      prev.map(b => (b.id === loginId || b.loginId === loginId ? { ...b, ...updates } : b))
    );
    try {
      const res = await api.bankLogins.update(loginId, updates);
      if (!res || res.success === false) {
        throw new Error(res?.message || 'Failed to update bank login specifications');
      }
      if (res.data) {
        setBankLogins(prev =>
          prev.map(b => (b.id === loginId || b.loginId === loginId ? { ...b, ...res.data } : b))
        );
      }
      showToast('Bank syndication & loan details updated successfully', 'success');
      return res?.data || true;
    } catch (err) {
      setBankLogins(prevSnapshot);
      showToast(err?.message || 'Failed to update bank login specifications', 'error');
      return null;
    }
  };

  const deleteBankLogin = (loginId) => {
    if (!checkCanEditOrDelete('delete bank login records')) return;
    setBankLogins(prev => prev.filter(b => b.id !== loginId && b.loginId !== loginId));
    api.bankLogins.delete(loginId).catch(() => {});
    showToast('Bank login record removed', 'info');
  };

  // Quick initiate call
  const startCallingCustomer = (customer) => {
    setActiveCallContact(customer);
    setIsCallingModalOpen(true);
  };

  return (
    <CRMContext.Provider
      value={{
        customers,
        calls,
        activities,
        performanceCases,
        resignations,
        advanceAmounts,
        attendance,
        enquiries,
        leads,
        bankLogins,
        leaves,
        regularizations,
        employees,
        holidays,
        addHoliday,
        deleteHoliday,
        auditTrail,
        recordLifecycleEvent,
        setEmployees,
        addEmployee,
        updateEmployee,
        deleteEmployee,
        toggleEmployeeStatus,
        // Actions
        addCustomer,
        updateCustomer,
        deleteCustomer,
        addCustomerDocument,
        deleteCustomerDocument,
        addCustomerService,
        updateCustomerService,
        deleteCustomerService,
        assignCustomersToRM,
        logCall,
        addDailyActivity,
        processBulkExcelImport,
        submitPerformanceCase,
        approvePerformanceCase,
        rejectPerformanceCase,
        submitResignation,
        updateResignationStatus,
        submitAdvance,
        updateAdvanceStatus,
        recordAdvancePayout,
        punchIn,
        requestLeave,
        approveLeave,
        rejectLeave,
        requestRegularization,
        approveRegularization,
        rejectRegularization,
        addEnquiry,
        updateEnquiryStatus,
        convertEnquiryToLead,
        addLead,
        assignLead,
        updateLead,
        deleteLead,
        collectAssignedLeadDocument,
        markAssignedDocsCompleted,
        rejectAssignedLead,
        convertLeadToLogin,
        addBankLogin,
        addLoginUpdate,
        disburseLogin,
        rejectLogin,
        deleteBankLogin,
        resetToFactoryDefaults,
        // Calling state
        activeCallContact,
        setActiveCallContact,
        isCallingModalOpen,
        setIsCallingModalOpen,
        startCallingCustomer,
        callLocks,
        claimCallLock,
        releaseCallLock,
        refreshCallLock,
        isLockedByOther,
        refreshData,
        refreshMenuData,
        updateBankLogin,
        dbNotifications,
        liveNotifications,
        markNotificationRead: async (id) => {
          if (!id) return;
          setDbNotifications(prev => (prev || []).map(n => (n && (n.id === id || n.notifKey === id)) ? { ...n, isRead: true } : n));
          setLiveNotifications(prev => (prev || []).map(n => (n && (n.id === id || n.notifKey === id)) ? { ...n, isRead: true } : n));
          try { await api.notifications.markRead(id); } catch {}
        },
        markAllNotificationsRead: async () => {
          setDbNotifications(prev => (prev || []).map(n => n ? { ...n, isRead: true } : n));
          setLiveNotifications(prev => (prev || []).map(n => n ? { ...n, isRead: true } : n));
          try { await api.notifications.markAllRead(); } catch {}
        },
        resetNotificationsRead: async () => {
          setDbNotifications(prev => (prev || []).map(n => n ? { ...n, isRead: false } : n));
          setLiveNotifications(prev => (prev || []).map(n => n ? { ...n, isRead: false } : n));
          try { await api.notifications.resetRead(); } catch {}
        },
        clearAllNotifications: async (visibleIds = []) => {
          if (currentUser?.id && Array.isArray(visibleIds) && visibleIds.length > 0) {
            try {
              const key = `rajalakshmy_dismissed_notifications_${currentUser.id}`;
              const existing = JSON.parse(localStorage.getItem(key) || '[]');
              const merged = Array.from(new Set([...existing, ...visibleIds])).slice(-300);
              localStorage.setItem(key, JSON.stringify(merged));
            } catch {}
          }
          setDbNotifications([]);
          setLiveNotifications([]);
          try { await api.notifications.clearAll(); } catch {}
          try { window.dispatchEvent(new Event('notifications-read-updated')); } catch {}
        },
        isInitialLoadDone,
        isAttendanceLoaded
      }}
    >
      {children}
    </CRMContext.Provider>
  );
};

export const useCRM = () => useContext(CRMContext);
