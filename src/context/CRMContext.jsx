import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  INITIAL_CUSTOMERS,
  INITIAL_CALL_HISTORY,
  INITIAL_DAILY_ACTIVITIES,
  INITIAL_PERFORMANCE_CASES,
  INITIAL_RESIGNATIONS,
  INITIAL_ADVANCE_AMOUNTS,
  INITIAL_ATTENDANCE,
  INITIAL_EMPLOYEES,
  INITIAL_WEBSITE_ENQUIRIES,
  INITIAL_LEADS,
  INITIAL_BANK_LOGINS,
  INITIAL_LEAVES,
  INITIAL_HOLIDAYS
} from '../data/mockData';
import { useAuth, isOpsOrAdmin } from './AuthContext';
import { formatDateDDMMYYYY, formatMobileNumber, isSundayDate, isHolidayDate, getHolidayForDate } from '../utils/formatters';
import { api } from '../services/api';
import { initSocketClient } from '../services/socket';

const normalizeRecordContacts = (item) => {
  if (!item || typeof item !== 'object') return item;
  const updated = { ...item };
  if (item.mobile) updated.mobile = formatMobileNumber(item.mobile);
  if (item.altMobile) updated.altMobile = formatMobileNumber(item.altMobile);
  return updated;
};

const CRMContext = createContext();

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
    const saved = localStorage.getItem(STORAGE_KEYS.CALL_LOCKS);
    return saved ? pruneExpiredCallLocks(JSON.parse(saved)) : {};
  } catch {
    return {};
  }
};

const writeCallLocksToStorage = (locksObj) => {
  try {
    localStorage.setItem(STORAGE_KEYS.CALL_LOCKS, JSON.stringify(locksObj));
  } catch (e) {
    console.warn('Could not persist call locks:', e);
  }
};

// Helper to guarantee strictly unique RA-CUST- IDs across all records (starting from 1)
export const ensureUniqueCustomerIds = (customerList) => {
  const seenIds = new Set();
  let maxNum = 0;

  // Normalize all IDs to RA-CUST- format (starting from 1)
  const normalizedList = (customerList || []).map(c => {
    let item = c;
    if (c.id && typeof c.id === 'string') {
      let nid = c.id.replace('CUST-', 'RA-CUST-');
      const legacyMatch = nid.match(/^RA-CUST-(\d+)$/i);
      if (legacyMatch) {
        const n = parseInt(legacyMatch[1], 10);
        if (n >= 1000) {
          nid = `RA-CUST-${n - 1000 === 0 ? 1 : n - 1000}`;
        }
      }
      item = { ...c, id: nid };
      if (item.customerId) {
        const cMatch = item.customerId.match(/^RA-CUST-(\d+)$/i);
        if (cMatch) {
          const cn = parseInt(cMatch[1], 10);
          if (cn >= 1000) {
            item.customerId = `RA-CUST-${cn - 1000 === 0 ? 1 : cn - 1000}`;
          }
        }
      }
    }
    // Remove auto-injected 'Chennai, Tamil Nadu' for field activities if no actual address was entered
    if (item.city === 'Chennai' && !item.address && (item.submittedBy || item.referenceFrom)) {
      item = { ...item, city: '', state: '' };
    }
    return item;
  });

  // First pass: find maximum numeric ID among valid unique RA-CUST- numbers
  normalizedList.forEach(c => {
    if (c.id && typeof c.id === 'string') {
      const match = c.id.match(/\d+/);
      if (match) {
        let num = parseInt(match[0], 10);
        if (num >= 1000) num = num - 1000 || 1;
        if (!isNaN(num) && num > maxNum) {
          maxNum = num;
        }
      }
    }
  });

  // Second pass: assign new unique ID to any record with missing or duplicate ID
  return normalizedList.map(c => {
    if (!c.id || seenIds.has(c.id)) {
      maxNum += 1;
      const assignedId = `RA-CUST-${maxNum}`;
      seenIds.add(assignedId);
      return { ...c, id: assignedId, customerId: c.customerId || assignedId };
    }
    seenIds.add(c.id);
    return c;
  });
};

export const CRMProvider = ({ children }) => {
  const { currentUser, showToast } = useAuth();

  // Guard: Only Admin and Ops roles are allowed to edit or delete records across all menus
  const checkCanEditOrDelete = (actionLabel = 'perform this action') => {
    if (!isOpsOrAdmin(currentUser)) {
      showToast(`Permission denied: Only Admin and Ops roles can ${actionLabel}`, 'error');
      return false;
    }
    return true;
  };

  // Clear legacy mock data once to ensure clean slate for user's own live data
  useEffect(() => {
    try {
      const legacyKeys = [
        'rajalakshmy_customers_v1',
        'rajalakshmy_calls_v1',
        'rajalakshmy_activities_v1',
        'rajalakshmy_performance_v1',
        'rajalakshmy_resignations_v1',
        'rajalakshmy_advances_v1',
        'rajalakshmy_attendance_v1',
        'rajalakshmy_enquiries_v1',
        'rajalakshmy_leads_v1',
        'rajalakshmy_bank_logins_v1',
        'rajalakshmy_leaves_v1'
      ];
      legacyKeys.forEach(k => localStorage.removeItem(k));
    } catch (e) {
      console.warn('Could not clear legacy keys:', e);
    }
  }, []);

  // Load from LocalStorage (defaults to clean [] for user's own live data)
  const [customers, setCustomers] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CUSTOMERS);
      return saved ? ensureUniqueCustomerIds(JSON.parse(saved)).map(normalizeRecordContacts) : [];
    } catch {
      return [];
    }
  });

  const [calls, setCalls] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CALLS);
      return saved ? JSON.parse(saved).map(normalizeRecordContacts) : [];
    } catch {
      return [];
    }
  });

  const [activities, setActivities] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
      return saved ? JSON.parse(saved).map(normalizeRecordContacts) : [];
    } catch {
      return [];
    }
  });

  const [performanceCases, setPerformanceCases] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.PERFORMANCE);
      return saved ? JSON.parse(saved).map(normalizeRecordContacts) : [];
    } catch {
      return [];
    }
  });

  const [resignations, setResignations] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.RESIGNATIONS);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [advanceAmounts, setAdvanceAmounts] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ADVANCES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Filter out legacy mock advances
          return parsed.filter(a => !a.id?.startsWith('ADV-60'));
        }
      }
    } catch {
      // fallback
    }
    return [];
  });

  // Daily Employee Attendance Records (Punch In Only) - Sundays are always holidays
  const [attendance, setAttendance] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ATTENDANCE);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(a => !isSundayDate(a.date));
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  // Inbound Website Enquiries from https://rajalakshmyassociates.com/
  const [enquiries, setEnquiries] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.ENQUIRIES);
      return saved ? JSON.parse(saved).map(normalizeRecordContacts) : [];
    } catch {
      return [];
    }
  });

  // Active Sales Leads Pipeline (Req 2 & 7)
  const [leads, setLeads] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LEADS);
      const parsed = saved ? JSON.parse(saved) : [];
      return parsed.map(l => {
        let cleanedRemarks = (l.remarks || '')
          .replace(/\s*\(Converted from telecalling:[^)]*\)/gi, '')
          .replace(/^Converted to Lead from telecalling.*$/gi, '')
          .trim();
        let cleanedCity = l.city === 'Chennai' && !l.address ? '' : (l.city || '');
        let cleanedState = l.state === 'Tamil Nadu' && !l.address ? '' : (l.state || '');
        let cleanedService = (l.requiredService === 'Site Inspection / Loan' || l.requiredService === 'Business Loan') && !l.services?.length
          ? ''
          : (l.requiredService || '');
        let cleanedAmount = Number(l.estimatedAmount) === 2000000 && !l.loanRequirement
          ? 0
          : (Number(l.estimatedAmount) || 0);

        return normalizeRecordContacts({
          ...l,
          remarks: cleanedRemarks,
          city: cleanedCity,
          state: cleanedState,
          requiredService: cleanedService,
          estimatedAmount: cleanedAmount
        });
      });
    } catch {
      return [];
    }
  });

  // Bank Loan File Logins (Req 2, 4, 5, 6)
  const [bankLogins, setBankLogins] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BANK_LOGINS);
      const list = saved ? JSON.parse(saved) : [];
      const seenIds = new Set();
      const normalized = (list || []).map((b, idx) => {
        let cid = b.customerId;
        if (typeof cid === 'string') {
          const match = cid.match(/^RA-CUST-(\d+)$/i);
          if (match && parseInt(match[1], 10) >= 1000) {
            const num = parseInt(match[1], 10);
            cid = `RA-CUST-${num - 1000 === 0 ? 1 : num - 1000}`;
          }
        }
        let uniqueId = b.id || b.loginId;
        if (!uniqueId || seenIds.has(uniqueId)) {
          uniqueId = `${cid || 'BL'}-${(b.bankName || 'bank').replace(/\s+/g, '')}-${idx}`;
        }
        seenIds.add(uniqueId);
        let mob = b.mobile;
        if (mob) {
          const digits = String(mob).replace(/\D/g, '');
          if (digits.length === 10) mob = `+91 ${digits}`;
          else if (digits.length === 12 && digits.startsWith('91')) mob = `+91 ${digits.slice(2)}`;
          else mob = String(mob).replace(/(\d{5})\s+(\d{5})/g, '$1$2').trim();
        }
        return {
          ...b,
          id: uniqueId,
          loginId: uniqueId,
          customerId: cid || b.customerId || b.id,
          mobile: mob || b.mobile
        };
      });

      // Assign sequential file numbers per customer in chronological creation order:
      // Since new logins were prepended (index 0 is newest, higher index is older),
      // scanning in reverse order (from normalized.length - 1 down to 0) gives:
      // 1st created file -> fileNumber 1
      // 2nd created file -> fileNumber 2
      // 3rd created file -> fileNumber 3
      const customerCounts = {};
      for (let i = normalized.length - 1; i >= 0; i--) {
        const item = normalized[i];
        const custKey = (item.mobile ? item.mobile.replace(/\D/g, '').slice(-10) : '') || item.customerId || item.id;
        customerCounts[custKey] = (customerCounts[custKey] || 0) + 1;
        item.fileNumber = item.fileNumber || customerCounts[custKey];
        if (!item.createdAt) {
          item.createdAt = item.loginDate
            ? `${item.loginDate}T00:00:00.${String(customerCounts[custKey]).padStart(3, '0')}Z`
            : new Date(Date.now() - (normalized.length - i) * 60000).toISOString();
        }
      }

      return normalized;
    } catch {
      return [];
    }
  });

  // Employee Leaves State (Clean user-submitted requisitions, no mock data)
  const [leaves, setLeaves] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LEAVES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Strip legacy mock leaves
          return parsed.filter(l => !l.id?.startsWith('LV-10'));
        }
      }
    } catch {
      // fallback
    }
    return [];
  });

  // Company Declared Holidays Calendar (Declared by Admin, visible to all users)
  const [holidays, setHolidays] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.HOLIDAYS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
      return INITIAL_HOLIDAYS;
    } catch {
      return INITIAL_HOLIDAYS;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.HOLIDAYS, JSON.stringify(holidays));
    } catch (e) {
      console.warn('Could not persist holidays:', e);
    }
  }, [holidays]);

  // Employee Attendance Regularization Requests (For missed punches due to power cut, field visit, etc.)
  const [regularizations, setRegularizations] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.REGULARIZATIONS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {
      console.warn('Could not load regularizations:', e);
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.REGULARIZATIONS, JSON.stringify(regularizations));
    } catch (e) {
      console.warn('Could not persist regularizations:', e);
    }
  }, [regularizations]);

  // End-to-End Number & Case Lifecycle Audit Trail
  const [auditTrail, setAuditTrail] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.AUDIT_TRAIL);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const recordLifecycleEvent = (eventData = {}) => {
    const now = new Date();
    const dateStr = eventData.date || now.toISOString().split('T')[0];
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

  // Corporate Staff & Personnel State (Persisted in LocalStorage)
  const [employees, setEmployees] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.EMPLOYEES);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed.map(normalizeRecordContacts);
      }
    } catch (e) {
      console.warn('Could not load employees from storage:', e);
    }
    return INITIAL_EMPLOYEES.map(normalizeRecordContacts);
  });

  // Active call state for RM telecalling
  const [activeCallContact, setActiveCallContact] = useState(null);
  const [isCallingModalOpen, setIsCallingModalOpen] = useState(false);
  const [callLocks, setCallLocks] = useState(() => readCallLocksFromStorage());

  // Sync call locks with localStorage & clean up session locks on close / user switch
  useEffect(() => {
    const handleBeforeUnload = () => {
      const current = readCallLocksFromStorage();
      let changed = false;
      Object.keys(current).forEach(custId => {
        if (current[custId]?.sessionId === SESSION_ID) {
          delete current[custId];
          changed = true;
        }
      });
      if (changed) {
        writeCallLocksToStorage(current);
      }
    };

    const handleStorageChange = (e) => {
      if (e.key === STORAGE_KEYS.CALL_LOCKS) {
        setCallLocks(readCallLocksFromStorage());
      } else if (e.key === STORAGE_KEYS.CUSTOMERS && e.newValue) {
        try {
          setCustomers(ensureUniqueCustomerIds(JSON.parse(e.newValue)));
        } catch (err) {
          console.warn(err);
        }
      }
    };

    const expiryInterval = setInterval(() => {
      const latest = readCallLocksFromStorage();
      setCallLocks(prev => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(latest);
        if (prevKeys.length === nextKeys.length && prevKeys.every(k => prev[k]?.lockedAt === latest[k]?.lockedAt)) {
          return prev;
        }
        writeCallLocksToStorage(latest);
        return latest;
      });
    }, 15000);

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handleBeforeUnload);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      clearInterval(expiryInterval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handleBeforeUnload);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  // Release any lock held by this window session whenever user logs out or switches accounts
  useEffect(() => {
    const current = readCallLocksFromStorage();
    let changed = false;
    Object.keys(current).forEach(custId => {
      if (current[custId]?.sessionId === SESSION_ID && current[custId]?.userId !== currentUser?.id) {
        delete current[custId];
        changed = true;
      }
    });
    if (changed) {
      writeCallLocksToStorage(current);
      setCallLocks(current);
    }
  }, [currentUser?.id]);

  // Live MySQL Database & Socket.io Real-Time Synchronization Engine
  useEffect(() => {
    const socket = initSocketClient(currentUser);

    // Initial state hydration from MySQL backend
    api.init.getInitialState()
      .then(res => {
        if (res.success && res.data) {
          const d = res.data;
          if (Array.isArray(d.customers) && d.customers.length > 0) {
            setCustomers(ensureUniqueCustomerIds(d.customers));
          }
          if (Array.isArray(d.bankLogins)) setBankLogins(d.bankLogins);
          if (Array.isArray(d.leads)) setLeads(d.leads);
          if (Array.isArray(d.calls)) setCalls(d.calls);
          if (Array.isArray(d.dailyActivities)) setActivities(d.dailyActivities);
          if (Array.isArray(d.attendance)) setAttendance(d.attendance.filter(a => !isSundayDate(a.date)));
          if (Array.isArray(d.leaves)) setLeaves(d.leaves);
          if (Array.isArray(d.regularizations)) setRegularizations(d.regularizations);
          if (Array.isArray(d.advanceAmounts)) setAdvanceAmounts(d.advanceAmounts);
          if (Array.isArray(d.resignations)) setResignations(d.resignations);
          if (Array.isArray(d.performanceCases)) setPerformanceCases(d.performanceCases);
          if (Array.isArray(d.holidays)) setHolidays(d.holidays);
          if (Array.isArray(d.employees) && d.employees.length > 0) setEmployees(d.employees);
          console.log('[CRM Context] Loaded real-time collections from MySQL server.');
        }
      })
      .catch(err => {
        console.warn('[CRM Context] Backend API offline, working with cached records:', err.message);
      });

    if (socket) {
      socket.on('customer:created', (newCust) => {
        setCustomers(prev => [newCust, ...prev.filter(c => c.id !== newCust.id)]);
      });
      socket.on('customer:updated', (updatedCust) => {
        setCustomers(prev => prev.map(c => c.id === updatedCust.id ? updatedCust : c));
      });
      socket.on('customer:deleted', ({ id }) => {
        setCustomers(prev => prev.filter(c => c.id !== id && c.customerId !== id));
      });
      socket.on('customer:doc_added', ({ customerId, document }) => {
        setCustomers(prev => prev.map(c => {
          if (c.id === customerId) {
            const docs = c.documents || [];
            return { ...c, documents: [...docs.filter(d => d.id !== document.id), document] };
          }
          return c;
        }));
      });
      socket.on('customer:doc_deleted', ({ customerId, docId }) => {
        setCustomers(prev => prev.map(c => {
          if (c.id === customerId) {
            return { ...c, documents: (c.documents || []).filter(d => d.id !== docId) };
          }
          return c;
        }));
      });
      socket.on('bankLogin:created', (item) => {
        setBankLogins(prev => [item, ...prev.filter(b => b.id !== item.id)]);
      });
      socket.on('bankLogin:updated', (item) => {
        setBankLogins(prev => prev.map(b => b.id === item.id ? item : b));
      });
      socket.on('bankLogin:deleted', ({ id }) => {
        setBankLogins(prev => prev.filter(b => b.id !== id));
      });
      socket.on('lead:created', (item) => {
        setLeads(prev => [item, ...prev.filter(l => l.id !== item.id)]);
      });
      socket.on('lead:updated', (item) => {
        setLeads(prev => prev.map(l => l.id === item.id ? item : l));
      });
      socket.on('lead:deleted', ({ id }) => {
        setLeads(prev => prev.filter(l => l.id !== id));
      });
      socket.on('call:logged', (item) => {
        setCalls(prev => [item, ...prev]);
      });
      socket.on('activity:created', (item) => {
        setActivities(prev => [item, ...prev]);
      });
      socket.on('attendance:punched', (item) => {
        setAttendance(prev => [item, ...prev.filter(a => !(a.employeeId === item.employeeId && a.date === item.date))]);
      });
      socket.on('leave:applied', (item) => {
        setLeaves(prev => [item, ...prev.filter(l => l.id !== item.id)]);
      });
      socket.on('leave:status_updated', (item) => {
        setLeaves(prev => prev.map(l => l.id === item.id ? item : l));
      });
      socket.on('regularization:requested', (item) => {
        setRegularizations(prev => [item, ...prev.filter(r => r.id !== item.id)]);
      });
      socket.on('regularization:status_updated', (item) => {
        setRegularizations(prev => prev.map(r => r.id === item.id ? item : r));
      });
      socket.on('advance:requested', (item) => {
        setAdvanceAmounts(prev => [item, ...prev.filter(a => a.id !== item.id)]);
      });
      socket.on('advance:status_updated', (item) => {
        setAdvanceAmounts(prev => prev.map(a => a.id === item.id ? item : a));
      });
      socket.on('resignation:submitted', (item) => {
        setResignations(prev => [item, ...prev.filter(r => r.id !== item.id)]);
      });
      socket.on('resignation:status_updated', (item) => {
        setResignations(prev => prev.map(r => r.id === item.id ? item : r));
      });
      socket.on('performance:created', (item) => {
        setPerformanceCases(prev => [item, ...prev.filter(p => p.id !== item.id)]);
      });
      socket.on('performance:status_updated', (item) => {
        setPerformanceCases(prev => prev.map(p => p.id === item.id ? item : p));
      });
      socket.on('holiday:published', (item) => {
        setHolidays(prev => [item, ...prev.filter(h => h.id !== item.id)]);
      });
      socket.on('user:created', (item) => {
        setEmployees(prev => [item, ...prev.filter(e => e.id !== item.id)]);
      });
      socket.on('user:updated', (item) => {
        setEmployees(prev => prev.map(e => e.id === item.id ? item : e));
      });
    }
  }, [currentUser]);

  const claimCallLock = (customerId) => {
    if (!customerId || !currentUser?.id) return { ok: true };
    const latest = readCallLocksFromStorage();
    const existing = latest[customerId];
    if (existing && existing.userId !== currentUser.id) {
      setCallLocks(latest);
      return { ok: false, lockedByName: existing.userName || 'another RM' };
    }

    // Release any previous lock held by this session before claiming the new one
    Object.keys(latest).forEach(id => {
      if (latest[id]?.sessionId === SESSION_ID && id !== customerId) {
        delete latest[id];
      }
    });

    latest[customerId] = {
      userId: currentUser.id,
      userName: currentUser.name || 'RM',
      sessionId: SESSION_ID,
      lockedAt: Date.now()
    };
    writeCallLocksToStorage(latest);
    setCallLocks(latest);
    return { ok: true };
  };

  const releaseCallLock = (customerId = null) => {
    const latest = readCallLocksFromStorage();
    let changed = false;
    if (customerId) {
      if (latest[customerId] && (latest[customerId].sessionId === SESSION_ID || latest[customerId].userId === currentUser?.id)) {
        delete latest[customerId];
        changed = true;
      }
    } else {
      Object.keys(latest).forEach(id => {
        if (latest[id]?.sessionId === SESSION_ID) {
          delete latest[id];
          changed = true;
        }
      });
    }
    if (changed) {
      writeCallLocksToStorage(latest);
      setCallLocks(latest);
    }
  };

  const refreshCallLock = (customerId) => {
    if (!customerId || !currentUser?.id) return;
    const latest = readCallLocksFromStorage();
    if (latest[customerId] && latest[customerId].sessionId === SESSION_ID && latest[customerId].userId === currentUser.id) {
      latest[customerId] = { ...latest[customerId], lockedAt: Date.now() };
      writeCallLocksToStorage(latest);
      setCallLocks(latest);
    }
  };

  const isLockedByOther = (customerId) => {
    const lock = callLocks[customerId];
    if (!lock) return false;
    if ((Date.now() - lock.lockedAt) >= CALL_LOCK_TTL_MS) return false;
    return lock.userId !== currentUser?.id;
  };

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.EMPLOYEES, JSON.stringify(employees));
  }, [employees]);

  // Sync to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
  }, [customers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CALLS, JSON.stringify(calls));
  }, [calls]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(activities));
  }, [activities]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.PERFORMANCE, JSON.stringify(performanceCases));
  }, [performanceCases]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.RESIGNATIONS, JSON.stringify(resignations));
  }, [resignations]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ADVANCES, JSON.stringify(advanceAmounts));
  }, [advanceAmounts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(attendance));
  }, [attendance]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ENQUIRIES, JSON.stringify(enquiries));
  }, [enquiries]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.LEADS, JSON.stringify(leads));
  }, [leads]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.BANK_LOGINS, JSON.stringify(bankLogins));
  }, [bankLogins]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.LEAVES, JSON.stringify(leaves));
  }, [leaves]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.AUDIT_TRAIL, JSON.stringify(auditTrail));
    } catch (e) {
      console.warn('Could not persist audit trail:', e);
    }
  }, [auditTrail]);

  // Reset to clean LocalStorage state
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
        localStorage.setItem(k, JSON.stringify([]));
      } catch (e) {
        console.warn(e);
      }
    });
    showToast('All tables cleared! Ready for your own data in LocalStorage', 'info');
  };

  // Helper to generate next sequential official Customer ID (RA-CUST-X) strictly for verified/converted customers starting from 1
  const generateOfficialCustomerId = (customerList) => {
    let maxNum = 0;
    (customerList || []).forEach(c => {
      if (c.isCustomer || (c.services && c.services.length > 0)) {
        const refId = c.customerId || c.id;
        if (refId && typeof refId === 'string') {
          const match = refId.match(/\d+/);
          if (match) {
            let num = parseInt(match[0], 10);
            if (num >= 1000) num = num - 1000 || 1;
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
      if (!newId || customers.some(c => c.id === newId || c.customerId === newId)) {
        newId = generateOfficialCustomerId(customers);
      }
    } else if (!newId || customers.some(c => c.id === newId)) {
      let maxDbNum = 1000;
      customers.forEach(c => {
        if (c.id && typeof c.id === 'string') {
          const match = c.id.match(/\d+/);
          if (match) {
            const num = parseInt(match[0], 10);
            if (!isNaN(num) && num > maxDbNum) maxDbNum = num;
          }
        }
      });
      newId = `DB-${maxDbNum + 1}`;
    }

    const isSalesMgr = currentUser?.role === 'Sales Manager' || customerData.submittedBy === 'EMP005';
    const resolvedDatabaseType = isSalesMgr ? 'new' : (customerData.databaseType || 'new');

    let newCustomer = normalizeRecordContacts({
      id: newId,
      isCustomer: isOfficialCustomer,
      customerId: isOfficialCustomer ? (customerData.customerId || newId) : '',
      name: customerData.name || (customerData.customerType === 'unknown' ? 'Unknown / Lead' : 'Customer'),
      mobile: customerData.mobile,
      altMobile: customerData.altMobile || '',
      business: customerData.business || 'General Business',
      state: customerData.state || '',
      city: customerData.city || '',
      address: customerData.address || '',
      databaseType: resolvedDatabaseType,
      customerType: customerData.customerType || 'known',
      source: customerData.source || 'Bills',
      referenceFrom: customerData.referenceFrom || '',
      assignedTo: customerData.assignedTo !== undefined ? customerData.assignedTo : (isSalesMgr ? '' : (currentUser?.id || '')),
      assignedName: customerData.assignedName !== undefined ? customerData.assignedName : (isSalesMgr ? '' : (currentUser?.name || '')),
      submittedBy: customerData.submittedBy || currentUser?.id || 'EMP005',
      submittedByName: customerData.submittedByName || currentUser?.name || 'Murugan Velu',
      callingStatus: 'Pending',
      lastCallDate: '',
      reminderDate: '',
      reminderRemark: '',
      createdAt: new Date().toISOString().split('T')[0],
      documents: customerData.documents || [],
      services: customerData.services || []
    });

    setCustomers(prev => [newCustomer, ...prev]);

    // Persist Customer to MySQL Backend
    try {
      const res = await api.customers.create(newCustomer);
      if (res && res.success && res.data) {
        newCustomer = { ...newCustomer, ...res.data };
        setCustomers(prev => [newCustomer, ...prev.filter(c => c.id !== res.data.id && c.id !== newCustomer.id)]);
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist customer to MySQL:', err.message);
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
      const dateStr = now.toISOString().split('T')[0];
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
    if (!checkCanEditOrDelete('edit customer records')) return;
    const normalizedFields = normalizeRecordContacts(updatedFields);
    setCustomers(prev => prev.map(c => c.id === id ? { ...c, ...normalizedFields } : c));
    try {
      await api.customers.update(id, normalizedFields);
    } catch (err) {
      console.warn('[CRM Context] Failed to update customer in MySQL:', err.message);
    }
    showToast('Customer record updated successfully', 'success');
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

  const addCustomerDocument = (customerId, doc) => {
    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        const newDocs = c.documents || [];
        const newDocItem = {
          id: `DOC-${Date.now().toString().slice(-4)}`,
          category: doc.category || 'Other Documents',
          name: doc.name || 'document_upload.pdf',
          size: doc.size || '1.2 MB',
          uploadDate: new Date().toISOString().split('T')[0],
          url: doc.url || ''
        };
        return { ...c, documents: [...newDocs, newDocItem] };
      }
      return c;
    }));
    showToast('Document uploaded successfully', 'success');
  };

  const deleteCustomerDocument = (customerId, docId) => {
    if (!checkCanEditOrDelete('delete customer documents')) return;
    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        return {
          ...c,
          documents: (c.documents || []).filter(d => d.id !== docId)
        };
      }
      return c;
    }));
    showToast('Document removed', 'info');
  };

  const addCustomerService = (customerId, service) => {
    setCustomers(prev => prev.map(c => {
      if (c.id === customerId) {
        const newServices = c.services || [];
        const newServiceItem = {
          id: `SRV-${Date.now().toString().slice(-4)}`,
          serviceName: service.serviceName,
          requestDate: service.requestDate || new Date().toISOString().split('T')[0],
          details: service.details || '',
          status: service.status || 'In Review',
          remarks: service.remarks || ''
        };
        return { ...c, services: [newServiceItem, ...newServices] };
      }
      return c;
    }));
    showToast('Service history entry recorded', 'success');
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

  // User Management Actions (Add, Edit, Delete, Toggle Status)
  const addEmployee = (employeeData) => {
    let empId = (employeeData.id || '').trim().toUpperCase();

    // Auto-generate sequential ID if empty (e.g. EMP006, EMP007)
    if (!empId) {
      let maxNum = 0;
      employees.forEach(e => {
        const match = e.id?.match(/\d+/);
        if (match) {
          const num = parseInt(match[0], 10);
          if (num > maxNum) maxNum = num;
        }
      });
      empId = `EMP${String(maxNum + 1).padStart(3, '0')}`;
    }

    // Check duplicate ID
    if (employees.some(e => e.id.toUpperCase() === empId)) {
      showToast(`Employee ID ${empId} already exists! Please use a unique ID.`, 'error');
      return { success: false, message: 'Employee ID already exists' };
    }

    const newEmp = {
      id: empId,
      name: (employeeData.name || '').trim() || 'New Staff',
      role: employeeData.role || 'RM',
      title: (employeeData.title || '').trim() || `${employeeData.role || 'Relationship'} Specialist`,
      department: (employeeData.department || '').trim() || 'Operations & Client Services',
      email: (employeeData.email || '').trim() || `${empId.toLowerCase()}@rajalakshmy.com`,
      mobile: employeeData.mobile?.trim() ? formatMobileNumber(employeeData.mobile.trim()) : '+91 9840000000',
      location: (employeeData.location || '').trim() || 'Chennai Head Office',
      password: employeeData.password || 'password123',
      status: employeeData.status || 'Active',
      createdAt: new Date().toISOString()
    };

    setEmployees(prev => [newEmp, ...prev]);
    showToast(`Staff member ${newEmp.name} (${newEmp.id}) added successfully`, 'success');
    return { success: true, employee: newEmp };
  };

  const updateEmployee = async (id, updatedFields) => {
    const isOwnProfile = currentUser?.id === id;
    if (!isOwnProfile && !checkCanEditOrDelete('edit staff profiles')) return false;
    const normalizedFields = normalizeRecordContacts(updatedFields);
    setEmployees(prev => prev.map(e => {
      if (e.id === id) {
        return { ...e, ...normalizedFields };
      }
      return e;
    }));

    try {
      const res = await api.users.update(id, updatedFields);
      if (res && res.data) {
        setEmployees(prev => prev.map(e => e.id === id ? { ...e, ...res.data } : e));
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist user update to database:', err.message);
    }

    showToast(`User ${id} profile updated`, 'success');
    return true;
  };

  const deleteEmployee = (id) => {
    if (!checkCanEditOrDelete('delete staff accounts')) return false;
    if (id === 'EMP001') {
      showToast('Cannot delete Managing Director (Principal Admin)', 'error');
      return false;
    }
    setEmployees(prev => prev.filter(e => e.id !== id));
    showToast(`User ${id} removed from system`, 'info');
    return true;
  };

  const toggleEmployeeStatus = (id) => {
    if (id === 'EMP001') {
      showToast('Cannot deactivate Principal Admin', 'error');
      return;
    }
    setEmployees(prev => prev.map(e => {
      if (e.id === id) {
        const nextStatus = e.status === 'Active' ? 'Inactive' : 'Active';
        showToast(`User ${e.name} account is now ${nextStatus}`, 'info');
        return { ...e, status: nextStatus };
      }
      return e;
    }));
  };

  // ----------------------------------------------------
  // TELECALLING & CALL OUTCOMES
  // ----------------------------------------------------
  const logCall = ({
    customerId,
    outcome,
    duration = '1m 30s',
    remarks = '',
    reminderDate = '',
    assignmentType = 'none',
    assigneeId = '',
    docCollectionNote = ''
  }) => {
    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;

    const now = new Date();
    const callDate = now.toISOString().split('T')[0];
    const callTime = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const actionUser = currentUser || { id: 'EMP004', name: 'Ananya Subramanian', role: 'RM' };
    const isPositiveLead = outcome === 'OK' || outcome === 'Field Visit';
    const targetAssignee = isPositiveLead && (assignmentType === 'collect_docs' || assignmentType === 'transfer_case') && assigneeId
      ? employees.find(e => e.id === assigneeId)
      : null;
    const effectiveAssign = targetAssignee ? assignmentType : 'none';

    const newCall = {
      id: `CALL-${Date.now().toString().slice(-4)}`,
      customerId,
      customerName: customer.name,
      mobile: customer.mobile,
      employeeId: actionUser.id,
      employeeName: actionUser.name,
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
      customerId: customer.isCustomer ? (customer.customerId || customer.id) : '',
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

    setCustomers(prev => prev.map(c => c.id === customerId ? { ...c, ...customerUpdates } : c));
    releaseCallLock(customerId);

    // Automatic conversion into Lead when OK or Field Visit is selected
    if (outcome === 'OK' || outcome === 'Field Visit') {
      const leadStatus = outcome === 'Field Visit' ? 'Field Visit Scheduled' : 'Discussion in Progress';
      const cleanCustomerMobile = customer.mobile ? customer.mobile.replace(/\D/g, '') : '';
      const currentLeadRemarks = remarks ? remarks.trim() : '';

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
            assignedByName: actionUser.name,
            originalRmId: actionUser.id,
            originalRmName: actionUser.name,
            originalRmRole: actionUser.role || 'RM',
            assignedAt: callDate,
            callOutcome: outcome
          }
        : effectiveAssign === 'transfer_case'
        ? {
            assignmentType: 'transfer_case',
            assignedToId: targetAssignee.id,
            assignedToName: targetAssignee.name,
            assignedToRole: targetAssignee.role || '',
            assignedBy: actionUser.id,
            assignedByName: actionUser.name,
            originalRmId: actionUser.id,
            originalRmName: actionUser.name,
            originalRmRole: actionUser.role || 'RM',
            assignedAt: callDate,
            transferredAt: callDate,
            callOutcome: outcome
          }
        : {
            assignmentType: 'self',
            assignedToId: actionUser.id,
            assignedToName: actionUser.name,
            assignedToRole: actionUser.role || 'RM',
            assignedBy: actionUser.id,
            assignedByName: actionUser.name,
            assignedAt: callDate,
            callOutcome: outcome
          };

      setLeads(prevLeads => {
        // Check if lead already exists for this customer or mobile number
        const existingIndex = prevLeads.findIndex(l =>
          (l.sourceCustomerId && l.sourceCustomerId === customerId) ||
          (l.customerId && l.customerId === customerId) ||
          (cleanCustomerMobile && l.mobile && l.mobile.replace(/\D/g, '') === cleanCustomerMobile)
        );

        if (existingIndex >= 0) {
          const updated = [...prevLeads];
          updated[existingIndex] = {
            ...updated[existingIndex],
            sourceCustomerId: updated[existingIndex].sourceCustomerId || customer.id,
            status: leadStatus,
            actionedBy: effectiveAssign === 'transfer_case' ? targetAssignee.id : actionUser.id,
            actionedByName: effectiveAssign === 'transfer_case' ? targetAssignee.name : actionUser.name,
            remarks: currentLeadRemarks || updated[existingIndex].remarks || '',
            ...assignmentLeadFields
          };
          return updated;
        } else {
          const isUnknown = customer.customerType === 'unknown' || customer.name === 'Unknown / Lead';
          const newLead = {
            id: `LEAD-${Date.now().toString().slice(-4)}`,
            sourceCustomerId: customer.id,
            customerId: customer.isCustomer ? (customer.customerId || customer.id) : '',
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
            actionedBy: effectiveAssign === 'transfer_case' ? targetAssignee.id : actionUser.id,
            actionedByName: effectiveAssign === 'transfer_case' ? targetAssignee.name : actionUser.name,
            remarks: currentLeadRemarks,
            ...assignmentLeadFields
          };
          return [newLead, ...prevLeads];
        }
      });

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
        showToast(`Sent for Document Collection to ${targetAssignee.name} (${targetAssignee.role})!`, 'success');
      } else if (effectiveAssign === 'transfer_case') {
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
        showToast(`Case assigned to ${targetAssignee.name} (${targetAssignee.role})! Notification sent.`, 'success');
      } else {
        recordLifecycleEvent({
          mobile: customer.mobile,
          customerId: customer.isCustomer ? (customer.customerId || customer.id) : '',
          customerName: customer.name,
          stage: 'Lead Pipeline',
          action: `Status Changed to ${leadStatus}`,
          fromStatus: customer.callingStatus || 'Pending',
          toStatus: leadStatus,
          actorId: actionUser.id,
          actorName: actionUser.name,
          actorRole: actionUser.role || 'RM',
          assigneeId: actionUser.id,
          assigneeName: actionUser.name,
          assigneeRole: actionUser.role || 'RM',
          details: currentLeadRemarks || `Auto-moved to Lead Pipeline from Telecalling (${outcome})`
        });
        showToast(`Contact saved as ${outcome}!`, 'success');
      }
    } else if (isOpenSharedOutcome) {
      showToast(`Response (${outcome}) saved! Number remains visible to all users.`, 'success');
    } else {
      showToast(`Response saved! Number now follows you (${currentUser?.name || 'RM'})`, 'success');
    }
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
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

    const isKnown = activity.customerType === 'known';
    const classification = isKnown ? 'New Database - Known' : 'New Database - Unknown';

    const resolvedReference = (activity.source === 'Reference' || activity.source === 'Bills') ? (activity.referenceFrom || '') : '';
    const resolvedCity = activity.city || activity.location || '';

    let newActivity = normalizeRecordContacts({
      id: `ACT-${Date.now().toString().slice(-4)}`,
      customerName: isKnown ? (activity.customerName || 'Customer') : 'Unknown / Lead',
      mobile: activity.mobile,
      business: activity.business || 'Business / Trading',
      customerType: activity.customerType,
      city: resolvedCity,
      location: resolvedCity,
      state: activity.state || '',
      source: activity.source,
      referenceFrom: resolvedReference,
      submittedBy: currentUser?.id || 'EMP005',
      submittedByName: currentUser?.name || 'Murugan Velu',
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
        setActivities(prev => [newActivity, ...prev.filter(a => a.id !== res.data.id && a.id !== newActivity.id)]);
      }
    } catch (err) {
      console.warn('[CRM Context] Failed to persist daily activity to MySQL:', err.message);
    }

    // Keep in-memory database view updated for CustomerDatabasePage (as raw contact, NOT official customer)
    const newDbContact = {
      id: newActivity.id,
      customerId: newActivity.id,
      isCustomer: false,
      name: newActivity.customerName,
      mobile: newActivity.mobile,
      business: newActivity.business,
      city: resolvedCity,
      location: resolvedCity,
      state: newActivity.state || 'Tamil Nadu',
      customerType: activity.customerType,
      contactType: isKnown ? 'Known Contact' : 'Unknown Contact',
      databaseType: 'new',
      source: activity.source,
      referenceFrom: resolvedReference,
      submittedBy: newActivity.submittedBy,
      submittedByName: newActivity.submittedByName,
      submissionDate: dateStr,
      submissionTime: timeStr,
      callingStatus: 'Pending',
      createdAt: dateStr
    };
    setCustomers(prev => [newDbContact, ...prev.filter(c => c.id !== newDbContact.id)]);

    showToast(`Activity saved to New Database (${isKnown ? 'Known' : 'Unknown'})`, 'success');
    return newActivity;
  };

  // Bulk Excel import processor with mobile validation and duplicate detection
  const processBulkExcelImport = (rawRows) => {
    const existingMobiles = new Set(
      customers.map(c => (c.mobile || '').replace(/\D/g, '').slice(-10))
    );

    let importedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    const newCustomersToAdd = [];
    const previewList = [];

    rawRows.forEach((row, idx) => {
      // Find mobile column regardless of header case
      const mobileRaw = String(
        row.Mobile || row.mobile || row['Mobile Number'] || row['Phone'] || row['Contact'] || ''
      ).trim();

      const digits = mobileRaw.replace(/\D/g, '');
      const tenDigit = digits.slice(-10);

      const isValidMobile = tenDigit.length === 10;
      const isDuplicate = isValidMobile && existingMobiles.has(tenDigit);

      const name = row.Name || row.name || row['Customer Name'] || (row.Type === 'unknown' ? 'Unknown / Lead' : `Customer ${idx + 1}`);
      const business = row.Business || row.business || row['Occupation'] || 'Commercial Trader';
      const state = row.State || row.state || 'Tamil Nadu';
      const source = row.Source || row.source || 'Bills';
      const type = (row.Type || row.type || (name.toLowerCase().includes('unknown') ? 'unknown' : 'known')).toLowerCase();

      let status = 'valid';
      if (!isValidMobile) {
        status = 'invalid';
        invalidCount++;
      } else if (isDuplicate) {
        status = 'duplicate';
        duplicateCount++;
      } else {
        status = 'valid';
        importedCount++;
        existingMobiles.add(tenDigit); // prevent within-file duplicate

        newCustomersToAdd.push({
          name: type === 'unknown' ? 'Unknown / Lead' : name,
          mobile: `+91 ${tenDigit}`,
          business,
          state,
          databaseType: 'new',
          customerType: type === 'unknown' ? 'unknown' : 'known',
          source: ['Bills', 'Open Source', 'Reference'].includes(source) ? source : 'Bills',
          assignedTo: 'EMP004',
          assignedName: 'Ananya Subramanian'
        });
      }

      previewList.push({
        id: idx + 1,
        name,
        rawMobile: mobileRaw,
        mobileFormatted: isValidMobile ? `+91 ${tenDigit}` : mobileRaw,
        business,
        state,
        type,
        source,
        status
      });
    });

    return {
      previewList,
      summary: {
        total: rawRows.length,
        imported: importedCount,
        duplicates: duplicateCount,
        invalid: invalidCount
      },
      commitImport: () => {
        setCustomers(prev => {
          let currentList = [...prev];
          let maxNum = 1000;
          currentList.forEach(c => {
            if (c.id && typeof c.id === 'string') {
              const match = c.id.match(/\d+/);
              if (match) {
                const num = parseInt(match[0], 10);
                if (!isNaN(num) && num > maxNum) maxNum = num;
              }
            }
          });

          const importedCustomers = newCustomersToAdd.map(cust => {
            maxNum += 1;
            return {
              ...cust,
              id: `RA-CUST-${maxNum}`,
              submittedBy: currentUser?.id || 'EMP005',
              submittedByName: currentUser?.name || 'Murugan Velu',
              callingStatus: 'Pending',
              lastCallDate: '',
              reminderDate: '',
              reminderRemark: '',
              createdAt: new Date().toISOString().split('T')[0],
              documents: cust.documents || [],
              services: cust.services || []
            };
          });

          return [...importedCustomers, ...currentList];
        });

        // Also record each imported record in activities so reports accurately show user's added contacts
        const nowStr = new Date().toISOString().split('T')[0];
        const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });

        const importedActivities = newCustomersToAdd.map((cust, idx) => ({
          id: `ACT-EXCEL-${Date.now().toString().slice(-4)}-${idx + 1}`,
          customerName: cust.name,
          mobile: cust.mobile,
          business: cust.business || 'Commercial Trader',
          customerType: cust.customerType,
          state: cust.state || 'Tamil Nadu',
          source: cust.source || 'Open Source',
          referenceFrom: cust.referenceFrom || '',
          submittedBy: currentUser?.id || 'EMP005',
          submittedByName: currentUser?.name || 'Murugan Velu',
          submissionDate: nowStr,
          submissionTime: timeStr,
          classifiedTo: cust.customerType === 'known' ? 'New Database - Known' : 'New Database - Unknown',
          status: 'Imported (Excel)'
        }));

        setActivities(prev => [...importedActivities, ...prev]);

        showToast(`Successfully imported ${newCustomersToAdd.length} records into New Database (Skipped ${duplicateCount} duplicates)`, 'success');
      }
    };
  };

  // ----------------------------------------------------
  // PERFORMANCE - CASE DISPOSITION
  // ----------------------------------------------------
  const submitPerformanceCase = (data) => {
    const newCase = normalizeRecordContacts({
      id: `CASE-${Date.now().toString().slice(-4)}`,
      customerName: data.customerName,
      mobile: data.mobile,
      caseAmount: Number(data.caseAmount) || 0,
      caseDate: data.caseDate || new Date().toISOString().split('T')[0],
      details: data.details || '',
      submittedBy: currentUser?.id || 'EMP004',
      submittedByName: currentUser?.name || 'Ananya Subramanian',
      status: 'Pending Approval',
      approvedBy: '',
      approvalDate: '',
      rejectionRemarks: ''
    });

    setPerformanceCases(prev => [newCase, ...prev]);
    showToast('Case submitted for Admin/Manager approval', 'success');
  };

  const approvePerformanceCase = (caseId) => {
    const now = new Date().toISOString().split('T')[0];
    const approverName = currentUser?.name ? `${currentUser.name} (${currentUser.role})` : 'Rajesh Kannan (Admin)';

    setPerformanceCases(prev => prev.map(c => {
      if (c.id === caseId) {
        return {
          ...c,
          status: 'Approved',
          approvedBy: approverName,
          approvalDate: now,
          rejectionRemarks: ''
        };
      }
      return c;
    }));
    showToast('Case Approved successfully! Performance totals updated.', 'success');
  };

  const rejectPerformanceCase = (caseId, remarks) => {
    const approverName = currentUser?.name ? `${currentUser.name} (${currentUser.role})` : 'Priya Swaminathan (Manager)';

    setPerformanceCases(prev => prev.map(c => {
      if (c.id === caseId) {
        return {
          ...c,
          status: 'Rejected',
          approvedBy: approverName,
          approvalDate: new Date().toISOString().split('T')[0],
          rejectionRemarks: remarks || 'Does not meet credit norms'
        };
      }
      return c;
    }));
    showToast('Case marked as Rejected', 'info');
  };

  // ----------------------------------------------------
  // RESIGNATION & ADVANCE
  // ----------------------------------------------------
  const submitResignation = (data) => {
    const newRes = {
      id: `RES-${Date.now().toString().slice(-4)}`,
      employeeId: currentUser?.id || 'EMP020',
      employeeName: currentUser?.name || 'Senthil Nathan',
      role: currentUser?.role || 'Sales Executive',
      department: currentUser?.department || 'Field Sales',
      resignationDate: data.resignationDate || new Date().toISOString().split('T')[0],
      lastWorkingDate: data.lastWorkingDate,
      reason: data.reason,
      status: 'Pending Approval',
      reviewedBy: ''
    };
    setResignations(prev => [newRes, ...prev]);
    showToast('Resignation request submitted', 'success');
  };

  const updateResignationStatus = (id, status) => {
    setResignations(prev => prev.map(r => r.id === id ? {
      ...r,
      status,
      reviewedBy: currentUser?.name || 'Admin'
    } : r));
    showToast(`Resignation ${status}`, 'info');
  };

  const submitAdvance = (data) => {
    if (currentUser?.role === 'Admin' || String(currentUser?.role || '').toLowerCase() === 'admin') {
      showToast('Admin accounts do not submit salary advance requests.', 'info');
      return;
    }
    const newAdv = {
      id: `ADV-${Date.now().toString().slice(-4)}`,
      employeeId: currentUser?.id || 'EMP004',
      employeeName: currentUser?.name || 'Ananya Subramanian',
      requestedAmount: Number(data.requestedAmount) || 0,
      requestDate: new Date().toISOString().split('T')[0],
      reason: data.reason,
      status: 'Pending Approval',
      reviewedBy: '',
      reviewDate: ''
    };
    setAdvanceAmounts(prev => [newAdv, ...prev]);
    showToast('Advance amount request submitted', 'success');
  };

  const updateAdvanceStatus = (id, status) => {
    setAdvanceAmounts(prev => prev.map(a => a.id === id ? {
      ...a,
      status,
      reviewedBy: `${currentUser?.name} (${currentUser?.role})`,
      reviewDate: new Date().toISOString().split('T')[0]
    } : a));
    showToast(`Advance request ${status}`, 'info');
  };

  // Punch In Action (Punch Only for In Time, tracked with 24-hour timestamp)
  // Date format strictly: DD-MM-YYYY
  const punchIn = async () => {
    if (!currentUser) return { success: false, message: 'Please log in to punch attendance' };
    if (new Date().getDay() === 0) {
      showToast('Today is Sunday (Weekly Holiday). Attendance punch is not required.', 'info');
      return { success: false, message: 'Today is Sunday (Weekly Holiday).' };
    }
    const todayIso = new Date().toISOString().split('T')[0];
    const todayHoliday = getHolidayForDate(todayIso, holidays);
    if (todayHoliday) {
      showToast(`Today is a company holiday: ${todayHoliday.name}. Attendance punch is not required.`, 'info');
      return { success: false, message: `Today is a holiday: ${todayHoliday.name}`, holiday: todayHoliday };
    }
    if (currentUser?.role === 'Admin') {
      showToast('Admin accounts are exempted from attendance in-punch.', 'info');
      return { success: false, message: 'Admin accounts are exempted from attendance in-punch.' };
    }

    const nowMs = Date.now();
    const todayDate = formatDateDDMMYYYY(new Date(nowMs)); // e.g. "30-11-2026"
    const nowTime = new Date(nowMs).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });

    // Check if user already punched in within the last 24 hours (or today if no punchedAt stored)
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
    const recentPunch = attendance.find(a => {
      if (a.employeeId !== currentUser.id) return false;
      const punchTime = typeof a.punchedAt === 'number' ? a.punchedAt : (typeof a.inTimestamp === 'number' ? a.inTimestamp : null);
      if (punchTime !== null) {
        return (nowMs - punchTime) < TWENTY_FOUR_HOURS_MS;
      }
      return a.date === todayDate;
    });

    if (recentPunch) {
      showToast(`Already Punched In (${recentPunch.date} at ${recentPunch.inTime})`, 'info');
      return { success: false, alreadyPunched: true, record: recentPunch };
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
    setAttendance(prev => [savedRecord, ...prev.filter(a => !(a.employeeId === currentUser.id && a.date === todayDate))]);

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
        setAttendance(prev => [savedRecord, ...prev.filter(a => a.id !== res.data.id && !(a.employeeId === currentUser.id && a.date === todayDate))]);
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
  const requestLeave = (leaveData) => {
    if (!currentUser) return;
    if (currentUser?.role === 'Admin') {
      showToast('Admin accounts do not submit leave applications.', 'info');
      return;
    }
    const todayStr = new Date().toISOString().split('T')[0];
    const newId = `LV-${Date.now().toString().slice(-4)}`;

    const newLeave = {
      id: newId,
      employeeId: currentUser.id,
      employeeName: currentUser.name,
      employeeRole: currentUser.role,
      leaveType: leaveData.leaveType || 'Casual Leave (CL)',
      startDate: leaveData.startDate,
      endDate: leaveData.endDate || leaveData.startDate,
      daysCount: Number(leaveData.daysCount) || 1,
      isHalfDay: !!leaveData.isHalfDay,
      halfDaySession: leaveData.halfDaySession || '',
      reason: leaveData.reason || '',
      status: 'Pending Approval',
      requestedAt: todayStr,
      actionedBy: '',
      actionedAt: '',
      actionRemarks: ''
    };

    setLeaves(prev => [newLeave, ...prev]);
    showToast(`Leave application submitted for ${newLeave.daysCount} day(s)${newLeave.isHalfDay ? ` (${newLeave.halfDaySession || 'Half Day'})` : ''}! Waiting for Admin approval.`, 'success');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
    return newLeave;
  };

  const approveLeave = (leaveId, remarks = '') => {
    const todayStr = new Date().toISOString().split('T')[0];
    setLeaves(prev => prev.map(l => l.id === leaveId ? {
      ...l,
      status: 'Approved',
      actionedBy: `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`,
      actionedAt: todayStr,
      actionRemarks: remarks || 'Leave request approved'
    } : l));
    showToast(`Leave requisition ${leaveId} has been APPROVED!`, 'success');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
  };

  const rejectLeave = (leaveId, remarks = '') => {
    const todayStr = new Date().toISOString().split('T')[0];
    setLeaves(prev => prev.map(l => l.id === leaveId ? {
      ...l,
      status: 'Rejected',
      actionedBy: `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`,
      actionedAt: todayStr,
      actionRemarks: remarks || 'Leave request declined'
    } : l));
    showToast(`Leave requisition ${leaveId} has been REJECTED.`, 'info');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
  };

  // ----------------------------------------------------
  // COMPANY HOLIDAY MANAGEMENT (Admin only, visible to all users)
  // ----------------------------------------------------
  const addHoliday = (holidayData) => {
    if (!currentUser || (currentUser.role !== 'Admin' && currentUser.role !== 'Manager')) {
      showToast('Only Admin / Manager can declare company holidays.', 'error');
      return null;
    }
    if (!holidayData.name?.trim() || !holidayData.date) {
      showToast('Please provide both holiday title and date.', 'error');
      return null;
    }
    const newId = `HOL-${Date.now().toString().slice(-4)}`;
    const newHoliday = {
      id: newId,
      name: holidayData.name.trim(),
      date: holidayData.date, // format YYYY-MM-DD
      type: holidayData.type || 'Company Declared Holiday',
      declaredBy: `${currentUser.name} (${currentUser.role})`,
      createdAt: new Date().toISOString().split('T')[0],
      notes: holidayData.notes || ''
    };
    setHolidays(prev => {
      const filtered = prev.filter(h => h.date !== newHoliday.date);
      return [...filtered, newHoliday].sort((a, b) => a.date.localeCompare(b.date));
    });
    showToast(`Holiday "${newHoliday.name}" declared for ${formatDateDDMMYYYY(newHoliday.date)}! Notification sent to all users.`, 'success');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
    return newHoliday;
  };

  const deleteHoliday = (holidayId) => {
    if (!checkCanEditOrDelete('remove company holidays')) return;
    setHolidays(prev => prev.filter(h => h.id !== holidayId));
    showToast('Company holiday removed.', 'info');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
  };

  // ----------------------------------------------------
  // ATTENDANCE REGULARIZATION WORKFLOW (Missed punch due to power cut, field visit, etc.)
  // ----------------------------------------------------
  const requestRegularization = (regData) => {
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

    const newId = `REG-${Date.now().toString().slice(-4)}`;
    const nowIso = new Date().toISOString();

    const newRegularization = {
      id: newId,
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

    setRegularizations(prev => [newRegularization, ...prev]);
    showToast(`Regularization request for ${formattedDate} submitted! Waiting for Admin approval.`, 'success');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
    return newRegularization;
  };

  const approveRegularization = (regId, adminRemarks = '') => {
    const targetReg = regularizations.find(r => r.id === regId);
    if (!targetReg) return;

    const todayStr = new Date().toISOString().split('T')[0];
    const targetDate = targetReg.formattedDate || formatDateDDMMYYYY(targetReg.missedDate);

    // 1. Update regularization status
    setRegularizations(prev => prev.map(r => r.id === regId ? {
      ...r,
      status: 'Approved',
      actionedBy: `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`,
      actionedAt: todayStr,
      actionRemarks: adminRemarks || 'Attendance regularized and approved'
    } : r));

    // 2. Automatically create Present attendance record so user is marked Present on that day!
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

    // Filter out any existing punch on this date and prepend regularized punch
    setAttendance(prev => {
      const filtered = prev.filter(a => !(a.employeeId === targetReg.employeeId && a.date === targetDate));
      return [regularizedPunch, ...filtered];
    });

    showToast(`Attendance regularized for ${targetReg.employeeName} on ${targetDate}. Marked as PRESENT!`, 'success');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
  };

  const rejectRegularization = (regId, adminRemarks = '') => {
    const targetReg = regularizations.find(r => r.id === regId);
    if (!targetReg) return;

    const todayStr = new Date().toISOString().split('T')[0];
    setRegularizations(prev => prev.map(r => r.id === regId ? {
      ...r,
      status: 'Rejected',
      actionedBy: `${currentUser?.name || 'Admin'} (${currentUser?.role || 'Admin'})`,
      actionedAt: todayStr,
      actionRemarks: adminRemarks || 'Regularization request rejected'
    } : r));

    showToast(`Regularization request for ${targetReg.employeeName} has been REJECTED.`, 'info');
    try {
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch {
      // ignore
    }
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
      assignedTo: data.assignedTo || 'EMP004',
      assignedName: data.assignedName || 'Ananya Subramanian',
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
  const addLead = (leadData) => {
    const newId = `LEAD-${Date.now().toString().slice(-4)}`;
    const newLead = normalizeRecordContacts({
      id: newId,
      customerId: leadData.customerId || '',
      customerName: leadData.customerName || 'Prospect Lead',
      mobile: leadData.mobile,
      altMobile: leadData.altMobile || '',
      business: leadData.business || 'General Business',
      city: leadData.city || 'Tamil Nadu',
      state: leadData.state || 'Tamil Nadu',
      requiredService: leadData.requiredService || 'Business Loan',
      estimatedAmount: Number(leadData.estimatedAmount) || 1000000,
      source: leadData.source || 'Direct',
      status: leadData.status || 'New Lead',
      assignedToRole: leadData.assignedToRole || (currentUser?.role === 'Sales Manager' ? 'Sales Manager' : 'RM'),
      assignedToId: leadData.assignedToId || currentUser?.id || 'EMP004',
      assignedToName: leadData.assignedToName || currentUser?.name || 'Ananya Subramanian',
      assignedBy: currentUser?.id || 'EMP004',
      assignedByName: currentUser?.name || 'Ananya Subramanian',
      assignedAt: new Date().toISOString().split('T')[0],
      remarks: leadData.remarks || 'New lead registered'
    });

    setLeads(prev => [newLead, ...prev]);
    recordLifecycleEvent({
      mobile: newLead.mobile,
      customerId: newLead.customerId || '',
      leadId: newLead.id,
      customerName: newLead.customerName,
      stage: 'Lead Pipeline',
      action: 'Lead Created',
      toStatus: newLead.status,
      actorId: currentUser?.id || 'EMP004',
      actorName: currentUser?.name || 'Ananya Subramanian',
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
    setLeads(prev => prev.map(l => {
      if (l.id === leadId) {
        return {
          ...l,
          assignedToId: assigneeId,
          assignedToName: assigneeName,
          assignedToRole: assigneeRole,
          assignedBy: currentUser?.id || 'EMP004',
          assignedByName: currentUser?.name || 'Ananya Subramanian',
          assignedAt: new Date().toISOString().split('T')[0],
          remarks: `${l.remarks ? l.remarks + ' | ' : ''}Assigned to ${assigneeName} (${assigneeRole}) by ${currentUser?.name || 'RM'}`
        };
      }
      return l;
    }));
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
        actorId: currentUser?.id || 'EMP004',
        actorName: currentUser?.name || 'Ananya Subramanian',
        actorRole: currentUser?.role || 'RM',
        assigneeId,
        assigneeName,
        assigneeRole,
        details: `Assigned to ${assigneeName} (${assigneeRole}) by ${currentUser?.name || 'RM'}`
      });
    }
    showToast(`Lead assigned to ${assigneeName} (${assigneeRole})`, 'success');
  };

  const updateLead = (leadId, updates) => {
    if (!checkCanEditOrDelete('edit leads')) return;
    const normalizedUpdates = normalizeRecordContacts(updates);
    const existingLead = leads.find(l => l.id === leadId);
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...normalizedUpdates } : l));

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
        actorId: currentUser?.id || 'EMP004',
        actorName: currentUser?.name || 'Ananya Subramanian',
        actorRole: currentUser?.role || '',
        details: normalizedUpdates.remarks || (statusChanged ? `Status updated from ${existingLead.status} to ${normalizedUpdates.status}` : 'Customer/service details updated in Lead profile')
      });
    }

    const linkedCustId = existingLead?.sourceCustomerId || existingLead?.customerId;
    if (linkedCustId) {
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
      if (normalizedUpdates.documents !== undefined) custUpdates.documents = normalizedUpdates.documents;

      if (Object.keys(custUpdates).length > 0) {
        setCustomers(prev => prev.map(c => (c.id === linkedCustId || c.customerId === linkedCustId) ? { ...c, ...custUpdates } : c));
      }
    }

    showToast('Lead details updated', 'success');
  };

  const deleteLead = (leadId) => {
    if (!checkCanEditOrDelete('delete leads')) return;
    setLeads(prev => prev.filter(l => l.id !== leadId));
    showToast('Lead record removed', 'info');
  };

  // ----------------------------------------------------
  // BANK / FILE LOGINS & 2-DAY REMINDERS (Req 2, 4, 5, 6)
  // ----------------------------------------------------
  const addTwoDays = (dateStr) => {
    const d = dateStr ? new Date(dateStr) : new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().split('T')[0];
  };

  // Add Bank Login (Req 4, 6: Ensure person is added as a customer with auto-generated Customer ID, NOT a login ID)
  const addBankLogin = (loginData) => {
    const todayStr = new Date().toISOString().split('T')[0];

    // Ensure customer exists in Customer Directory (Req 6: Login persons all are as a customers)
    let custId = loginData.customerId;
    const existingCust = customers.find(c =>
      (loginData.sourceCustomerId && c.id === loginData.sourceCustomerId) ||
      (custId && (c.id === custId || c.customerId === custId)) ||
      (loginData.mobile && c.mobile?.replace(/\D/g, '').slice(-10) === loginData.mobile?.replace(/\D/g, '').slice(-10))
    );

    if (existingCust) {
      custId = (existingCust.isCustomer && (existingCust.customerId || existingCust.id))
        ? (existingCust.customerId || existingCust.id)
        : (custId || generateOfficialCustomerId(customers));

      setCustomers(prev => prev.map(c => c.id === existingCust.id ? {
        ...c,
        isCustomer: true,
        customerId: custId,
        name: loginData.customerName || c.name,
        dob: loginData.dob || c.dob,
        business: loginData.business || c.business,
        city: loginData.city || c.city
      } : c));
    } else {
      custId = custId || generateOfficialCustomerId(customers);

      addCustomer({
        id: custId,
        customerId: custId,
        isCustomer: true,
        name: loginData.customerName || 'New Loan Client',
        dob: loginData.dob || '',
        mobile: loginData.mobile,
        business: loginData.business || 'General Client',
        city: loginData.city || '',
        state: loginData.state || '',
        customerType: 'known',
        databaseType: 'new',
        source: 'Bank Login'
      });
    }

    // Determine sequential file number for this customer (1st created: 1, 2nd: 2, 3rd: 3...)
    const cleanMobile = loginData.mobile ? loginData.mobile.replace(/\D/g, '').slice(-10) : '';
    const custExistingLogins = bankLogins.filter(b => {
      const bMobile = b.mobile ? b.mobile.replace(/\D/g, '').slice(-10) : '';
      return (cleanMobile && bMobile === cleanMobile) || (b.customerId && b.customerId === custId);
    });
    const maxExistingFileNum = custExistingLogins.reduce((max, l) => Math.max(max, l.fileNumber || 0), 0);
    const nextFileNumber = Math.max(maxExistingFileNum + 1, custExistingLogins.length + 1);

    const loginUniqueId = loginData.id || `${custId}-BL-${Date.now().toString().slice(-4)}`;
    const newLogin = {
      id: loginUniqueId,
      loginId: loginUniqueId,
      customerId: custId,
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
      bankName: loginData.bankName || 'State Bank of India',
      bankId: loginData.bankId || '',
      interestRate: loginData.interestRate || '',
      loanType: loginData.loanType || 'Business Loan',
      loanAmount: loginData.loanAmount || '',
      loginDate: loginData.loginDate || todayStr,
      lastUpdateDate: todayStr,
      nextFollowUpDate: addTwoDays(loginData.loginDate || todayStr), // Every 2 days reminder (Req 4)
      status: 'In Progress',
      assignedRMId: loginData.assignedRMId || currentUser?.id || 'EMP004',
      assignedRMName: loginData.assignedRMName || currentUser?.name || 'Ananya Subramanian',
      assignedToRole: loginData.assignedToRole || currentUser?.role || 'RM',
      createdBy: loginData.createdBy || currentUser?.id || 'EMP004',
      createdByName: loginData.createdByName || currentUser?.name || 'Ananya Subramanian',
      createdByRole: loginData.createdByRole || currentUser?.role || 'RM',
      submittedBy: loginData.submittedBy || currentUser?.id || 'EMP004',
      submittedByName: loginData.submittedByName || currentUser?.name || 'Ananya Subramanian',
      updates: [
        {
          id: `UPD-${Date.now().toString().slice(-4)}`,
          date: todayStr,
          note: loginData.notes || `File logged in with ${loginData.bankName || 'Bank'}`,
          updatedBy: currentUser?.name || 'RM'
        }
      ],
      disbursementDetails: null,
      rejectionRemarks: ''
    };

    setBankLogins(prev => [newLogin, ...prev]);
    if (!loginData._skipAudit) {
      recordLifecycleEvent({
        mobile: newLogin.mobile,
        customerId: custId,
        loginId: loginUniqueId,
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

  // Convert Lead to Login (Auto-generates Customer ID RA-CUST-XXXX, NOT a login ID)
  const convertLeadToLogin = (leadId, loginData) => {
    const lead = leads.find(l => l.id === leadId);
    if (!lead) return;

    // Check if customer already exists or auto-generate official RA-CUST- ID
    let custId = lead.customerId;
    const existingCust = customers.find(c =>
      (lead.sourceCustomerId && c.id === lead.sourceCustomerId) ||
      (custId && (c.id === custId || c.customerId === custId)) ||
      (lead.mobile && c.mobile?.replace(/\D/g, '').slice(-10) === lead.mobile?.replace(/\D/g, '').slice(-10))
    );

    if (existingCust) {
      custId = (existingCust.isCustomer && (existingCust.customerId || existingCust.id))
        ? (existingCust.customerId || existingCust.id)
        : generateOfficialCustomerId(customers);

      setCustomers(prev => prev.map(c => c.id === existingCust.id ? {
        ...c,
        isCustomer: true,
        customerId: custId,
        name: lead.customerName || c.name,
        business: lead.business || c.business,
        city: lead.city || c.city,
        state: lead.state || c.state,
        altMobile: lead.altMobile || c.altMobile || '',
        address: lead.address || c.address || '',
        documents: (lead.documents && lead.documents.length > 0) ? lead.documents : (c.documents || [])
      } : c));
    } else {
      custId = generateOfficialCustomerId(customers);

      // Automatically register into Customer Management directory
      addCustomer({
        id: custId,
        customerId: custId,
        isCustomer: true,
        name: lead.customerName || 'Customer',
        mobile: lead.mobile,
        business: lead.business || 'General Business',
        city: lead.city || 'Chennai',
        state: lead.state || 'Tamil Nadu',
        altMobile: lead.altMobile || '',
        address: lead.address || '',
        documents: lead.documents || [],
        customerType: 'known',
        databaseType: 'new',
        source: lead.source || 'Lead Pipeline'
      });
    }

    const targetAssigneeId = loginData.assignedRMId || currentUser?.id || lead.assignedToId;
    const targetAssigneeName = loginData.assignedRMName || currentUser?.name || lead.assignedToName;
    const targetAssigneeRole = loginData.assignedToRole || currentUser?.role || lead.assignedToRole || 'RM';

    const createdLogin = addBankLogin({
      id: custId,
      customerId: custId,
      sourceCustomerId: existingCust?.id || lead.sourceCustomerId || custId,
      customerName: lead.customerName,
      mobile: lead.mobile,
      business: lead.business,
      city: lead.city,
      bankName: loginData.bankName,
      loanType: loginData.loanType || lead.requiredService,
      loanAmount: loginData.loanAmount || lead.estimatedAmount,
      loginDate: loginData.loginDate || new Date().toISOString().split('T')[0],
      assignedRMId: targetAssigneeId,
      assignedRMName: targetAssigneeName,
      assignedToRole: targetAssigneeRole,
      createdBy: currentUser?.id || lead.assignedBy || 'EMP004',
      createdByName: currentUser?.name || lead.assignedByName || 'Ananya Subramanian',
      createdByRole: currentUser?.role || 'RM',
      submittedBy: currentUser?.id || 'EMP004',
      submittedByName: currentUser?.name || 'Ananya Subramanian',
      notes: loginData.notes || `Converted from Lead #${lead.id}`,
      _skipAudit: true
    });

    setLeads(prev => prev.map(l => l.id === leadId ? {
      ...l,
      customerId: custId, // Auto-assign the generated Customer ID to the lead!
      assignedToId: targetAssigneeId,
      assignedToName: targetAssigneeName,
      assignedToRole: targetAssigneeRole,
      status: 'Converted to Login',
      remarks: `${l.remarks ? l.remarks + ' | ' : ''}Customer ID: ${custId} (Bank Login with ${loginData.bankName})`
    } : l));

    recordLifecycleEvent({
      mobile: lead.mobile,
      customerId: custId,
      leadId: lead.id,
      loginId: createdLogin?.id || custId,
      customerName: lead.customerName,
      stage: 'Bank Login',
      action: `Status Changed to Login (${loginData.bankName})`,
      fromStatus: lead.status || 'Lead',
      toStatus: 'Converted to Login',
      actorId: currentUser?.id || 'EMP004',
      actorName: currentUser?.name || 'Ananya Subramanian',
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
  const collectAssignedLeadDocument = (leadId, doc) => {
    const existingLead = leads.find(l => l.id === leadId);
    if (!existingLead) return;

    const todayStr = new Date().toISOString().split('T')[0];
    const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const newDocItem = {
      id: `DOC-${Date.now().toString().slice(-4)}`,
      category: doc.category || 'KYC 1',
      name: doc.name || 'document_upload.pdf',
      size: doc.size || '1.2 MB',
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
          documents: [...(c.documents || []), newDocItem],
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

    showToast(`Document "${newDocItem.name}" uploaded & synced to Lead`, 'success');
  };

  const markAssignedDocsCompleted = (leadId, note = '', nextStatus = 'Documents Collected') => {
    const existingLead = leads.find(l => l.id === leadId);
    if (!existingLead) return;

    const todayStr = new Date().toISOString().split('T')[0];
    const timeStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const resolvedStatus = nextStatus || 'Documents Collected';

    setLeads(prev => prev.map(l => l.id === leadId ? {
      ...l,
      docCollectionStatus: resolvedStatus,
      docCollectedBy: currentUser?.name || 'Staff',
      docCollectedById: currentUser?.id || '',
      docCollectedAt: todayStr,
      docCollectionCompletionNote: note || l.docCollectionCompletionNote || ''
    } : l));

    const cleanMob = getClean10Digits(existingLead.mobile);
    setCustomers(prev => prev.map(c => {
      const matches =
        (existingLead.sourceCustomerId && c.id === existingLead.sourceCustomerId) ||
        (existingLead.customerId && (c.id === existingLead.customerId || c.customerId === existingLead.customerId)) ||
        (cleanMob && getClean10Digits(c.mobile) === cleanMob);
      return matches ? {
        ...c,
        docCollectionStatus: resolvedStatus,
        docCollectedBy: currentUser?.name || 'Staff',
        docCollectedAt: todayStr,
        docCollectionCompletionNote: note || c.docCollectionCompletionNote || ''
      } : c;
    }));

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
      actorId: currentUser?.id || '',
      actorName: currentUser?.name || 'Staff',
      actorRole: currentUser?.role || '',
      details: note || `Marked as ${resolvedStatus}`
    });

    showToast(`Document collection response saved (${resolvedStatus})!`, 'success');
  };

  // Add 2-Day Update / Note (Req 4: remind every 2 days for do next or wt today update)
  const addLoginUpdate = (loginId, updateNote) => {
    const todayStr = new Date().toISOString().split('T')[0];
    const nextDate = addTwoDays(todayStr);
    const login = bankLogins.find(l => l.id === loginId || l.loginId === loginId);

    setBankLogins(prev => prev.map(l => {
      if (l.id === loginId || l.loginId === loginId) {
        const newUpdate = {
          id: `UPD-${Date.now().toString().slice(-4)}`,
          date: todayStr,
          note: updateNote,
          updatedBy: currentUser?.name || 'RM'
        };
        return {
          ...l,
          lastUpdateDate: todayStr,
          nextFollowUpDate: nextDate,
          updates: [newUpdate, ...(l.updates || [])]
        };
      }
      return l;
    }));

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
        actorId: currentUser?.id || 'EMP004',
        actorName: currentUser?.name || 'RM',
        actorRole: currentUser?.role || 'RM',
        bankName: login.bankName,
        details: updateNote
      });
    }

    showToast(`Update saved! Next follow-up reminder scheduled for ${nextDate}`, 'success');
  };

  // Disburse Login (Req 5: convert to Disposement with bank name, loan amount, type of loan)
  const disburseLogin = (loginId, { bankName, loanAmount, loanType, interestRate = '', disbursementDate, remarks = '' }) => {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const login = bankLogins.find(l => l.id === loginId || l.loginId === loginId);
    if (!login) return;

    const resolvedInterestRate = (interestRate || login.interestRate || '').trim();
    const disburseData = {
      bankName: bankName || login.bankName,
      loanAmount: loanAmount || login.loanAmount,
      loanType: loanType || login.loanType,
      interestRate: resolvedInterestRate,
      disbursementDate: disbursementDate || todayStr,
      disbursedTime: timeStr,
      disbursedById: currentUser?.id || 'EMP004',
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

    setBankLogins(prev => prev.map(l => {
      if (l.id === loginId || l.loginId === loginId) {
        const disburseUpdate = {
          id: `UPD-${Date.now().toString().slice(-4)}`,
          date: todayStr,
          note: `Loan Disbursed: ${displayAmt} via ${disburseData.bankName} (${disburseData.loanType}${resolvedInterestRate ? ` @ ${resolvedInterestRate}` : ''})${remarks ? `. ${remarks}` : ''}`,
          updatedBy: currentUser?.name || 'RM'
        };
        return {
          ...l,
          status: 'Disbursed',
          interestRate: resolvedInterestRate || l.interestRate || '',
          lastUpdateDate: todayStr,
          disbursementDetails: disburseData,
          updates: [disburseUpdate, ...(l.updates || [])]
        };
      }
      return l;
    }));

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
      actorId: currentUser?.id || 'EMP004',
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
  };

  // Reject Login (Req 5: if reject enter remarks)
  const rejectLogin = (loginId, { remarks }) => {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const timeStr = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const login = bankLogins.find(l => l.id === loginId || l.loginId === loginId);

    setBankLogins(prev => prev.map(l => {
      if (l.id === loginId || l.loginId === loginId) {
        const rejectUpdate = {
          id: `UPD-${Date.now().toString().slice(-4)}`,
          date: todayStr,
          note: `File Rejected: ${remarks}`,
          updatedBy: currentUser?.name || 'RM'
        };
        return {
          ...l,
          status: 'Rejected',
          lastUpdateDate: todayStr,
          rejectionRemarks: remarks,
          rejectedById: currentUser?.id || 'EMP004',
          rejectedByName: currentUser?.name || 'RM',
          rejectedByRole: currentUser?.role || 'RM',
          rejectedDate: todayStr,
          rejectedTime: timeStr,
          updates: [rejectUpdate, ...(l.updates || [])]
        };
      }
      return l;
    }));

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
        actorId: currentUser?.id || 'EMP004',
        actorName: currentUser?.name || 'RM',
        actorRole: currentUser?.role || 'RM',
        bankName: login.bankName,
        loanAmount: login.loanAmount,
        reason: remarks,
        details: `Rejection Reason: ${remarks}`
      });
    }

    showToast(`Login #${loginId} marked as Rejected. Remarks logged.`, 'info');
  };

  const deleteBankLogin = (loginId) => {
    if (!checkCanEditOrDelete('delete bank login records')) return;
    setBankLogins(prev => prev.filter(b => b.id !== loginId && b.loginId !== loginId));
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
        isLockedByOther
      }}
    >
      {children}
    </CRMContext.Provider>
  );
};

export const useCRM = () => useContext(CRMContext);
