import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { Pagination } from '../components/common/Pagination';
import { FadeArc } from '../components/common/FadeArc';
import { NumberLifecycleModal } from '../components/common/NumberLifecycleModal';
import {
  FileCheck,
  Building2,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Plus,
  Search,
  Filter,
  IndianRupee,
  User,
  History,
  Eye,
  X,
  ShieldCheck,
  ChevronRight,
  TrendingUp,
  AlertCircle,
  FileSpreadsheet,
  Check,
  Edit3,
  Trash2,
  RefreshCw
} from 'lucide-react';
import { formatCurrency, formatDate, formatDateDDMMYYYY, formatMobileNumber, matchesMobileSearch, getISTDateISO, sanitizeMobileInput, isValidIndianMobile, isValidPersonOrEntityName, isValidAlphaPlace, isValidInterestRate, hasAlphanumericChar } from '../utils/formatters';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

const clean10MobileKey = (val) => String(val || '').replace(/\D/g, '').slice(-10);

const groupLoginsByCustomer = (logins = []) => {
  const map = new Map();

  logins.forEach(login => {
    const custKey = clean10MobileKey(login.mobile) || login.customerId || login.id;
    if (!map.has(custKey)) {
      map.set(custKey, {
        key: custKey,
        customerId: login.customerId || login.id,
        customerName: login.customerName,
        mobile: login.mobile,
        business: login.business,
        city: login.city,
        dob: login.dob,
        assignedRMId: login.assignedRMId,
        assignedRMName: login.assignedRMName,
        logins: []
      });
    }
    map.get(custKey).logins.push(login);
  });

  map.forEach(group => {
    group.logins.sort((a, b) => {
      const numA = typeof a.fileNumber === 'number' ? a.fileNumber : 9999;
      const numB = typeof b.fileNumber === 'number' ? b.fileNumber : 9999;
      if (numA !== numB) return numA - numB;
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      if (timeA && timeB && timeA !== timeB) return timeA - timeB;
      if (a.loginDate && b.loginDate && a.loginDate !== b.loginDate) {
        return a.loginDate.localeCompare(b.loginDate);
      }
      return 0;
    });
  });

  return Array.from(map.values());
};

export const BankLoginPage = () => {
  const location = useLocation();
  const { bankLogins, addBankLogin, addLoginUpdate, disburseLogin, rejectLogin, deleteBankLogin, customers, activities = [], leads = [], employees = [], refreshMenuData } = useCRM();
  const { currentUser, showToast, canEditOrDelete } = useAuth();

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [bankFilter, setBankFilter] = useState('All');
  const [executiveFilter, setExecutiveFilter] = useState('All');
  const [onlyDueReminders, setOnlyDueReminders] = useState(false);
  // 2-Day Routine Tab: 'due' | 'in_progress' | 'disbursed' | 'rejected' | 'all'
  // Default is 'all' (All Records)
  const [routineTab, setRoutineTab] = useState('all');
  const [dateRangeType, setDateRangeType] = useState('all'); // 'all' | 'today' | 'week' | 'month' | 'custom'
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Automatically apply incoming filter state from Dashboard navigation
  useEffect(() => {
    if (location.state) {
      if (location.state.routineTab !== undefined) {
        setRoutineTab(location.state.routineTab);
      }
      if (location.state.statusFilter !== undefined) {
        setStatusFilter(location.state.statusFilter);
      }
      if (location.state.dateRangeType !== undefined) {
        setDateRangeType(location.state.dateRangeType);
      }
      if (location.state.customStartDate !== undefined) {
        setCustomStartDate(location.state.customStartDate);
      }
      if (location.state.customEndDate !== undefined) {
        setCustomEndDate(location.state.customEndDate);
      }
      if (location.state.executiveFilter !== undefined) {
        setExecutiveFilter(location.state.executiveFilter);
      }
      if (location.state.leadId !== undefined) {
        setSourceLeadId(location.state.leadId || '');
      }
      if (location.state.mobile) {
        const digits = clean10Digits(location.state.mobile);
        if (digits.length === 10) {
          setIsAddModalOpen(true);
          setCustomerMobile(digits);
          handleCheckDetails(digits);
        }
      }
    }
  }, [location.state]);

  // Server-side Pagination (15 customer groups per page, calls API on page change)
  const [isRefreshing, setIsRefreshing] = useState(false);
  const {
    rows: paginatedCustomerRecords,
    totalItems: serverTotalCustomerRecords,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    loading,
    reload
  } = useServerPagination(api.bankLogins.getAll, {
    pageSize: 15,
    params: {
      grouped: '1',
      routineTab,
      onlyDueReminders: onlyDueReminders ? '1' : undefined,
      executiveFilter: executiveFilter !== 'All' ? executiveFilter : undefined,
      status: statusFilter !== 'All' ? statusFilter : undefined,
      bank: bankFilter !== 'All' ? bankFilter : undefined,
      dateFilter: dateRangeType !== 'all' ? (dateRangeType === 'week' ? '7days' : dateRangeType) : undefined,
      startDate: dateRangeType === 'custom' && customStartDate ? customStartDate : undefined,
      endDate: dateRangeType === 'custom' && customEndDate ? customEndDate : undefined,
      search: searchTerm.trim() || undefined
    },
    syncKey: `${currentUser?.id || ''}:${bankLogins.length}`,
    domains: ['bankLogins', 'customers'],
    transform: groupLoginsByCustomer
  });

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [updatingLogin, setUpdatingLogin] = useState(null);
  const [disbursingLogin, setDisbursingLogin] = useState(null);
  const [rejectingLogin, setRejectingLogin] = useState(null);
  const [viewHistoryLogin, setViewHistoryLogin] = useState(null);
  const [trackingLogin, setTrackingLogin] = useState(null);

  // Add Form State
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [sourceCustomerId, setSourceCustomerId] = useState('');
  const [sourceLeadId, setSourceLeadId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerDob, setCustomerDob] = useState('');
  const [customerDobText, setCustomerDobText] = useState('');
  const dobPickerRef = useRef(null);
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerBusiness, setCustomerBusiness] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankId, setBankId] = useState('');
  const [loanType, setLoanType] = useState('Personal Loan');
  const [customLoanType, setCustomLoanType] = useState('');
  const [loanAmount, setLoanAmount] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [loginDate, setLoginDate] = useState(() => getISTDateISO());
  const [initialNotes, setInitialNotes] = useState('');
  const [showNumberSuggestions, setShowNumberSuggestions] = useState(false);
  const [isNumberConfirmed, setIsNumberConfirmed] = useState(false);
  const [remoteLookupResult, setRemoteLookupResult] = useState(null);
  const [isCheckingLookup, setIsCheckingLookup] = useState(false);
  const [profileLocks, setProfileLocks] = useState({
    name: false,
    dob: false,
    business: false,
    city: false,
    address: false
  });

  // Update Note State
  const [todayUpdateNote, setTodayUpdateNote] = useState('');

  // Disbursement Modal State (Req 5: bank name, loan amount, type of loan and click ok)
  const [disburseBankName, setDisburseBankName] = useState('');
  const [disburseLoanAmount, setDisburseLoanAmount] = useState('');
  const [disburseLoanType, setDisburseLoanType] = useState('');
  const [disburseInterestRate, setDisburseInterestRate] = useState('');
  const [disburseDate, setDisburseDate] = useState(() => getISTDateISO());
  const [disburseRemarks, setDisburseRemarks] = useState('');

  // Rejection Modal State (Req 5: if reject enter remarks)
  const [rejectionRemarks, setRejectionRemarks] = useState('');

  const clean10Digits = (num) => String(num || '').replace(/\D/g, '').slice(-10);
  const enteredDigits = String(customerMobile || '').replace(/\D/g, '');
  const entered10 = enteredDigits.length >= 10 ? enteredDigits.slice(-10) : '';

  const isAdminOrManager = ['admin', 'manager', 'managing director', 'ops', 'operations'].includes(
    String(currentUser?.role || '').toLowerCase().trim()
  );

  // Base accessible bank logins strictly scoped by user & role
  // Non-admin roles (RM, Sales Manager, Ops, etc.) ONLY see files assigned to or created/submitted by them.
  const scopedBankLogins = useMemo(() => {
    if (!currentUser) return [];

    if (isAdminOrManager) {
      if (executiveFilter && executiveFilter !== 'All') {
        return bankLogins.filter(b =>
          b.assignedRMId === executiveFilter ||
          b.assignedRMName === executiveFilter ||
          b.createdBy === executiveFilter ||
          b.submittedBy === executiveFilter
        );
      }
      return bankLogins;
    }

    // For RM, Sales Manager, and all other non-admin roles:
    return bankLogins.filter(b => {
      const matchId = (
        (b.assignedRMId && b.assignedRMId === currentUser.id) ||
        (b.createdBy && b.createdBy === currentUser.id) ||
        (b.submittedBy && b.submittedBy === currentUser.id)
      );
      const matchName = (
        currentUser.name && (
          (b.assignedRMName && b.assignedRMName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()) ||
          (b.createdByName && b.createdByName.trim().toLowerCase() === currentUser.name.trim().toLowerCase()) ||
          (b.submittedByName && b.submittedByName.trim().toLowerCase() === currentUser.name.trim().toLowerCase())
        )
      );
      return matchId || matchName;
    });
  }, [bankLogins, currentUser, isAdminOrManager, executiveFilter]);

  // Count of bank logins per customer mobile
  const customerLoginsCountMap = useMemo(() => {
    const map = {};
    scopedBankLogins.forEach(b => {
      const d = clean10Digits(b.mobile);
      if (d) {
        map[d] = (map[d] || 0) + 1;
      }
    });
    return map;
  }, [scopedBankLogins]);

  // All bank logins for customer currently viewed in Modal 5 (Eye icon)
  const viewCustomerAllLogins = useMemo(() => {
    if (!viewHistoryLogin?.mobile) return [];
    const d = clean10Digits(viewHistoryLogin.mobile);
    return scopedBankLogins.filter(b => clean10Digits(b.mobile) === d);
  }, [viewHistoryLogin, scopedBankLogins]);

  // Handler: Open Add Bank Login modal pre-filled for an existing customer
  const handleOpenAddModalForCustomer = (cust) => {
    if (!cust) return;
    setBankName('');
    setBankId('');
    setLoanType('Personal Loan');
    setCustomLoanType('');
    setLoanAmount('');
    setInterestRate('');
    setInitialNotes('');
    setShowNumberSuggestions(false);

    const digits = clean10Digits(cust.mobile);
    const formatted = digits.length === 10 ? `+91 ${digits}` : formatMobileNumber(cust.mobile || '');
    setCustomerMobile(formatted);
    setSelectedCustomerId(cust.customerId || cust.id || '');
    setSourceCustomerId(cust.sourceCustomerId || cust.id || '');
    const cName = cust.customerName || cust.name || '';
    setCustomerName(cName === 'Unknown / Lead' ? '' : cName);
    const normalizedCustDob = applyDobIso(cust.dob || cust.dateOfBirth || '');
    setCustomerBusiness(cust.business || '');
    setCustomerCity(cust.city || '');
    setCustomerAddress(cust.address || '');

    const custOwner = cust.createdBy || cust.assignedRMId || cust.submittedBy;
    const isOtherOwner = Boolean(currentUser?.id && custOwner && custOwner !== currentUser.id);
    setProfileLocks({
      name: isOtherOwner && Boolean(cName && cName !== 'Unknown / Lead'),
      dob: isOtherOwner && Boolean(normalizedCustDob),
      business: isOtherOwner && Boolean(cust.business),
      city: isOtherOwner && Boolean(cust.city),
      address: isOtherOwner && Boolean(cust.address)
    });

    setViewHistoryLogin(null);
    setRemoteLookupResult(null);
    setIsNumberConfirmed(true);
    setIsAddModalOpen(true);
  };

  // Matching suggestions as user types mobile number
  const matchingPhoneRecords = useMemo(() => {
    if (!enteredDigits || enteredDigits.length < 3) return [];
    const seen = new Set();
    const results = [];
    customers.forEach(c => {
      const d = clean10Digits(c.mobile);
      if (d && d.includes(enteredDigits) && !seen.has(d)) {
        seen.add(d);
        const isOpenShared = c.callingStatus === 'Not Attend' || c.callingStatus === 'No Need';
        const followerId = isOpenShared ? '' : (c.assignedTo || c.actionedBy);
        const lCount = customerLoginsCountMap[d] || 0;
        const isConflict = !c.isCustomer && lCount === 0 && Boolean(followerId && currentUser?.id && followerId !== currentUser.id);
        results.push({
          id: c.id,
          customerId: c.isCustomer ? (c.customerId || c.id) : '',
          name: isConflict ? 'Confidential (Other User)' : (c.name || 'Unknown / Lead'),
          mobile: c.mobile,
          business: isConflict ? '—' : (c.business || ''),
          city: isConflict ? '—' : (c.city || ''),
          isConflict,
          loginCount: lCount
        });
      }
    });

    bankLogins.forEach(b => {
      const d = clean10Digits(b.mobile);
      if (d && d.includes(enteredDigits) && !seen.has(d)) {
        seen.add(d);
        const lCount = customerLoginsCountMap[d] || 1;
        const isConflict = false;
        results.push({
          id: b.id,
          customerId: b.customerId || '',
          name: isConflict ? 'Confidential (Other User)' : (b.customerName || 'Customer'),
          mobile: b.mobile,
          business: isConflict ? '—' : (b.business || ''),
          city: isConflict ? '—' : (b.city || ''),
          isConflict,
          loginCount: lCount
        });
      }
    });
    return results.slice(0, 6);
  }, [enteredDigits, entered10, customers, bankLogins, currentUser, customerLoginsCountMap]);

  // Exact match lookup in Database (API lookup across all tables first, local fallback)
  const localLookupResult = useMemo(() => {
    if (entered10.length !== 10) return null;

    const matchedCustomer = customers.find(
      c => clean10Digits(c.mobile) === entered10 || clean10Digits(c.altMobile) === entered10
    );
    const matchedActivity = activities.find(a => clean10Digits(a.mobile) === entered10);
    const matchedLead = leads.find(
      l => clean10Digits(l.mobile) === entered10 || clean10Digits(l.altMobile) === entered10
    );
    const matchedLogins = bankLogins.filter(b => clean10Digits(b.mobile) === entered10);

    const foundInDb = Boolean(matchedCustomer || matchedActivity || matchedLead || matchedLogins.length > 0);

    // Build conflict/processing alerts
    const alerts = [];
    if (matchedLogins.length > 0) {
      alerts.push({
        type: 'existing-logins',
        severity: 'info',
        count: matchedLogins.length,
        logins: matchedLogins,
        message: `Customer already has ${matchedLogins.length} Bank Login${matchedLogins.length > 1 ? 's' : ''} on file: ${matchedLogins.map(l => `${l.bankName} (${l.status}${l.assignedRMName ? ` • ${l.assignedRMName}` : ''})`).join(', ')}. You can add an additional bank login below.`
      });
    }

    const hasExistingCustomerLogin = matchedLogins.length > 0 || Boolean(matchedCustomer?.isCustomer);
    const isTransferredToCurrentUser = Boolean(
      currentUser?.id &&
      matchedLead?.assignmentType === 'transfer_case' &&
      matchedLead?.assignedToId === currentUser.id
    );

    const isOpenSharedFollow =
      matchedCustomer?.callingStatus === 'Not Attend' ||
      matchedCustomer?.callingStatus === 'No Need';
    const followerId = isOpenSharedFollow ? '' : (matchedCustomer?.assignedTo || matchedCustomer?.actionedBy);
    const followerName = matchedCustomer?.assignedName || matchedCustomer?.actionedByName;
    if (!hasExistingCustomerLogin && !isTransferredToCurrentUser && followerId && currentUser?.id && followerId !== currentUser.id) {
      alerts.push({
        type: 'follow',
        severity: 'danger',
        message: `Alert: Another user (${followerName || followerId}) is following this customer (Status: ${matchedCustomer.callingStatus || 'Active'}${matchedCustomer.reminderDate ? `, Follow-up: ${formatDate(matchedCustomer.reminderDate)}` : ''}).`
      });
    } else if (!hasExistingCustomerLogin && !isTransferredToCurrentUser && matchedLead && matchedLead.assignedToId && currentUser?.id && matchedLead.assignedToId !== currentUser.id) {
      alerts.push({
        type: 'follow',
        severity: 'danger',
        message: `Alert: Another user (${matchedLead.assignedToName || matchedLead.assignedToId}) is following this customer in Leads (${matchedLead.status}).`
      });
    }

    return {
      foundInDb,
      matchedCustomer,
      matchedActivity,
      matchedLead,
      matchedLogins,
      alerts
    };
  }, [entered10, customers, activities, leads, bankLogins, currentUser]);

  const lookupResult = remoteLookupResult || localLookupResult;

  const handleCheckDetails = async (mobileOverride = null) => {
    const digits = mobileOverride ? clean10Digits(mobileOverride) : entered10;
    if (digits.length !== 10) return;

    setShowNumberSuggestions(false);
    setIsCheckingLookup(true);
    try {
      const res = await api.customers.lookupMobile(digits);
      if (res && res.success) {
        setRemoteLookupResult({
          foundInDb: Boolean(res.foundInDb),
          matchedCustomer: res.matchedCustomer || null,
          matchedLead: res.matchedLead || null,
          matchedLogins: Array.isArray(res.matchedLogins) ? res.matchedLogins : [],
          alerts: Array.isArray(res.alerts) ? res.alerts : []
        });
      }
    } catch (err) {
      console.warn('[BankLogin] Mobile lookup API failed, using local fallback:', err.message);
      setRemoteLookupResult(null);
    } finally {
      setIsCheckingLookup(false);
      setIsNumberConfirmed(true);
    }
  };

  const hasConflict = Boolean(lookupResult?.alerts?.some(a => a.severity === 'danger'));
  const isExistingCustomer = Boolean(lookupResult?.foundInDb || selectedCustomerId || lookupResult?.matchedCustomer);

  const hasMeaningfulValue = (val, disallowed = []) => {
    const clean = String(val ?? '').trim();
    if (!clean || clean === '—' || clean === '-') return false;
    return !disallowed.some(d => clean.toLowerCase() === d.toLowerCase());
  };

  const applyDobIso = (rawDob) => {
    let iso = String(rawDob || '').trim();
    if (iso && /^\d{2}[/-]\d{2}[/-]\d{4}$/.test(iso)) {
      const [dd, mm, yyyy] = iso.split(/[/-]/);
      iso = `${yyyy}-${mm}-${dd}`;
    }
    setCustomerDob(iso);
    setCustomerDobText(iso ? formatDateDDMMYYYY(iso) : '');
    return iso;
  };

  const handleDobTextChange = (rawValue) => {
    const digits = String(rawValue || '').replace(/\D/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}-${digits.slice(2)}`;
    } else if (digits.length === 2 && String(rawValue).endsWith('-')) {
      formatted = `${digits}-`;
    }
    if (digits.length === 4 && String(rawValue).endsWith('-')) {
      formatted = `${digits.slice(0, 2)}-${digits.slice(2)}-`;
    }
    setCustomerDobText(formatted);

    if (digits.length === 8) {
      const dd = Number(digits.slice(0, 2));
      const mm = Number(digits.slice(2, 4));
      const yyyy = Number(digits.slice(4, 8));
      const dt = new Date(yyyy, mm - 1, dd);
      if (
        yyyy >= 1900 &&
        dt.getFullYear() === yyyy &&
        dt.getMonth() === mm - 1 &&
        dt.getDate() === dd
      ) {
        setCustomerDob(
          `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
        );
        return;
      }
    }
    setCustomerDob('');
  };

  const clearCustomerProfileFields = () => {
    setSelectedCustomerId('');
    setSourceCustomerId('');
    setSourceLeadId('');
    setCustomerName('');
    applyDobIso('');
    setCustomerBusiness('');
    setCustomerCity('');
    setCustomerAddress('');
    setProfileLocks({ name: false, dob: false, business: false, city: false, address: false });
  };

  // Auto-fill details when user confirms a 10-digit number (keep missing fields editable)
  useEffect(() => {
    if (!isAddModalOpen || !isNumberConfirmed || !lookupResult) return;
    if (hasConflict) {
      clearCustomerProfileFields();
      return;
    }

    if (lookupResult.foundInDb) {
      if (lookupResult.matchedCustomer?.isCustomer) {
        setSelectedCustomerId(lookupResult.matchedCustomer.customerId || lookupResult.matchedCustomer.id);
        setSourceCustomerId(lookupResult.matchedCustomer.id);
      } else if (lookupResult.matchedCustomer) {
        setSelectedCustomerId('');
        setSourceCustomerId(lookupResult.matchedCustomer.id);
      } else if (lookupResult.matchedLogins?.[0]) {
        setSelectedCustomerId(lookupResult.matchedLogins[0].customerId || lookupResult.matchedLogins[0].id || '');
        setSourceCustomerId(lookupResult.matchedLogins[0].sourceCustomerId || lookupResult.matchedLogins[0].id || '');
      } else {
        setSelectedCustomerId('');
        setSourceCustomerId('');
      }

      const pickFirst = (candidates, disallowed = []) => {
        for (const c of candidates) {
          if (hasMeaningfulValue(c, disallowed)) return String(c).trim();
        }
        return '';
      };

      const fetchedName = pickFirst(
        [
          lookupResult.matchedCustomer?.name,
          lookupResult.matchedLead?.customerName,
          lookupResult.matchedLogins?.[0]?.customerName,
          lookupResult.matchedActivity?.customerName
        ],
        ['Unknown / Lead']
      );
      const fetchedDob = pickFirst([
        lookupResult.matchedCustomer?.dob,
        lookupResult.matchedCustomer?.dateOfBirth,
        lookupResult.matchedLogins?.[0]?.dob,
        lookupResult.matchedLead?.dob
      ]);
      const fetchedBusiness = pickFirst([
        lookupResult.matchedCustomer?.business,
        lookupResult.matchedLead?.business,
        lookupResult.matchedActivity?.business,
        lookupResult.matchedLogins?.[0]?.business
      ]);
      const fetchedCity = pickFirst([
        lookupResult.matchedCustomer?.city,
        lookupResult.matchedCustomer?.location,
        lookupResult.matchedLead?.city,
        lookupResult.matchedActivity?.city,
        lookupResult.matchedActivity?.location,
        lookupResult.matchedLogins?.[0]?.city
      ]);
      const fetchedAddress = pickFirst([
        lookupResult.matchedCustomer?.address,
        lookupResult.matchedLogins?.[0]?.address
      ]);

      setCustomerName(fetchedName);
      // Normalize DD-MM-YYYY or DD/MM/YYYY to YYYY-MM-DD for storage & date picker while displaying DD-MM-YYYY
      const normalizedDob = applyDobIso(fetchedDob);
      setCustomerBusiness(fetchedBusiness);
      setCustomerCity(fetchedCity);
      setCustomerAddress(fetchedAddress);
      // Once Customer Profile Details are created, another user cannot edit existing profile fields
      const firstLoginOwner = lookupResult.matchedLogins?.[0]?.createdBy || lookupResult.matchedLogins?.[0]?.assignedRMId;
      const custOwner = lookupResult.matchedCustomer?.submittedBy;
      const isOtherUserProfile = Boolean(
        (lookupResult.matchedLogins?.length > 0 || lookupResult.matchedCustomer?.isCustomer) &&
        currentUser?.id &&
        ((firstLoginOwner && firstLoginOwner !== currentUser.id) || (custOwner && custOwner !== currentUser.id))
      );
      setProfileLocks({
        name: isOtherUserProfile && Boolean(fetchedName),
        dob: isOtherUserProfile && Boolean(normalizedDob),
        business: isOtherUserProfile && Boolean(fetchedBusiness),
        city: isOtherUserProfile && Boolean(fetchedCity),
        address: isOtherUserProfile && Boolean(fetchedAddress)
      });
    } else {
      clearCustomerProfileFields();
    }
  }, [isAddModalOpen, isNumberConfirmed, entered10, lookupResult?.foundInDb, hasConflict, remoteLookupResult]);

  // Handle selecting a number from suggestions
  const handleSelectSuggestedRecord = (rec) => {
    setCustomerMobile(formatMobileNumber(rec.mobile));
    setRemoteLookupResult(null);
    handleCheckDetails(rec.mobile);
  };

  // Helper: Format customer ID starting with 1 (supports 1,00,000+ IDs without collisions)
  const formatDisplayCustomerId = (id) => {
    if (!id) return 'RA-CUST-1';
    const str = String(id).trim();
    const match = str.match(/^RA-CUST-(\d+)$/i);
    if (match) {
      return `RA-CUST-${parseInt(match[1], 10)}`;
    }
    return str;
  };

  // Helper: display loan amount gracefully whether string or number
  const renderLoanAmount = (val) => {
    if (val === undefined || val === null || val === '') return '-';
    if (typeof val === 'number') return formatCurrency(val);
    const clean = String(val).trim();
    if (!clean) return '-';
    const numClean = clean.replace(/,/g, '');
    if (/^\d+(\.\d+)?$/.test(numClean)) {
      return formatCurrency(Number(numClean));
    }
    return clean.startsWith('₹') ? clean : `₹ ${clean}`;
  };

  const todayStr = getISTDateISO();

  // Helper: check if a login is due for 2-day update (date-only YYYY-MM-DD comparison matching bankLoginController.js)
  // Rule: If no action of disburse or reject, every 2 days only show, or else don't show
  const is2DayUpdateDue = (login) => {
    // If action of disburse or reject was taken -> do not show in 2-day routine
    if (login.status === 'Disbursed' || login.status === 'Rejected') return false;
    if (login.status !== 'In Progress') return false;

    const toIsoDateOnly = (val) => {
      if (!val) return '';
      const s = String(val).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
      if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      const parsed = new Date(s);
      return Number.isNaN(parsed.getTime()) ? '' : getISTDateISO(parsed.getTime());
    };

    const nextIso = toIsoDateOnly(login.nextFollowUpDate);
    if (!nextIso) {
      const refDate = login.lastUpdateDate || login.loginDate || login.createdAt;
      const refIso = toIsoDateOnly(refDate);
      if (!refIso) return true;
      const diffMs = new Date(todayStr) - new Date(refIso);
      const diffDays = diffMs / (1000 * 60 * 60 * 24);
      return diffDays >= 2;
    }
    return nextIso <= todayStr;
  };

  // Filtered dataset
  const filteredLogins = useMemo(() => {
    return scopedBankLogins.filter(item => {
      // 2-Day Routine Tab Filter
      // Rule: "if no action of distrub or reject every 2 days only show or else dont show"
      if (routineTab === 'due') {
        if (!is2DayUpdateDue(item)) return false;
      } else if (routineTab === 'in_progress') {
        if (item.status !== 'In Progress') return false;
      } else if (routineTab === 'disbursed') {
        if (item.status !== 'Disbursed') return false;
      } else if (routineTab === 'rejected') {
        if (item.status !== 'Rejected') return false;
      }

      // Legacy toggle fallback
      if (onlyDueReminders && !is2DayUpdateDue(item)) {
        return false;
      }

      // Status
      if (statusFilter !== 'All' && item.status !== statusFilter) {
        return false;
      }

      // Bank
      if (bankFilter !== 'All' && item.bankName !== bankFilter) {
        return false;
      }

      // Date Range Filter (on loginDate)
      if (dateRangeType === 'today') {
        if (item.loginDate !== todayStr) return false;
      } else if (dateRangeType === 'week') {
        const sevenDaysAgoStr = getISTDateISO(Date.now() - 7 * 86400000);
        if (item.loginDate < sevenDaysAgoStr || item.loginDate > todayStr) return false;
      } else if (dateRangeType === 'month') {
        const currentMonthPrefix = todayStr.slice(0, 7);
        if (!item.loginDate?.startsWith(currentMonthPrefix)) return false;
      } else if (dateRangeType === 'custom') {
        if (customStartDate && item.loginDate < customStartDate) return false;
        if (customEndDate && item.loginDate > customEndDate) return false;
      }

      // Search
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const mName = item.customerName?.toLowerCase().includes(q);
        const mMobile = matchesMobileSearch(item.mobile, searchTerm);
        const mBiz = item.business?.toLowerCase().includes(q);
        const mBank = item.bankName?.toLowerCase().includes(q);
        const mBankId = item.bankId?.toLowerCase().includes(q);
        const mLoan = item.loanType?.toLowerCase().includes(q);
        const mId = item.id?.toLowerCase().includes(q);
        if (!mName && !mMobile && !mBiz && !mBank && !mBankId && !mLoan && !mId) return false;
      }

      return true;
    });
  }, [scopedBankLogins, routineTab, onlyDueReminders, statusFilter, bankFilter, dateRangeType, customStartDate, customEndDate, searchTerm, todayStr]);

  // Distinct banks list for filter
  const distinctBanks = useMemo(() => {
    const set = new Set();
    scopedBankLogins.forEach(b => {
      if (b.bankName) set.add(b.bankName);
    });
    return Array.from(set);
  }, [scopedBankLogins]);

  // Aggregate Metrics (strictly scoped to logged-in user / role)
  const totalLoginsCount = scopedBankLogins.length;
  const inProgressCount = scopedBankLogins.filter(b => b.status === 'In Progress').length;
  const updatesDueCount = scopedBankLogins.filter(is2DayUpdateDue).length;
  const disbursedLogins = scopedBankLogins.filter(b => b.status === 'Disbursed');
  const disbursedVolume = disbursedLogins.reduce((sum, b) => {
    const raw = b.disbursementDetails?.loanAmount ?? b.loanAmount ?? 0;
    const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d.-]/g, ''));
    return sum + (Number.isFinite(num) && num > 0 ? num : 0);
  }, 0);
  const compactDisbursedVolume = disbursedVolume >= 10000000
    ? `₹${(disbursedVolume / 10000000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} Cr`
    : disbursedVolume >= 100000
    ? `₹${(disbursedVolume / 100000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} L`
    : formatCurrency(disbursedVolume);
  const rejectedCount = scopedBankLogins.filter(b => b.status === 'Rejected').length;

  // Group bank logins by customer so that an existing customer is ONE single record in the table
  const groupedCustomerLogins = useMemo(() => groupLoginsByCustomer(filteredLogins), [filteredLogins]);

  // Add Login Handler
  const handleCreateLogin = (e) => {
    e.preventDefault();
    const todayIso = getISTDateISO();
    if (!isValidIndianMobile(customerMobile)) {
      showToast('Please enter a valid 10-digit Indian mobile number (starting with 6-9)', 'error');
      return;
    }
    if (!customerName.trim() || !isValidPersonOrEntityName(customerName)) {
      showToast('Please enter a valid Customer Name (must start with a letter)', 'error');
      return;
    }
    if (!profileLocks.dob && customerDobText.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(customerDob)) {
      showToast('Please enter a valid Date of Birth in DD-MM-YYYY format', 'error');
      return;
    }
    if (!String(customerDob || '').trim()) {
      showToast('Date of Birth is mandatory', 'error');
      return;
    }
    if (customerDob > todayIso) {
      showToast('Date of Birth cannot be in the future', 'error');
      return;
    }
    if (!String(customerBusiness || '').trim() || !isValidPersonOrEntityName(customerBusiness)) {
      showToast('Please enter a valid Business / Enterprise name (must start with a letter)', 'error');
      return;
    }
    if (!String(customerCity || '').trim() || !isValidAlphaPlace(customerCity)) {
      showToast('Please enter a valid Location / City (letters only)', 'error');
      return;
    }
    if (!String(customerAddress || '').trim() || !hasAlphanumericChar(customerAddress)) {
      showToast('Please enter a valid Address', 'error');
      return;
    }
    if (!String(bankName || '').trim() || !isValidPersonOrEntityName(bankName)) {
      showToast('Please enter a valid Bank Name (must start with a letter)', 'error');
      return;
    }
    if (!String(bankId || '').trim() || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(bankId.trim())) {
      showToast('Please enter a valid Bank ID', 'error');
      return;
    }
    if (interestRate.trim() && !isValidInterestRate(interestRate)) {
      showToast('Interest Rate must be between 0.01% and 100%', 'error');
      return;
    }

    if (hasConflict) {
      showToast('Cannot create bank login: This customer is currently being followed or processed by another user.', 'error');
      return;
    }

    if (lookupResult?.alerts?.length > 0) {
      const warningAlerts = lookupResult.alerts.filter(a => a.severity === 'warning');
      if (warningAlerts.length > 0) {
        const alertMsgs = warningAlerts.map(a => a.message).join('\n');
        const proceed = window.confirm(`${alertMsgs}\n\nDo you still want to proceed with registering this Bank Login?`);
        if (!proceed) return;
      }
    }

    const finalLoanType = loanType === 'Other' ? customLoanType.trim() : loanType;
    if (!finalLoanType) {
      showToast('Please enter the Loan Type', 'error');
      return;
    }

    const cleanLoanAmt = String(loanAmount || '').replace(/\D/g, '').replace(/^0+/, '');
    const parsedLoanAmt = Number(cleanLoanAmt);
    if (!cleanLoanAmt || !Number.isFinite(parsedLoanAmt) || parsedLoanAmt <= 0 || cleanLoanAmt.length > 12) {
      showToast('Please enter a valid positive Loan Amount (max 12 digits)', 'error');
      return;
    }

    const digits = customerMobile.replace(/\D/g, '').slice(-10);
    const formattedMobile = `+91 ${digits}`;

    addBankLogin({
      customerId: selectedCustomerId,
      databaseId: sourceCustomerId && !String(sourceCustomerId).startsWith('RA-CUST-') ? sourceCustomerId : '',
      sourceCustomerId,
      leadId: sourceLeadId || lookupResult?.matchedLead?.id || '',
      customerName: customerName.trim() || 'New Loan Client',
      dob: customerDob,
      mobile: formattedMobile,
      business: customerBusiness.trim() || 'General Business',
      city: customerCity.trim(),
      address: customerAddress.trim(),
      bankName: bankName.trim(),
      bankId: bankId.trim(),
      interestRate: interestRate.trim(),
      loanType: finalLoanType,
      loanAmount: String(parsedLoanAmt),
      loginDate,
      notes: initialNotes.trim() || `Submitted file to ${bankName}`,
      assignedRMId: currentUser?.id || '',
      assignedRMName: currentUser?.name || '',
      assignedToRole: currentUser?.role || '',
      createdBy: currentUser?.id || '',
      createdByName: currentUser?.name || '',
      createdByRole: currentUser?.role || '',
      submittedBy: currentUser?.id || '',
      submittedByName: currentUser?.name || ''
    });

    // Reset
    setIsAddModalOpen(false);
    setSelectedCustomerId('');
    setSourceCustomerId('');
    setSourceLeadId('');
    setRemoteLookupResult(null);
    setIsNumberConfirmed(false);
    setCustomerName('');
    applyDobIso('');
    setCustomerMobile('');
    setCustomerBusiness('');
    setCustomerCity('');
    setCustomerAddress('');
    setBankName('');
    setBankId('');
    setLoanType('Personal Loan');
    setCustomLoanType('');
    setLoanAmount('');
    setInterestRate('');
    setInitialNotes('');
    setShowNumberSuggestions(false);
    setIsNumberConfirmed(false);
    setProfileLocks({ name: false, dob: false, business: false, city: false, address: false });
  };

  // 2-Day Update Handler
  const handleSaveUpdate = (e) => {
    e.preventDefault();
    if (!updatingLogin || !todayUpdateNote.trim()) {
      showToast('Please enter the current update/progress details from the bank', 'error');
      return;
    }

    addLoginUpdate(updatingLogin.id, todayUpdateNote.trim());
    setUpdatingLogin(null);
    setTodayUpdateNote('');
  };

  // Open Disbursement Modal
  const handleOpenDisburseModal = (login) => {
    setDisbursingLogin(login);
    setDisburseBankName(login.bankName || '');
    setDisburseLoanAmount(login.loanAmount || '');
    setDisburseLoanType(login.loanType || 'Personal Loan');
    setDisburseInterestRate(login.interestRate || '');
    setDisburseDate(getISTDateISO());
    setDisburseRemarks('');
  };

  // Confirm Disbursement (Req 5: bank name, loan amount, type of loan and click ok)
  const handleConfirmDisbursement = (e) => {
    e.preventDefault();
    if (!disbursingLogin) return;
    const cleanBank = disburseBankName.trim();
    const cleanAmt = String(disburseLoanAmount || '').replace(/\D/g, '').replace(/^0+/, '');
    const cleanLoanType = disburseLoanType.trim();
    const todayIso = getISTDateISO();

    if (!cleanBank || !cleanAmt || !cleanLoanType) {
      showToast('Please enter Bank Name, Disbursed Loan Amount, and Type of Loan', 'error');
      return;
    }
    if (!/^[A-Za-z\s]+$/.test(cleanBank)) {
      showToast('Disbursing Bank Name must contain letters only (no numbers or special characters)', 'error');
      return;
    }
    if (!Number.isFinite(Number(cleanAmt)) || Number(cleanAmt) <= 0 || cleanAmt.length > 12) {
      showToast('Disbursed Loan Amount must be a valid positive number (max 12 digits)', 'error');
      return;
    }
    if (!/^[A-Za-z\s()/-]+$/.test(cleanLoanType)) {
      showToast('Type of Loan must contain letters only (no numbers or special characters)', 'error');
      return;
    }
    if (disburseInterestRate.trim() && !isValidInterestRate(disburseInterestRate)) {
      showToast('Rate of Interest must be between 0.01% and 100%', 'error');
      return;
    }
    const loginIso = disbursingLogin.loginDate ? String(disbursingLogin.loginDate).slice(0, 10) : '';
    if (!disburseDate || disburseDate > todayIso) {
      showToast('Disbursement Date cannot be in the future', 'error');
      return;
    }
    if (loginIso && /^\d{4}-\d{2}-\d{2}$/.test(loginIso) && disburseDate < loginIso) {
      showToast('Disbursement Date cannot be earlier than Login Date', 'error');
      return;
    }

    disburseLogin(disbursingLogin.id, {
      bankName: cleanBank,
      loanAmount: cleanAmt,
      loanType: cleanLoanType,
      interestRate: disburseInterestRate.trim(),
      disbursementDate: disburseDate,
      remarks: disburseRemarks.trim()
    });

    setDisbursingLogin(null);
  };

  // Open Rejection Modal
  const handleOpenRejectModal = (login) => {
    setRejectingLogin(login);
    setRejectionRemarks('');
  };

  // Confirm Rejection (Req 5: if reject enter remarks)
  const handleConfirmRejection = (e) => {
    e.preventDefault();
    if (!rejectingLogin) return;
    if (!rejectionRemarks.trim()) {
      showToast('Please enter rejection remarks / reason', 'error');
      return;
    }

    rejectLogin(rejectingLogin.id, {
      remarks: rejectionRemarks.trim()
    });

    setRejectingLogin(null);
  };

  const handleDeleteBankLogin = (login) => {
    if (!canEditOrDelete) {
      showToast('Permission denied: Only Admin and Ops can delete bank login records.', 'error');
      return;
    }
    if (window.confirm(`Are you sure you want to delete bank login record #${login.loginId || login.id} (${login.customerName} - ${login.bankName})?`)) {
      deleteBankLogin(login.id);
    }
  };

  return (
    <div className="space-y-6">
      {/* Action Bar */}
      <div className="flex items-center justify-end gap-2.5">
        <button
          type="button"
          onClick={async () => {
            setIsRefreshing(true);
            try {
              await Promise.all([reload(), refreshMenuData?.('/bank-logins')]);
            } finally {
              setIsRefreshing(false);
            }
          }}
          disabled={isRefreshing || loading}
          className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-sm transition cursor-pointer disabled:opacity-60"
          title="Refresh bank logins"
        >
          {(isRefreshing || loading) ? (
            <FadeArc className="w-3.5 h-3.5 text-burgundy-800" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5 text-burgundy-800" />
          )}
          <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>

        <button
          onClick={() => {
            setCustomerMobile('');
            setSourceLeadId('');
            setRemoteLookupResult(null);
            clearCustomerProfileFields();
            setBankName('');
            setBankId('');
            setLoanType('Personal Loan');
            setLoanAmount('');
            setInterestRate('');
            setInitialNotes('');
            setShowNumberSuggestions(false);
            setIsNumberConfirmed(false);
            setIsAddModalOpen(true);
          }}
          className="flex items-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-600 px-4 py-2.5 text-xs font-bold text-amber-950 shadow-sm transition"
        >
          <Plus className="w-4 h-4" />
          <span>Add Bank Login</span>
        </button>
      </div>

      {/* KPI Cards (Interactive Filter Switchers) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div
          onClick={() => { setRoutineTab('all'); setStatusFilter('All'); }}
          className={`rounded-2xl border p-4 shadow-sm cursor-pointer transition hover:scale-[1.02] ${
            routineTab === 'all' ? 'border-slate-800 bg-slate-50 ring-2 ring-slate-400/40 shadow-md' : 'border-slate-200 bg-white'
          }`}
          title="Click to view all bank files"
        >
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Files Logged In</span>
          <span className="text-2xl font-black text-slate-900">{totalLoginsCount}</span>
          <span className="text-[10px] text-slate-500 block mt-1">Across partner banks</span>
        </div>

        <div
          onClick={() => { setRoutineTab('in_progress'); setStatusFilter('In Progress'); }}
          className={`rounded-2xl border p-4 shadow-sm cursor-pointer transition hover:scale-[1.02] ${
            routineTab === 'in_progress' ? 'border-blue-600 bg-blue-100/60 ring-2 ring-blue-500/40 shadow-md' : 'border-blue-200 bg-blue-50/60'
          }`}
          title="Click to view all in-progress files"
        >
          <span className="text-[10px] uppercase font-bold text-blue-800 block">In Bank Processing</span>
          <span className="text-2xl font-black text-blue-900">{inProgressCount}</span>
          <span className="text-[10px] text-blue-700 block mt-1">Active file appraisals</span>
        </div>

        {/* 2-Day Routine Reminder KPI */}
        <div
          onClick={() => { setRoutineTab('due'); setStatusFilter('All'); }}
          className={`rounded-2xl border p-4 shadow-sm cursor-pointer transition hover:scale-[1.02] ${
            routineTab === 'due'
              ? 'border-amber-500 bg-amber-100/80 ring-3 ring-amber-400/50 shadow-md'
              : updatesDueCount > 0
              ? 'border-amber-400 bg-amber-50/90 ring-2 ring-amber-400/20'
              : 'border-slate-200 bg-white'
          }`}
          title="Click to view files requiring action every 2 days"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase font-bold text-amber-900 block">2-Day Updates Due</span>
            {updatesDueCount > 0 && (
              <span className="flex h-2.5 w-2.5 rounded-full bg-amber-500 animate-ping" />
            )}
          </div>
          <span className="text-2xl font-black text-amber-900">{updatesDueCount}</span>
          <span className="text-[10px] text-amber-800 block mt-1 font-semibold">
            {updatesDueCount > 0 ? 'Action required today!' : 'All files up to date'}
          </span>
        </div>

        <div
          onClick={() => { setRoutineTab('disbursed'); setStatusFilter('Disbursed'); }}
          className={`rounded-2xl border p-4 shadow-sm cursor-pointer transition hover:scale-[1.02] overflow-hidden min-w-0 ${
            routineTab === 'disbursed' ? 'border-emerald-600 bg-emerald-100/60 ring-2 ring-emerald-500/40 shadow-md' : 'border-emerald-200 bg-emerald-50/60'
          }`}
          title={`${formatCurrency(disbursedVolume)} — Click to view all disbursed cases`}
        >
          <span className="text-[10px] uppercase font-bold text-emerald-800 block">Disbursed Volume</span>
          <span className="text-xl font-black text-emerald-900 block whitespace-nowrap">{compactDisbursedVolume}</span>
          <span className="text-[10px] text-emerald-700 block mt-1 font-semibold">{disbursedLogins.length} files successfully funded</span>
        </div>

        <div
          onClick={() => { setRoutineTab('rejected'); setStatusFilter('Rejected'); }}
          className={`rounded-2xl border p-4 shadow-sm cursor-pointer transition hover:scale-[1.02] ${
            routineTab === 'rejected' ? 'border-rose-600 bg-rose-100/60 ring-2 ring-rose-500/40 shadow-md' : 'border-rose-200 bg-rose-50/60'
          }`}
          title="Click to view all rejected files"
        >
          <span className="text-[10px] uppercase font-bold text-rose-800 block">Rejected Files</span>
          <span className="text-2xl font-black text-rose-900">{rejectedCount}</span>
          <span className="text-[10px] text-rose-700 block mt-1">Declined with remarks</span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className={`grid grid-cols-1 sm:grid-cols-2 ${isAdminOrManager ? 'lg:grid-cols-6' : 'lg:grid-cols-5'} gap-3`}>
          {/* Universal Search */}
          <div className="relative">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search customer, mobile, bank, loan..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-9 pr-3 focus:outline-none focus:border-burgundy-800"
            />
          </div>

          {/* Executive / RM Filter (Visible to Admin & Manager) */}
          {isAdminOrManager && (
            <div>
              <select
                value={executiveFilter}
                onChange={(e) => setExecutiveFilter(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
              >
                <option value="All">All Executives / RMs</option>
                {employees
                  .filter(emp => emp.status !== 'Inactive')
                  .map(emp => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
            >
              <option value="All">All File Statuses</option>
              <option value="In Progress">In Progress (Bank Appraisal)</option>
              <option value="Disbursed">Disbursed</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          {/* Bank Filter */}
          <div>
            <select
              value={bankFilter}
              onChange={(e) => setBankFilter(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
            >
              <option value="All">All Partner Banks</option>
              {distinctBanks.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>

          {/* Date Range Selector */}
          <div>
            <div className="relative">
              <Calendar className="absolute left-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
              <select
                value={dateRangeType}
                onChange={(e) => setDateRangeType(e.target.value)}
                className={`w-full text-xs rounded-xl border py-2 pl-9 pr-3 focus:outline-none focus:border-burgundy-800 bg-white transition ${
                  dateRangeType !== 'all' ? 'border-burgundy-800 text-burgundy-900 bg-burgundy-50/40 font-bold' : 'border-slate-300 text-slate-700'
                }`}
              >
                <option value="all">Date: All Time</option>
                <option value="today">Date: Today</option>
                <option value="week">Date: Last 7 Days</option>
                <option value="month">Date: This Month</option>
                <option value="custom">Date: Custom Date Range</option>
              </select>
            </div>
          </div>

          {/* 2-Day Due Toggle */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => setOnlyDueReminders(!onlyDueReminders)}
              className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl border text-xs font-bold transition ${
                onlyDueReminders
                  ? 'border-amber-500 bg-amber-50 text-amber-950 ring-2 ring-amber-400/20'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Clock className="w-4 h-4 text-amber-700" />
              <span>{onlyDueReminders ? '✓ 2-Day Updates Due' : 'Filter 2-Day Due'}</span>
            </button>
          </div>
        </div>

        {/* Custom Date Range Panel (Visible when Custom Date Range is selected) */}
        {dateRangeType === 'custom' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-[#FAF6EF]/60 p-3 rounded-xl border border-gold-200/50">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-burgundy-800" /> Start Date:
                </span>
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
                  className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-burgundy-800"
                />
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">End Date:</span>
                <input
                  type="date"
                  min={customStartDate || undefined}
                  value={customEndDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomEndDate(customStartDate && val && val < customStartDate ? customStartDate : val);
                  }}
                  className="text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white text-slate-800 focus:outline-none focus:border-burgundy-800"
                />
              </div>

              {/* Quick Presets for Custom Picker */}
              <div className="flex items-center gap-1.5 pl-2 border-l border-slate-200">
                <span className="text-[10px] text-slate-400 font-semibold uppercase">Presets:</span>
                <button
                  type="button"
                  onClick={() => {
                    setCustomStartDate(todayStr);
                    setCustomEndDate(todayStr);
                  }}
                  className="px-2 py-1 text-[11px] font-semibold rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomStartDate(getISTDateISO(Date.now() - 7 * 86400000));
                    setCustomEndDate(todayStr);
                  }}
                  className="px-2 py-1 text-[11px] font-semibold rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition"
                >
                  Last 7 Days
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const firstDay = `${todayStr.slice(0, 7)}-01`;
                    setCustomStartDate(firstDay);
                    setCustomEndDate(todayStr);
                  }}
                  className="px-2 py-1 text-[11px] font-semibold rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 transition"
                >
                  This Month
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {(customStartDate || customEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomStartDate('');
                    setCustomEndDate('');
                  }}
                  className="flex items-center gap-1 text-xs text-rose-700 hover:text-rose-900 font-bold px-2 py-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Clear Dates</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Active Filters Summary Strip */}
        {(dateRangeType !== 'all' || statusFilter !== 'All' || bankFilter !== 'All' || executiveFilter !== 'All' || searchTerm || onlyDueReminders) && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between text-xs text-slate-500 gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-600">Active Filters:</span>
              {dateRangeType !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-burgundy-50 text-burgundy-900 border border-burgundy-200 text-[11px] font-semibold">
                  <Calendar className="w-3 h-3 text-burgundy-700" />
                  {dateRangeType === 'today' && 'Today'}
                  {dateRangeType === 'week' && 'Last 7 Days'}
                  {dateRangeType === 'month' && 'This Month'}
                  {dateRangeType === 'custom' && (
                    customStartDate || customEndDate
                      ? `${customStartDate || 'Any'} to ${customEndDate || 'Any'}`
                      : 'Custom Range'
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDateRangeType('all');
                      setCustomStartDate('');
                      setCustomEndDate('');
                    }}
                    className="ml-1 hover:text-rose-600"
                  >
                    ×
                  </button>
                </span>
              )}
              {statusFilter !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  Status: {statusFilter}
                  <button type="button" onClick={() => setStatusFilter('All')} className="ml-1 hover:text-rose-600">×</button>
                </span>
              )}
              {bankFilter !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  Bank: {bankFilter}
                  <button type="button" onClick={() => setBankFilter('All')} className="ml-1 hover:text-rose-600">×</button>
                </span>
              )}
              {executiveFilter !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  RM: {employees.find(e => e.id === executiveFilter)?.name || executiveFilter}
                  <button type="button" onClick={() => setExecutiveFilter('All')} className="ml-1 hover:text-rose-600">×</button>
                </span>
              )}
              {onlyDueReminders && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-semibold">
                  2-Day Due
                  <button type="button" onClick={() => setOnlyDueReminders(false)} className="ml-1 hover:text-rose-600">×</button>
                </span>
              )}
              {searchTerm && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-semibold">
                  Query: "{searchTerm}"
                  <button type="button" onClick={() => setSearchTerm('')} className="ml-1 hover:text-rose-600">×</button>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('All');
                setBankFilter('All');
                setExecutiveFilter('All');
                setOnlyDueReminders(false);
                setDateRangeType('all');
                setCustomStartDate('');
                setCustomEndDate('');
              }}
              className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 border border-rose-700 text-xs text-white font-bold shadow-sm transition cursor-pointer"
            >
              Reset All Filters
            </button>
          </div>
        )}
      </div>

      {/* 2-Day Routine Console Segmented Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-2xl border border-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setRoutineTab('all'); setStatusFilter('All'); }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              routineTab === 'all'
                ? 'bg-slate-800 text-white shadow-sm ring-2 ring-slate-700/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>All Records</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              routineTab === 'all' ? 'bg-white text-slate-900' : 'bg-slate-200 text-slate-700'
            }`}>
              {totalLoginsCount}
            </span>
          </button>
          
          <button
            type="button"
            onClick={() => { setRoutineTab('due'); setStatusFilter('All'); }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              routineTab === 'due'
                ? 'bg-amber-500 text-amber-950 shadow-sm ring-2 ring-amber-400/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-amber-900" />
            <span>2-Day Routine Due</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              routineTab === 'due' ? 'bg-amber-950 text-amber-300' : 'bg-slate-200 text-slate-700'
            }`}>
              {updatesDueCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => { setRoutineTab('in_progress'); setStatusFilter('In Progress'); }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              routineTab === 'in_progress'
                ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>In Bank Processing</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              routineTab === 'in_progress' ? 'bg-white text-blue-900' : 'bg-slate-200 text-slate-700'
            }`}>
              {inProgressCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => { setRoutineTab('disbursed'); setStatusFilter('Disbursed'); }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              routineTab === 'disbursed'
                ? 'bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>Disbursed</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              routineTab === 'disbursed' ? 'bg-white text-emerald-900' : 'bg-slate-200 text-slate-700'
            }`}>
              {disbursedLogins.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => { setRoutineTab('rejected'); setStatusFilter('Rejected'); }}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
              routineTab === 'rejected'
                ? 'bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/30'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <span>Rejected Files</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
              routineTab === 'rejected' ? 'bg-white text-rose-900' : 'bg-slate-200 text-slate-700'
            }`}>
              {rejectedCount}
            </span>
          </button>

          
        </div>

        {routineTab === 'due' && (
          <div className="flex items-center gap-1.5 text-xs text-amber-900 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-300 font-semibold">
            <Clock className="w-3.5 h-3.5 text-amber-700" />
            <span>Showing active files every 2 days until Disbursed or Rejected</span>
          </div>
        )}
      </div>

      {/* Main Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[950px]">
            <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
              <tr>
                <th className="px-3 py-3 text-center w-12">Sl. No</th>
                <th className="px-4 py-3">Customer ID</th>
                <th className="px-4 py-3">Customer / Enterprise (CRM)</th>
                <th className="px-4 py-3">Bank & Loan Value</th>
                <th className="px-4 py-3">2-Day Reminder & Updates</th>
                <th className="px-4 py-3">File Status</th>
                <th className="px-4 py-3 text-center">Disburse / Reject</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            {paginatedCustomerRecords.length === 0 ? (
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    {routineTab === 'due' ? (
                      <div className="max-w-md mx-auto space-y-1">
                        <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto mb-2 border border-emerald-200">
                          <Check className="w-5 h-5" />
                        </div>
                        <span className="text-sm font-bold text-slate-800 block">All 2-Day Routines Are Completed!</span>
                        <span className="text-xs text-slate-500 block">
                          No pending files requiring action today. Files without a Disbursed or Rejected action will automatically reappear here every 2 days.
                        </span>
                      </div>
                    ) : (
                      <span className="italic">No bank login records found matching criteria.</span>
                    )}
                  </td>
                </tr>
              </tbody>
            ) : (
              paginatedCustomerRecords.map((customerGroup, customerIndex) => {
                const totalLogins = customerLoginsCountMap[clean10Digits(customerGroup.mobile)] || customerGroup.logins.length;
                const loginsList = customerGroup.logins;
                const rowCount = loginsList.length;
                const slNo = (currentPage - 1) * itemsPerPage + customerIndex + 1;

                return (
                  <tbody key={customerGroup.key} className="border-b border-slate-200 divide-y divide-slate-100 hover:bg-slate-50/40 transition">
                    {loginsList.map((login, idx) => {
                      const isDue = is2DayUpdateDue(login);
                      const lastUpdate = login.updates?.[0];
                      const isFirstRow = idx === 0;

                      return (
                        <tr
                          key={login.id || `${customerGroup.key}_${login.bankName}_${idx}`}
                          className={`transition ${isDue ? 'bg-amber-50/30' : ''}`}
                        >
                          {/* Sl. No & Customer Info (Render ONCE per customer spanning all bank logins) */}
                          {isFirstRow && (
                            <>
                              {/* Sl. No */}
                              <td rowSpan={rowCount} className="px-3 py-3 align-top border-r border-slate-100/80 text-center font-bold text-slate-500 text-xs">
                                {slNo}
                              </td>

                              {/* Customer ID & Date */}
                              <td rowSpan={rowCount} className="px-4 py-3 align-top border-r border-slate-100/80">
                                <span className="font-mono font-bold text-burgundy-900 block text-xs">
                                  {formatDisplayCustomerId(customerGroup.customerId)}
                                </span>
                                <span className="text-[10px] text-slate-400 block mt-0.5">
                                  Logged: {formatDate(login.loginDate)}
                                </span>
                              </td>

                              {/* Customer Info (CRM) */}
                              <td rowSpan={rowCount} className="px-4 py-3 align-top border-r border-slate-100/80">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => setViewHistoryLogin(login)}
                                    className="font-bold text-slate-900 hover:text-burgundy-900 hover:underline text-left cursor-pointer transition"
                                    title="Click to view customer & file profile"
                                  >
                                    {customerGroup.customerName}
                                  </button>
                                  <span
                                    className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-burgundy-50 text-burgundy-900 border border-burgundy-200"
                                    title={`This customer has ${totalLogins} bank file${totalLogins > 1 ? 's' : ''} logged`}
                                  >
                                    {totalLogins} {totalLogins === 1 ? 'Login' : 'Logins'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                                  <Building2 className="w-3 h-3 text-slate-400" />
                                  <span>{customerGroup.business} • {customerGroup.city}</span>
                                </div>
                                <div className="text-[11px] text-slate-600 flex items-center gap-2 mt-0.5">
                                  <span className="font-mono">{formatMobileNumber(customerGroup.mobile)}</span>
                                  {customerGroup.dob && (
                                    <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded font-sans">
                                      DOB: {formatDate(customerGroup.dob)}
                                    </span>
                                  )}
                                </div>
                              </td>
                            </>
                          )}

                          {/* Bank & Loan Value */}
                          <td className="px-4 py-3 align-top">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {(rowCount > 1 || totalLogins > 1) && (
                                <span className="text-[9px] font-bold uppercase tracking-wider text-burgundy-900 bg-burgundy-50 px-1.5 py-0.2 rounded border border-burgundy-200">
                                  File #{login.fileNumber || (idx + 1)}
                                </span>
                              )}
                              <span className="font-bold text-slate-800">{login.bankName}</span>
                            </div>
                            {login.bankId && (
                              <div className="text-[10px] font-mono text-slate-500 mt-0.5">Bank ID: {login.bankId}</div>
                            )}
                            <div className="text-xs font-bold text-burgundy-900 mt-0.5">
                              {renderLoanAmount(login.loanAmount)}
                            </div>
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {login.loanType}
                              {login.interestRate && <span className="text-amber-800 font-semibold ml-1.5">• ROI: {login.interestRate}</span>}
                            </div>
                          </td>

                          {/* 2-Day Reminder & Updates */}
                          <td className="px-4 py-3 align-top">
                            {login.status === 'In Progress' ? (
                              <div>
                                {isDue ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                                    <AlertTriangle className="w-3 h-3 text-amber-600" />
                                    <span>2-Day Update Due! ({login.nextFollowUpDate ? formatDate(login.nextFollowUpDate) : 'Immediate'})</span>
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-slate-600 flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-slate-400" />
                                    <span>Next Due: {formatDate(login.nextFollowUpDate)}</span>
                                  </span>
                                )}

                                {lastUpdate && (
                                  <div className="text-[10px] text-slate-500 italic mt-1 line-clamp-1 max-w-xs" title={lastUpdate.note}>
                                    Last ({formatDate(lastUpdate.date)}): "{lastUpdate.note}"
                                  </div>
                                )}
                              </div>
                            ) : login.status === 'Disbursed' ? (
                              <div className="text-[11px] text-emerald-800 font-semibold">
                                <div>Disbursed: {renderLoanAmount(login.disbursementDetails?.loanAmount)} ({login.disbursementDetails?.bankName})</div>
                                {(login.disbursementDetails?.interestRate || login.interestRate) && (
                                  <div className="text-[10px] text-emerald-700 mt-0.5">
                                    ROI: {login.disbursementDetails?.interestRate || login.interestRate}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-[11px] text-rose-800 italic line-clamp-1 max-w-xs" title={login.rejectionRemarks}>
                                Reason: {login.rejectionRemarks || 'Declined by bank'}
                              </div>
                            )}
                          </td>

                          {/* File Status */}
                          <td className="px-4 py-3 align-top">
                            <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              login.status === 'Disbursed'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 ring-1 ring-emerald-500/20'
                                : login.status === 'Rejected'
                                ? 'bg-rose-50 text-rose-800 border-rose-300 ring-1 ring-rose-500/20'
                                : 'bg-blue-50 text-blue-800 border-blue-300 ring-1 ring-blue-500/20'
                            }`}>
                              {login.status === 'Disbursed' ? '✓ Disbursed' : login.status}
                            </span>
                            <div className="text-[10px] text-slate-400 mt-1">
                              {login.assignedToRole === 'Sales Manager' ? 'Sales Manager' : 'RM'}: {login.assignedRMName}
                            </div>
                          </td>

                          {/* Disburse / Reject Column */}
                          <td className="px-4 py-3 text-center align-top">
                            <div className="inline-flex items-center justify-center gap-1.5 flex-nowrap">
                              {login.status === 'In Progress' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDisburseModal(login)}
                                    className="h-7 px-2.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold transition flex items-center gap-1.5 shadow-2xs"
                                    title="Convert file to Disbursement"
                                  >
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                    <span>Disburse</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRejectModal(login)}
                                    className="h-7 px-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold transition flex items-center gap-1.5 shadow-2xs"
                                    title="Mark Rejected by Bank with remarks"
                                  >
                                    <X className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Reject</span>
                                  </button>
                                </>
                              ) : login.status === 'Disbursed' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>Disbursed</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200">
                                  <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                  <span>Rejected</span>
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Actions Column */}
                          <td className="px-4 py-3 text-center align-top">
                            <div className="inline-flex items-center justify-center gap-1.5 flex-nowrap">
                              {login.status === 'In Progress' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUpdatingLogin(login);
                                      setTodayUpdateNote('');
                                    }}
                                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition flex items-center gap-1.5 ${
                                      isDue
                                        ? 'bg-amber-500 hover:bg-amber-600 text-amber-950 ring-1 ring-amber-600/30 shadow-xs animate-pulse'
                                        : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 shadow-2xs'
                                    }`}
                                    title="Add Today's Update / Next Action (2-day cycle)"
                                  >
                                    <Clock className={`w-3.5 h-3.5 ${isDue ? 'text-amber-950' : 'text-slate-500'}`} />
                                    <span>{isDue ? 'Update Due!' : 'Update'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setViewHistoryLogin(login)}
                                    className="h-7 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold transition flex items-center gap-1.5 shadow-2xs"
                                    title="View Customer & Bank File Profile"
                                  >
                                    <Eye className="w-3.5 h-3.5 text-slate-500" />
                                    <span>View</span>
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setViewHistoryLogin(login)}
                                  className="h-7 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold transition flex items-center gap-1.5 shadow-2xs"
                                  title="View File Details & Follow-up Timeline"
                                >
                                  <Eye className="w-3.5 h-3.5 text-slate-500" />
                                  <span>View Details</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setTrackingLogin(login)}
                                className="h-7 px-2 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-slate-600 hover:text-amber-900 text-[11px] font-semibold transition flex items-center gap-1 shadow-2xs"
                                title="Track Complete Number Lifecycle & Audit Trail"
                              >
                                <History className="w-3.5 h-3.5" />
                              </button>
                              {canEditOrDelete && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBankLogin(login)}
                                  className="h-7 px-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold transition flex items-center gap-1 shadow-2xs"
                                  title="Delete Bank Login Record (Admin & Ops)"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })
            )}
          </table>
        </div>

        {/* Reusable Pagination */}
        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalCustomerRecords}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="customer records"
        />
      </div>

      {/* ---------------------------------------------------- */}
      {/* MODAL 1: ADD BANK LOGIN (Req 4, 6)                   */}
      {/* ---------------------------------------------------- */}
      {isAddModalOpen && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-3xl md:max-w-4xl xl:max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-gold-300 block">Bank Syndication</span>
                <h3 className="text-base font-bold text-white">Add New Bank File Login</h3>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateLogin} className="p-6 space-y-4 max-h-[85vh] overflow-y-auto">
              {/* Step 1: Enter / Select Mobile Number */}
              <div className="relative">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  1. Mobile Number <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      autoFocus
                      placeholder="Enter or paste 10-digit mobile number, then click Check Details..."
                      value={customerMobile}
                      onChange={(e) => {
                        setCustomerMobile(sanitizeMobileInput(e.target.value));
                        setSourceLeadId('');
                        setIsNumberConfirmed(false);
                        setRemoteLookupResult(null);
                        clearCustomerProfileFields();
                        setShowNumberSuggestions(true);
                      }}
                      onFocus={() => setShowNumberSuggestions(true)}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-9 pr-3 focus:outline-none focus:border-burgundy-800 focus:ring-1 focus:ring-burgundy-800"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={entered10.length !== 10 || isCheckingLookup || isNumberConfirmed}
                    onClick={() => handleCheckDetails()}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 ${
                      entered10.length === 10 && !isCheckingLookup && !isNumberConfirmed
                        ? 'bg-burgundy-900 hover:bg-burgundy-800 text-white shadow-xs'
                        : isNumberConfirmed
                        ? 'bg-emerald-700 text-white shadow-xs cursor-default'
                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {isCheckingLookup ? 'Checking...' : isNumberConfirmed ? '✓ Verified' : 'Check & Show Details'}
                  </button>
                </div>

                {/* Matching Number Suggestions Dropdown */}
                {!isNumberConfirmed && showNumberSuggestions && matchingPhoneRecords.length > 0 && (
                  <div className="mt-1 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden divide-y divide-slate-100">
                    <div className="px-3 py-1.5 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Click Matching Number to Load Customer Details
                    </div>
                    {matchingPhoneRecords.map((rec) => (
                      <button
                        key={rec.id}
                        type="button"
                        onClick={() => handleSelectSuggestedRecord(rec)}
                        className="w-full text-left px-3 py-2 hover:bg-burgundy-50/70 transition flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-burgundy-900">{formatMobileNumber(rec.mobile)}</span>
                          <span className="font-semibold text-slate-800">{rec.name}</span>
                          {rec.loginCount > 0 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded-full font-bold bg-burgundy-50 text-burgundy-800 border border-burgundy-200">
                              {rec.loginCount} {rec.loginCount === 1 ? 'Login' : 'Logins'}
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 truncate max-w-[160px]">
                          {rec.business || rec.city || 'Database'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Lookup Status Banner */}
                {isNumberConfirmed && entered10.length === 10 && lookupResult && (
                  <div className="mt-2 space-y-2">
                    {/* Processing / Follow-up Conflict Alerts */}
                    {lookupResult.alerts.map((al, i) => (
                      <div
                        key={i}
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                          al.severity === 'danger'
                            ? 'border-rose-300 bg-rose-50 text-rose-900 shadow-xs'
                            : al.severity === 'info'
                            ? 'border-blue-300 bg-blue-50/90 text-blue-950 shadow-xs'
                            : 'border-amber-300 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {al.severity === 'danger' ? (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                        ) : al.severity === 'info' ? (
                          <Building2 className="w-4 h-4 shrink-0 mt-0.5 text-blue-600" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                        )}
                        <div>
                          <span>{al.message}</span>
                          {al.severity === 'danger' && (
                            <p className="mt-0.5 text-[10px] font-normal text-rose-700">
                              Customer details are hidden and Bank Login file creation is strictly disallowed because this contact is actively managed by another executive.
                            </p>
                          )}
                          {al.severity === 'info' && al.logins && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {al.logins.map((b, idx) => (
                                <span key={idx} className="bg-white px-2 py-0.5 rounded border border-blue-200 text-[10px] font-semibold text-blue-900">
                                  {b.bankName} • {renderLoanAmount(b.loanAmount)} ({b.status})
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}

                    {!hasConflict && (
                      lookupResult.foundInDb ? (
                        <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-900">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold flex items-center gap-1.5">
                              <span>Existing Customer Found — Details Fetched</span>
                              {lookupResult.matchedLogins?.length > 0 && (
                                <span className="font-normal text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded border border-emerald-300">
                                  {lookupResult.matchedLogins.length} {lookupResult.matchedLogins.length === 1 ? 'Login on File' : 'Logins on File'} • Creating File #{lookupResult.matchedLogins.length + 1}
                                </span>
                              )}
                            </span>
                            <span className="text-emerald-800">
                              {lookupResult.matchedCustomer?.isCustomer
                                ? `Customer ID: ${lookupResult.matchedCustomer.customerId || lookupResult.matchedCustomer.id}`
                                : lookupResult.matchedLogins?.[0]?.customerId
                                ? `Customer ID: ${lookupResult.matchedLogins[0].customerId}`
                                : 'Found in Database records — you can review details below and add a new bank login.'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-[11px] text-blue-900">
                          <User className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold block">New Customer Number</span>
                            <span className="text-blue-800">Not found in database. Enter customer details below to add and save.</span>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {!isNumberConfirmed || entered10.length < 10 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-center text-xs text-slate-500">
                  {entered10.length < 10
                    ? 'Please enter a 10-digit mobile number above, then click a matching record or "Check & Show Details".'
                    : 'Click "Check & Show Details" (or click a matching number above) to load customer and bank login details.'}
                </div>
              ) : hasConflict ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-5 text-center my-2">
                  <div className="w-10 h-10 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto mb-2.5">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <h4 className="text-sm font-bold text-rose-900 mb-1">
                    {lookupResult?.matchedLogins?.[0] ? 'Duplicate Bank Login Prohibited' : 'Bank Login Creation Restricted'}
                  </h4>
                  <p className="text-xs text-rose-700 max-w-sm mx-auto">
                    {lookupResult?.matchedLogins?.[0]
                      ? `This customer already has an active Bank Login file (${lookupResult.matchedLogins[0].bankName} — Status: ${lookupResult.matchedLogins[0].status}). Creating duplicate bank logins for this customer is not allowed.`
                      : 'This customer is currently assigned to or being followed by another executive. Bank Login file creation is restricted.'}
                  </p>
                </div>
              ) : (
                <>
                  {/* Customer Profile Details (Pre-filled for existing customers; editable before submit) */}
                  <div className="space-y-2.5 pt-1 border-t border-slate-100">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>Customer Profile Details</span>
                      </span>
                      {isExistingCustomer && (
                        <span className="text-[10px] text-emerald-800 font-semibold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 flex items-center gap-1">
                          <Edit3 className="w-2.5 h-2.5 text-emerald-600" />
                          <span>Existing Details Fetched — Editable Before Submit</span>
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                          Customer Name {!profileLocks.name && <span className="text-rose-500">*</span>}
                        </label>
                        <input
                          type="text"
                          required={!profileLocks.name}
                          readOnly={profileLocks.name}
                          disabled={profileLocks.name}
                          placeholder={profileLocks.name ? '' : 'e.g. S. Ramanathan'}
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value.replace(/[^A-Za-z\s]/g, ''))}
                          className={`w-full text-xs rounded-xl border py-2 px-3 transition focus:outline-none ${
                            profileLocks.name
                              ? 'bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-medium'
                              : 'bg-white border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                          Date of Birth <span className="text-rose-500">*</span>
                        </label>
                        {profileLocks.dob ? (
                          <input
                            type="text"
                            readOnly
                            disabled
                            value={customerDob ? formatDateDDMMYYYY(customerDob) : ''}
                            className="w-full text-xs rounded-xl border border-slate-200 py-2 px-3 bg-slate-100/90 text-slate-700 cursor-not-allowed select-none font-medium focus:outline-none"
                          />
                        ) : (
                          <div className="relative">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={10}
                              required
                              placeholder="dd-mm-yyyy"
                              value={customerDobText}
                              onChange={(e) => handleDobTextChange(e.target.value)}
                              className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-3 pr-9 focus:outline-none focus:border-burgundy-800 bg-white"
                            />
                            <input
                              ref={dobPickerRef}
                              type="date"
                              max={getISTDateISO()}
                              tabIndex={-1}
                              aria-hidden="true"
                              value={/^\d{4}-\d{2}-\d{2}$/.test(customerDob) ? customerDob : ''}
                              onChange={(e) => applyDobIso(e.target.value)}
                              className="absolute right-0 bottom-0 w-9 h-full opacity-0 pointer-events-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (dobPickerRef.current?.showPicker) {
                                  dobPickerRef.current.showPicker();
                                } else {
                                  dobPickerRef.current?.focus();
                                  dobPickerRef.current?.click();
                                }
                              }}
                              title="Select Date of Birth"
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-burgundy-800 p-0.5 rounded transition"
                            >
                              <Calendar className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                          Business / Enterprise <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required={!profileLocks.business}
                          readOnly={profileLocks.business}
                          disabled={profileLocks.business}
                          placeholder={profileLocks.business ? '' : 'e.g. Ramanathan Silks & Exports'}
                          value={customerBusiness}
                          onChange={(e) => setCustomerBusiness(e.target.value)}
                          className={`w-full text-xs rounded-xl border py-2 px-3 transition focus:outline-none ${
                            profileLocks.business
                              ? 'bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-medium'
                              : 'bg-white border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                          Location / City <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required={!profileLocks.city}
                          readOnly={profileLocks.city}
                          disabled={profileLocks.city}
                          placeholder={profileLocks.city ? '' : 'Enter city'}
                          value={customerCity}
                          onChange={(e) => setCustomerCity(e.target.value.replace(/[^A-Za-z\s]/g, ''))}
                          className={`w-full text-xs rounded-xl border py-2 px-3 transition focus:outline-none ${
                            profileLocks.city
                              ? 'bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-medium'
                              : 'bg-white border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                      </div>
                      <div className="sm:col-span-2 xl:col-span-4">
                        <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                          Address <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required={!profileLocks.address}
                          readOnly={profileLocks.address}
                          disabled={profileLocks.address}
                          placeholder={profileLocks.address ? '' : 'Enter full address'}
                          value={customerAddress}
                          onChange={(e) => setCustomerAddress(e.target.value)}
                          className={`w-full text-xs rounded-xl border py-2 px-3 transition focus:outline-none ${
                            profileLocks.address
                              ? 'bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-medium'
                              : 'bg-white border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Bank Syndication & Loan Specifications */}
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      <span>Bank Syndication & Loan Specifications</span>
                    </span>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Bank / Lending Institution <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          list="bank-suggestions"
                          placeholder="e.g. State Bank of India, HDFC..."
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value.replace(/[^A-Za-z\s]/g, ''))}
                          className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                        />
                        <datalist id="bank-suggestions">
                          <option value="State Bank of India" />
                          <option value="HDFC Bank" />
                          <option value="ICICI Bank" />
                          <option value="Axis Bank" />
                          <option value="Indian Bank" />
                          <option value="Canara Bank" />
                          <option value="Kotak Mahindra Bank" />
                          <option value="Bank of Baroda" />
                          <option value="Punjab National Bank" />
                          <option value="Federal Bank" />
                          <option value="Bajaj Finserv" />
                          <option value="Cholamandalam Finance" />
                          <option value="Sundaram Finance" />
                        </datalist>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Bank ID <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. SBICH88219"
                          value={bankId}
                          onChange={(e) => setBankId(e.target.value.replace(/[^A-Za-z0-9\s]/g, ''))}
                          className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Loan Type <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={loanType}
                          onChange={(e) => {
                            setLoanType(e.target.value);
                            if (e.target.value !== 'Other') setCustomLoanType('');
                          }}
                          className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 bg-white focus:outline-none focus:border-burgundy-800"
                        >
                          <option value="Personal Loan">Personal Loan</option>
                          <option value="Business Loan">Business Loan</option>
                          <option value="Housing Loan">Housing Loan</option>
                          <option value="Mortgage Loan (LAP)">Mortgage Loan (LAP)</option>
                          <option value="Used Car Loans & Commercial Vehicle Refinance">Used Car Loans & Commercial Vehicle Refinance</option>
                          <option value="Other">Other</option>
                        </select>
                        {loanType === 'Other' && (
                          <input
                            type="text"
                            required
                            placeholder="Enter Loan Type manually"
                            value={customLoanType}
                            onChange={(e) => setCustomLoanType(e.target.value.replace(/[^A-Za-z\s]/g, ''))}
                            className="mt-2 w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
                          />
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Loan Amount <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={12}
                          required
                          placeholder="e.g. 2500000"
                          value={loanAmount}
                          onChange={(e) => setLoanAmount(e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12))}
                          className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Login Submission Notes
                    </label>
                    <textarea
                      rows={2}
                      placeholder="e.g. Branch ref no., submitted to branch manager, initial document checklist cleared"
                      value={initialNotes}
                      onChange={(e) => setInitialNotes(e.target.value)}
                      className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>

                  <div className="bg-amber-50 p-2.5 rounded-xl border border-amber-200 text-[11px] text-amber-900 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>Routine 2-day reminder will automatically trigger for bank follow-up after login.</span>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={hasConflict || !isNumberConfirmed || entered10.length !== 10}
                  className={`px-5 py-2 text-xs font-bold rounded-xl transition flex items-center gap-1.5 ${
                    hasConflict || !isNumberConfirmed || entered10.length !== 10
                      ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                      : 'text-white bg-burgundy-900 hover:bg-burgundy-800 shadow-md'
                  }`}
                  title={
                    hasConflict
                      ? 'Creation Restricted: Contact followed by another user'
                      : entered10.length !== 10
                      ? 'Enter 10-digit mobile number first'
                      : !isNumberConfirmed
                      ? 'Click Check & Show Details first'
                      : 'Create Bank Login'
                  }
                >
                  {hasConflict
                    ? 'Creation Restricted'
                    : lookupResult?.matchedLogins?.length > 0
                    ? '+ Add Additional Bank Login'
                    : 'Create Bank Login'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ---------------------------------------------------- */}
      {/* MODAL 2: 2-DAY UPDATE & NEXT ACTION (Req 4)          */}
      {/* ---------------------------------------------------- */}
      {updatingLogin && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-amber-600 to-amber-800 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-amber-200 block">2-Day Bank Follow-up</span>
                <h3 className="text-base font-bold text-white">Log Today's Bank Update</h3>
              </div>
              <button
                onClick={() => setUpdatingLogin(null)}
                className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUpdate} className="p-6 space-y-4">
              <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-xs">
                <div className="font-bold text-amber-950">{updatingLogin.customerName}</div>
                <div className="text-amber-800 mt-0.5">{updatingLogin.bankName} • {updatingLogin.loanType} ({formatCurrency(updatingLogin.loanAmount)})</div>
                <div className="text-[11px] text-amber-900/80 font-mono mt-1">
                  Last Update: {updatingLogin.lastUpdateDate ? formatDate(updatingLogin.lastUpdateDate) : '—'}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  What is Today's Update / Next Action? <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Bank field officer completed inspection, valuation report cleared, sanction letter expected in 2 days..."
                  value={todayUpdateNote}
                  onChange={(e) => setTodayUpdateNote(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 p-3 focus:outline-none focus:border-amber-600"
                />
              </div>

              <div className="text-[11px] text-slate-500 italic bg-slate-50 p-2 rounded-lg border border-slate-200">
                💡 Submitting this update automatically resets the 2-day reminder timer and logs it in file history.
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setUpdatingLogin(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-amber-700 hover:bg-amber-800 rounded-xl shadow-md transition"
                >
                  Save Today's Update
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ---------------------------------------------------- */}
      {/* MODAL 3: CONVERT TO DISBURSEMENT (Req 5)             */}
      {/* ---------------------------------------------------- */}
      {disbursingLogin && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-800 to-emerald-950 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-emerald-300 block">Loan Funded</span>
                <h3 className="text-base font-bold text-white">Convert to Disbursement</h3>
              </div>
              <button
                onClick={() => setDisbursingLogin(null)}
                className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDisbursement} className="p-6 space-y-3.5">
              <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200 text-xs">
                <div className="font-bold text-emerald-950">{disbursingLogin.customerName}</div>
                <div className="text-emerald-800 font-mono mt-0.5">{formatMobileNumber(disbursingLogin.mobile)} • {disbursingLogin.business}</div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Disbursing Bank Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. State Bank of India"
                  value={disburseBankName}
                  onChange={(e) => setDisburseBankName(e.target.value.replace(/[^A-Za-z\s]/g, ''))}
                  className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Disbursed Loan Amount (₹) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    required
                    placeholder="Enter disbursed amount (e.g. 2500000)"
                    value={disburseLoanAmount}
                    onChange={(e) => setDisburseLoanAmount(e.target.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12))}
                    className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-emerald-700 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Type of Loan <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    list="disburse-loan-types"
                    placeholder="e.g. Personal Loan, Business Loan"
                    value={disburseLoanType}
                    onChange={(e) => setDisburseLoanType(e.target.value.replace(/[^A-Za-z\s()/-]/g, ''))}
                    className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-emerald-700"
                  />
                  <datalist id="disburse-loan-types">
                    <option value="Personal Loan" />
                    <option value="Business Loan" />
                    <option value="Housing Loan" />
                    <option value="Mortgage Loan (LAP)" />
                    <option value="Used Car Loans & Commercial Vehicle Refinance" />
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Rate of Interest (%)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 9.25% p.a."
                    value={disburseInterestRate}
                    onChange={(e) => setDisburseInterestRate(e.target.value)}
                    className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-emerald-700 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Disbursement Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    min={disbursingLogin?.loginDate ? String(disbursingLogin.loginDate).slice(0, 10) : undefined}
                    max={getISTDateISO()}
                    value={disburseDate}
                    onChange={(e) => setDisburseDate(e.target.value)}
                    className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-emerald-700"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sanction & Disbursement Remarks
                </label>
                <textarea
                  rows={3}
                  placeholder="Enter sanction & disbursement remarks manually (e.g. ROI 9%, tenure 5 yrs, loan account number, processing fee deducted...)"
                  value={disburseRemarks}
                  onChange={(e) => setDisburseRemarks(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDisbursingLogin(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 rounded-xl shadow-md transition flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  <span>OK • Confirm Disbursement</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ---------------------------------------------------- */}
      {/* MODAL 4: REJECT LOGIN WITH REMARKS (Req 5)          */}
      {/* ---------------------------------------------------- */}
      {rejectingLogin && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-800 to-rose-950 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-rose-300 block">File Rejection</span>
                <h3 className="text-base font-bold text-white">Bank Rejection Remarks</h3>
              </div>
              <button
                onClick={() => setRejectingLogin(null)}
                className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmRejection} className="p-6 space-y-4">
              <div className="bg-rose-50 p-3 rounded-xl border border-rose-200 text-xs">
                <div className="font-bold text-rose-950">{rejectingLogin.customerName}</div>
                <div className="text-rose-800 mt-0.5">{rejectingLogin.bankName} • {rejectingLogin.loanType} ({formatCurrency(rejectingLogin.loanAmount)})</div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Enter Rejection Remarks / Reason <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. CIBIL score issue, income eligibility not met, collateral valuation shortfall, customer cancelled..."
                  value={rejectionRemarks}
                  onChange={(e) => setRejectionRemarks(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 p-3 focus:outline-none focus:border-rose-700"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectingLogin(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-rose-700 hover:bg-rose-800 rounded-xl shadow-md transition"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ---------------------------------------------------- */}
      {/* MODAL 5: COMPLETE CUSTOMER & BANK FILE DETAILS       */}
      {/* ---------------------------------------------------- */}
      {viewHistoryLogin && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-4xl xl:max-w-5xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 px-6 py-4 text-white flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-gold-300 block">Bank File & Customer Profile</span>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <span>{viewHistoryLogin.customerName}</span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-white/10 text-gold-200 border border-white/10">
                    {formatDisplayCustomerId(viewHistoryLogin.customerId || viewHistoryLogin.id)}
                  </span>
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-white/15 text-gold-200 border border-white/20">
                  {viewCustomerAllLogins.length} {viewCustomerAllLogins.length === 1 ? 'Bank Login' : 'Bank Logins'}
                </span>
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  viewHistoryLogin.status === 'Disbursed'
                    ? 'bg-emerald-500 text-white shadow-xs'
                    : viewHistoryLogin.status === 'Rejected'
                    ? 'bg-rose-500 text-white shadow-xs'
                    : 'bg-blue-600 text-white shadow-xs'
                }`}>
                  {viewHistoryLogin.status}
                </span>
                <button
                  onClick={() => setViewHistoryLogin(null)}
                  className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-4 max-h-[85vh] overflow-y-auto text-xs text-slate-700">
              {/* Section 1: Customer Personal & Contact Details */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center gap-2 text-burgundy-900 font-bold uppercase tracking-wider text-[11px] border-b border-slate-200/80 pb-2">
                  <User className="w-4 h-4 text-burgundy-900" />
                  <span>Customer Profile Details</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Customer Name</span>
                    <span className="text-xs font-bold text-slate-900 mt-0.5 block">{viewHistoryLogin.customerName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Mobile Number</span>
                    <span className="text-xs font-mono font-bold text-slate-800 mt-0.5 block">{formatMobileNumber(viewHistoryLogin.mobile)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Date of Birth (DOB)</span>
                    <span className="text-xs font-semibold text-slate-800 mt-0.5 block">
                      {viewHistoryLogin.dob ? formatDate(viewHistoryLogin.dob) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Customer ID</span>
                    <span className="text-xs font-mono font-bold text-burgundy-900 mt-0.5 block">
                      {formatDisplayCustomerId(viewHistoryLogin.customerId || viewHistoryLogin.id)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Business / Enterprise</span>
                    <span className="text-xs font-semibold text-slate-800 mt-0.5 block">{viewHistoryLogin.business || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Location / City</span>
                    <span className="text-xs font-semibold text-slate-800 mt-0.5 block">{viewHistoryLogin.city || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Total Bank Logins</span>
                    <span className="text-xs font-bold text-burgundy-900 mt-0.5 block">
                      {viewCustomerAllLogins.length} {viewCustomerAllLogins.length === 1 ? 'Login on File' : 'Logins on File'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Multiple Bank Files List for this Customer */}
              {viewCustomerAllLogins.length > 1 && (
                <div className="rounded-2xl border border-burgundy-200/80 bg-burgundy-50/30 p-4 space-y-2.5 shadow-2xs">
                  <div className="flex items-center justify-between border-b border-burgundy-100 pb-2">
                    <div className="flex items-center gap-2 text-burgundy-900 font-bold uppercase tracking-wider text-[11px]">
                      <Building2 className="w-4 h-4 text-burgundy-900" />
                      <span>All Bank Logins for this Customer ({viewCustomerAllLogins.length})</span>
                    </div>
                    <span className="text-[10px] text-slate-500">Click a file below to switch view</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {viewCustomerAllLogins
                      .slice()
                      .sort((a, b) => (a.fileNumber ?? 9999) - (b.fileNumber ?? 9999))
                      .map((bl, bIdx) => (
                      <div
                        key={bl.id}
                        onClick={() => setViewHistoryLogin(bl)}
                        className={`p-2.5 rounded-xl border text-xs transition cursor-pointer flex items-center justify-between ${
                          bl.id === viewHistoryLogin.id
                            ? 'border-burgundy-700 bg-white ring-2 ring-burgundy-700/20 shadow-xs'
                            : 'border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50/80'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[9px] font-bold text-burgundy-900 bg-burgundy-100 px-1.5 py-0.2 rounded border border-burgundy-200">
                              File #{bl.fileNumber || (bIdx + 1)}
                            </span>
                            <span className="font-bold text-slate-900">{bl.bankName}</span>
                            {bl.id === viewHistoryLogin.id && (
                              <span className="text-[9px] bg-burgundy-100 text-burgundy-900 px-1 rounded font-bold">Viewing</span>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-500 block mt-0.5">
                            {bl.loanType} • {renderLoanAmount(bl.loanAmount)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            bl.status === 'Disbursed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : bl.status === 'Rejected'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}>
                            {bl.status}
                          </span>
                          <span className="text-[9px] text-slate-400 block mt-0.5">{formatDate(bl.loginDate)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Section 2: Bank & Loan File Details */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
                <div className="flex items-center gap-2 text-burgundy-900 font-bold uppercase tracking-wider text-[11px] border-b border-slate-100 pb-2">
                  <Building2 className="w-4 h-4 text-burgundy-900" />
                  <span>Bank Syndication & Loan Specifications</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Bank / Institution</span>
                    <span className="text-xs font-bold text-slate-900 mt-0.5 block">{viewHistoryLogin.bankName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Bank File / Reference ID</span>
                    <span className="text-xs font-mono font-semibold text-slate-800 mt-0.5 block">{viewHistoryLogin.bankId || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Type of Loan</span>
                    <span className="text-xs font-semibold text-slate-800 mt-0.5 block">{viewHistoryLogin.loanType}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Rate of Interest</span>
                    <span className="text-xs font-bold text-amber-900 mt-0.5 block">
                      {viewHistoryLogin.interestRate ? `${viewHistoryLogin.interestRate}` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Loan Amount Requested</span>
                    <span className="text-sm font-black text-burgundy-900 mt-0.5 block">
                      {renderLoanAmount(viewHistoryLogin.loanAmount)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">File Login Date</span>
                    <span className="text-xs font-semibold text-slate-700 mt-0.5 block">{formatDate(viewHistoryLogin.loginDate)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Assigned RM</span>
                    <span className="text-xs font-semibold text-slate-700 mt-0.5 block">{viewHistoryLogin.assignedRMName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">Next 2-Day Due Date</span>
                    <span className="text-xs font-bold text-amber-800 mt-0.5 block flex items-center gap-1">
                      <Clock className="w-3 h-3 text-amber-600" />
                      <span>{formatDate(viewHistoryLogin.nextFollowUpDate)}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Disbursement Info (if Disbursed) */}
              {viewHistoryLogin.disbursementDetails && (
                <div className="p-4 bg-emerald-50/90 rounded-2xl border border-emerald-200 text-xs space-y-2">
                  <div className="font-bold text-emerald-950 flex items-center gap-1.5 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>Disbursement Confirmed</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1 text-[11px]">
                    <div>
                      <span className="text-emerald-700 text-[10px] font-semibold uppercase block">Disbursed Amount</span>
                      <span className="font-bold text-emerald-950 text-xs">{renderLoanAmount(viewHistoryLogin.disbursementDetails.loanAmount)}</span>
                    </div>
                    <div>
                      <span className="text-emerald-700 text-[10px] font-semibold uppercase block">Disbursement Bank</span>
                      <span className="font-semibold text-emerald-900">{viewHistoryLogin.disbursementDetails.bankName}</span>
                    </div>
                    <div>
                      <span className="text-emerald-700 text-[10px] font-semibold uppercase block">Rate of Interest</span>
                      <span className="font-semibold text-emerald-900">
                        {viewHistoryLogin.disbursementDetails.interestRate || viewHistoryLogin.interestRate || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-emerald-700 text-[10px] font-semibold uppercase block">Disbursement Date</span>
                      <span className="font-semibold text-emerald-900">{formatDate(viewHistoryLogin.disbursementDetails.disbursementDate)}</span>
                    </div>
                    {viewHistoryLogin.disbursementDetails.disbursedByName && (
                      <div>
                        <span className="text-emerald-700 text-[10px] font-semibold uppercase block">Disbursed By</span>
                        <span className="font-semibold text-emerald-950">
                          {viewHistoryLogin.disbursementDetails.disbursedByName}
                          {viewHistoryLogin.disbursementDetails.disbursedByRole ? ` (${viewHistoryLogin.disbursementDetails.disbursedByRole})` : ''}
                        </span>
                        {viewHistoryLogin.disbursementDetails.disbursedTime && (
                          <span className="text-[10px] text-emerald-700 block">at {viewHistoryLogin.disbursementDetails.disbursedTime}</span>
                        )}
                      </div>
                    )}
                  </div>
                  {viewHistoryLogin.disbursementDetails.remarks && (
                    <div className="text-[11px] text-emerald-800 bg-white/70 p-2 rounded-xl border border-emerald-200/60 mt-1">
                      <span className="font-semibold">Remarks:</span> {viewHistoryLogin.disbursementDetails.remarks}
                    </div>
                  )}
                </div>
              )}

              {/* Rejection Remarks (if Rejected) */}
              {viewHistoryLogin.rejectionRemarks && (
                <div className="p-4 bg-rose-50/90 rounded-2xl border border-rose-200 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-bold text-rose-950 flex items-center gap-1.5 text-xs">
                      <XCircle className="w-4 h-4 text-rose-600" />
                      <span>File Rejection Details</span>
                    </div>
                    {(viewHistoryLogin.rejectedByName || viewHistoryLogin.rejectedDate) && (
                      <span className="text-[10px] font-semibold text-rose-800 bg-white/80 px-2 py-0.5 rounded-full border border-rose-200">
                        {viewHistoryLogin.rejectedByName ? `By ${viewHistoryLogin.rejectedByName}${viewHistoryLogin.rejectedByRole ? ` (${viewHistoryLogin.rejectedByRole})` : ''}` : 'Rejected'}
                        {viewHistoryLogin.rejectedDate ? ` • ${formatDate(viewHistoryLogin.rejectedDate)}` : ''}
                        {viewHistoryLogin.rejectedTime ? ` at ${viewHistoryLogin.rejectedTime}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="text-rose-900 bg-white/70 p-2.5 rounded-xl border border-rose-200/60 text-xs font-medium">
                    <span className="font-bold">Reason:</span> {viewHistoryLogin.rejectionRemarks}
                  </div>
                </div>
              )}

              {/* Section 3: Follow-up & 2-Day Update History */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <h4 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-slate-400" />
                    <span>Routine Updates & Notes ({(viewHistoryLogin.updates || []).length})</span>
                  </h4>
                  <span className="text-[10px] text-slate-400 italic">2-day reminder cycle</span>
                </div>

                {(viewHistoryLogin.updates || []).length === 0 ? (
                  <div className="text-xs text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-200">
                    No update notes logged yet.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {viewHistoryLogin.updates.map((u, idx) => (
                      <div key={u.id || idx} className="p-3 bg-white rounded-xl border border-slate-200 text-xs shadow-xs space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-semibold text-burgundy-900">{formatDate(u.date)}</span>
                          <span className="text-[10px] bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">by {u.updatedBy || 'RM'}</span>
                        </div>
                        <p className="text-slate-800 leading-relaxed font-medium">{u.note}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="flex items-center justify-between pt-3 border-t border-slate-100 flex-wrap gap-2">
                <div className="text-[11px] text-slate-500 font-medium flex items-center gap-1.5">
                  <span>Customer Logins:</span>
                  <strong className="text-burgundy-900 font-bold bg-burgundy-50 px-2 py-0.5 rounded border border-burgundy-200">
                    {viewCustomerAllLogins.length} {viewCustomerAllLogins.length === 1 ? 'Bank File' : 'Bank Files'}
                  </strong>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setTrackingLogin(viewHistoryLogin)}
                    className="px-3.5 py-2 text-xs font-bold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-xl shadow-xs transition flex items-center gap-1.5"
                    title="Track complete number lifecycle from creation to disbursement/rejection"
                  >
                    <History className="w-3.5 h-3.5 text-amber-900" />
                    <span>Track Full Lifecycle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddModalForCustomer(viewHistoryLogin)}
                    className="px-4 py-2 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl shadow-xs transition flex items-center gap-1.5"
                    title="Add another bank loan file for this customer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Another Bank Login</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewHistoryLogin(null)}
                    className="px-5 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Full Number Lifecycle & Audit Trail Modal */}
      <NumberLifecycleModal
        target={trackingLogin}
        onClose={() => setTrackingLogin(null)}
      />
    </div>
  );
};
