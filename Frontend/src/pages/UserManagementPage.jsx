import React, { useState, useMemo, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useCRM } from '../context/CRMContext';
import { Pagination } from '../components/common/Pagination';
import { FadeArc } from '../components/common/FadeArc';
import { DocumentPreviewModal } from '../components/common/DocumentPreviewModal';
import { formatMobileNumber, matchesMobileSearch, formatDate, formatCurrency, sanitizeMobileInput, toIsoDateString, formatTimeNoSeconds, exportToCSV, isValidIndianMobile, hasAlphaChar, hasAlphanumericChar, isStrongEnoughPassword } from '../utils/formatters';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';
import {
  Users,
  UserPlus,
  UserCog,
  Search,
  Filter,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Edit3,
  Trash2,
  Key,
  Mail,
  Phone,
  Building2,
  Plus,
  X,
  AlertCircle,
  Check,
  LogIn,
  Calendar,
  Clock,
  PhoneCall,
  Briefcase,
  Landmark,
  ArrowLeft,
  Download,
  RotateCcw,
  ChevronRight,
  Activity,
  FileText,
  BadgeCheck,
  RefreshCw,
  Eye,
  Upload
} from 'lucide-react';

export const UserManagementPage = () => {
  const { currentUser, switchUser, showToast, canEditOrDelete } = useAuth();
  const {
    employees = [],
    customers = [],
    activities = [],
    calls = [],
    bankLogins = [],
    attendance = [],
    advanceAmounts = [],
    leaves = [],
    resignations = [],
    auditTrail = [],
    addEmployee,
    updateEmployee,
    deleteEmployee,
    toggleEmployeeStatus,
    refreshMenuData
  } = useCRM();

  useEffect(() => {
    refreshMenuData?.('/users');
  }, [refreshMenuData]);

  const roleLower = String(currentUser?.role || '').toLowerCase().trim();
  const isAdmin = roleLower === 'admin';
  const canInspectDossier = isAdmin || roleLower === 'manager';
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Employee Binary Documents Modal State
  const [docModalUser, setDocModalUser] = useState(null);
  const [userDocs, setUserDocs] = useState([]);
  const [loadingUserDocs, setLoadingUserDocs] = useState(false);
  const [docNameInput, setDocNameInput] = useState('');
  const [docFileInput, setDocFileInput] = useState(null);
  const [uploadingUserDoc, setUploadingUserDoc] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState(null); // { type: 'user' | 'doc', item }
  const [isDeletingConfirm, setIsDeletingConfirm] = useState(false);

  // Queued Documents during "Register New Employee Account"
  const [registerDocName, setRegisterDocName] = useState('');
  const [registerDocFile, setRegisterDocFile] = useState(null);
  const [registerDocDrafts, setRegisterDocDrafts] = useState([]);
  const registerDocFileInputRef = React.useRef(null);
  const editDocFileInputRef = React.useRef(null);

  const handleAddRegisterDoc = async () => {
    const trimmedName = registerDocName.trim();
    if (!trimmedName || !hasAlphanumericChar(trimmedName)) {
      showToast('Please enter a valid Document Name before clicking Add.', 'error');
      return;
    }
    if (!registerDocFile) {
      showToast('Please choose a file before clicking Add.', 'error');
      return;
    }
    if (editingUserId) {
      setUploadingUserDoc(true);
      try {
        const res = await api.users.uploadDocument(editingUserId, {
          docName: trimmedName,
          file: registerDocFile
        });
        if (res && res.success && res.data) {
          setUserDocs(prev => [res.data, ...(prev || [])]);
          setRegisterDocName('');
          setRegisterDocFile(null);
          if (registerDocFileInputRef.current) registerDocFileInputRef.current.value = '';
          showToast('Document saved to database', 'success');
        }
      } catch (err) {
        showToast(err?.message || 'Failed to upload document', 'error');
      } finally {
        setUploadingUserDoc(false);
      }
      return;
    }
    setRegisterDocDrafts(prev => [
      ...prev,
      { key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, docName: trimmedName, file: registerDocFile }
    ]);
    setRegisterDocName('');
    setRegisterDocFile(null);
    if (registerDocFileInputRef.current) registerDocFileInputRef.current.value = '';
  };

  const handleOpenDocsModal = async (emp) => {
    if (!emp?.id) return;
    setDocModalUser(emp);
    setDocNameInput('');
    setDocFileInput(null);
    setUserDocs([]);
    setLoadingUserDocs(true);
    try {
      const res = await api.users.getDocuments(emp.id);
      if (res && res.success && Array.isArray(res.data)) {
        setUserDocs(res.data);
      }
    } catch (err) {
      showToast(err?.message || 'Failed to load employee documents', 'error');
    } finally {
      setLoadingUserDocs(false);
    }
  };

  const handleClosePreview = () => {
    if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    setPreviewDoc(null);
  };

  const handleUploadUserDoc = async (e) => {
    e.preventDefault();
    if (!docModalUser?.id || uploadingUserDoc) return;
    const trimmedName = docNameInput.trim();
    if (!trimmedName || !hasAlphanumericChar(trimmedName)) {
      showToast('Please enter a valid Document Name.', 'error');
      return;
    }
    if (!docFileInput) {
      showToast('Please select a file to upload.', 'error');
      return;
    }
    setUploadingUserDoc(true);
    try {
      const res = await api.users.uploadDocument(docModalUser.id, {
        docName: trimmedName,
        file: docFileInput
      });
      if (res && res.success && res.data) {
        setUserDocs(prev => [res.data, ...(prev || [])]);
        setDocNameInput('');
        setDocFileInput(null);
        if (editDocFileInputRef.current) editDocFileInputRef.current.value = '';
        e.target.reset();
        showToast('Document saved to database', 'success');
      }
    } catch (err) {
      showToast(err?.message || 'Failed to upload document', 'error');
    } finally {
      setUploadingUserDoc(false);
    }
  };

  const handleViewUserDoc = async (doc, targetUserIdOverride = null) => {
    const targetId = targetUserIdOverride || docModalUser?.id || editingUserId;
    if (!targetId || !doc?.id) return;
    setPreviewLoading(true);
    try {
      const { blob, contentType } = await api.users.fetchDocumentBlob(targetId, doc.id);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewDoc({
        id: doc.id,
        ownerUserId: targetId,
        name: doc.docName || doc.fileName || 'Document',
        fileName: doc.fileName || doc.docName || 'document',
        mimeType: contentType || doc.mimeType || 'application/octet-stream',
        objectUrl,
        url: objectUrl,
        blob
      });
    } catch (err) {
      showToast(err?.message || 'Failed to load document preview', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadUserDoc = async (doc, targetUserIdOverride = null) => {
    const targetId = targetUserIdOverride || doc?.ownerUserId || docModalUser?.id || editingUserId;
    if (!targetId || !doc?.id) return;
    try {
      const { blob } = await api.users.fetchDocumentBlob(targetId, doc.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName || doc.docName || 'document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err?.message || 'Failed to download document', 'error');
    }
  };

  const handleDeleteUserDoc = (doc, targetUserIdOverride = null) => {
    const targetId = targetUserIdOverride || docModalUser?.id || editingUserId;
    if (!isAdmin || !targetId || !doc?.id) return;
    setConfirmDeleteTarget({ type: 'doc', item: doc, ownerUserId: targetId });
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget || isDeletingConfirm) return;
    setIsDeletingConfirm(true);
    try {
      if (confirmDeleteTarget.type === 'user') {
        await deleteEmployee(confirmDeleteTarget.item.id);
      } else if (confirmDeleteTarget.type === 'doc') {
        const ownerId = confirmDeleteTarget.ownerUserId || docModalUser?.id || editingUserId;
        if (ownerId) {
          await api.users.deleteDocument(ownerId, confirmDeleteTarget.item.id);
          setUserDocs(prev => (prev || []).filter(d => d.id !== confirmDeleteTarget.item.id));
          showToast('Document deleted', 'info');
        }
      }
      setConfirmDeleteTarget(null);
    } catch (err) {
      showToast(err?.message || 'Failed to delete', 'error');
    } finally {
      setIsDeletingConfirm(false);
    }
  };

  // Sub-tabs for Admin: 'accounts' (Directory & Create Users) vs 'activities' (Employee Work Dossier)
  const [activeAdminTab, setActiveAdminTab] = useState('accounts');

  // ========================================================
  // EMPLOYEE WORK & DAILY ACTIVITIES STATE
  // ========================================================
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [dossierSearch, setDossierSearch] = useState('');
  const [dossierRoleFilter, setDossierRoleFilter] = useState('ALL');

  // Date Range Filters for Employee Work Inspection
  const nowDate = new Date();
  const todayIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
  const monthStartIso = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-01`;
  const [startDateFilter, setStartDateFilter] = useState(monthStartIso);
  const [endDateFilter, setEndDateFilter] = useState(todayIso);
  const [datePreset, setDatePreset] = useState('month'); // 'today' | 'month' | 'all' | 'custom'
  const [categoryFilter, setCategoryFilter] = useState('All'); // 'All' | 'Phone Call' | 'Field Activity' | 'Bank File Login' | 'Attendance Punch'
  const [actionSearch, setActionSearch] = useState('');

  // Handle Quick Date Presets
  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    const now = new Date();
    const toLocalIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const todayStr = toLocalIso(now);

    if (preset === 'today') {
      setStartDateFilter(todayStr);
      setEndDateFilter(todayStr);
    } else if (preset === 'month') {
      const startOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      setStartDateFilter(startOfMonth);
      setEndDateFilter(todayStr);
    } else if (preset === 'all') {
      setStartDateFilter('');
      setEndDateFilter('');
    }
  };

  const resetDossierFilters = () => {
    applyDatePreset('month');
    setCategoryFilter('All');
    setActionSearch('');
  };

  // Filtered employees in Search Dossier view
  const matchingDossierEmployees = useMemo(() => {
    return employees.filter(emp => {
      const q = dossierSearch.toLowerCase().trim();
      const matchesSearch =
        !q ||
        emp.name?.toLowerCase().includes(q) ||
        emp.id?.toLowerCase().includes(q) ||
        emp.email?.toLowerCase().includes(q) ||
        matchesMobileSearch(emp.mobile, dossierSearch);

      const matchesRole = dossierRoleFilter === 'ALL' || emp.role === dossierRoleFilter;
      return matchesSearch && matchesRole;
    });
  }, [employees, dossierSearch, dossierRoleFilter]);

  // Combine and normalize all actions done by the selected employee
  const employeeActions = useMemo(() => {
    if (!selectedEmployee) return [];
    const empId = selectedEmployee.id;
    const empName = selectedEmployee.name?.toLowerCase().trim();

    const items = [];

    const normalizeActionDate = (val) => {
      if (!val) return '';
      const iso = toIsoDateString(val);
      if (iso) return iso;
      const str = String(val).trim();
      return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : str;
    };

    // 1. Phone Calls Logged
    (calls || []).forEach(c => {
      if (c.employeeId === empId || (empName && c.employeeName?.toLowerCase().includes(empName))) {
        items.push({
          id: c.id || `call-${c.callDate}-${c.callTime}`,
          category: 'Phone Call',
          date: normalizeActionDate(c.callDate),
          time: c.callTime || '10:00 AM',
          title: `Call with ${c.customerName || 'Client'}`,
          customerName: c.customerName,
          mobile: c.mobile,
          status: c.outcome || 'Completed',
          duration: c.duration,
          details: c.remarks || 'No discussion notes provided.',
          reminderDate: c.reminderDate,
          icon: 'phone',
          badgeColor: c.outcome === 'OK' || c.outcome === 'Interested' ? 'emerald' : c.outcome === 'Reminder' ? 'amber' : 'slate'
        });
      }
    });

    // 2. Field Sales & Daily Activities Logged
    (activities || []).forEach(a => {
      if (
        a.submittedBy === empId ||
        a.employeeId === empId ||
        (empName && (a.submittedByName?.toLowerCase().includes(empName) || a.employeeName?.toLowerCase().includes(empName)))
      ) {
        items.push({
          id: a.id || `act-${a.submissionDate || a.date}-${a.submissionTime || a.time}`,
          category: 'Field Activity',
          date: normalizeActionDate(a.submissionDate || a.date),
          time: a.submissionTime || a.time || '11:00 AM',
          title: `${a.activityType || 'Field Activity'}: ${a.customerName || 'Business Contact'}`,
          customerName: a.customerName,
          mobile: a.mobile,
          location: a.location || a.city || a.state,
          status: a.status || 'Saved',
          details: a.remarks || `Classified into ${a.classifiedTo || 'CRM Database'}.`,
          customerType: a.customerType || (String(a.classifiedTo || '').toLowerCase().includes('unknown') ? 'unknown' : 'known'),
          loanAmount: a.loanAmount,
          icon: 'briefcase',
          badgeColor: 'indigo'
        });
      }
    });

    // 3. Bank Logins Logged / Managed
    (bankLogins || []).forEach(b => {
      if (
        b.submittedBy === empId ||
        b.createdBy === empId ||
        b.assignedRMId === empId ||
        (empName && (b.submittedByName?.toLowerCase().includes(empName) || b.createdByName?.toLowerCase().includes(empName) || b.assignedRMName?.toLowerCase().includes(empName)))
      ) {
        items.push({
          id: b.id || `login-${b.loginDate}`,
          category: 'Bank File Login',
          date: normalizeActionDate(b.loginDate),
          time: b.loginTime || '12:00 PM',
          title: `Bank Login: ${b.bankName || 'Partner Bank'} - ${formatCurrency(b.loanAmount || 0)}`,
          customerName: b.customerName,
          mobile: b.mobile,
          status: b.status || 'In Progress',
          details: `Loan Type: ${b.loanType || 'Business Loan'} • Bank Application Ref: ${b.bankId || 'N/A'}${b.updates?.length ? ` • Latest Note: "${b.updates[b.updates.length - 1].note}"` : ''}`,
          loanAmount: b.loanAmount,
          icon: 'building',
          badgeColor: b.status === 'Disbursed' ? 'emerald' : b.status === 'Rejected' ? 'rose' : 'blue'
        });
      }
    });

    // 4. Attendance In-Times
    (attendance || []).forEach(att => {
      if (att.employeeId === empId) {
        let isoDate = att.date;
        if (/^\d{2}-\d{2}-\d{4}$/.test(att.date)) {
          const [d, m, y] = att.date.split('-');
          isoDate = `${y}-${m}-${d}`;
        }
        items.push({
          id: att.id || `att-${att.date}`,
          category: 'Attendance Punch',
          date: isoDate,
          displayDate: att.date,
          time: att.inTime || '09:00 AM',
          title: `Daily Attendance In-Time Registered`,
          customerName: null,
          mobile: null,
          status: att.status || 'Present',
          details: `Punch mode: ${att.punchMode || att.method || 'Web In-Punch'} • Timestamp recorded at ${att.inTime || '09:30 AM'}`,
          icon: 'clock',
          badgeColor: 'teal'
        });
      }
    });

    // 5. Audit Trail & Stage Transitions
    (auditTrail || []).forEach(aud => {
      if (aud.actorId === empId || (empName && aud.actorName?.toLowerCase().includes(empName))) {
        items.push({
          id: aud.id || `aud-${aud.date}-${aud.time}`,
          category: 'CRM Action',
          date: normalizeActionDate(aud.date),
          time: aud.time || '01:00 PM',
          title: `${aud.action || 'CRM Event'}: ${aud.stage || 'Pipeline'}`,
          customerName: aud.customerName,
          mobile: aud.mobile,
          status: aud.toStatus || aud.action || 'Updated',
          details: aud.details || aud.reason || `Action recorded in stage ${aud.stage}`,
          icon: 'shield',
          badgeColor: 'purple'
        });
      }
    });

    // Sort descending by date and time
    return items.sort((a, b) => {
      const dtA = `${a.date || '1970-01-01'} ${a.time || '00:00'}`;
      const dtB = `${b.date || '1970-01-01'} ${b.time || '00:00'}`;
      return dtB.localeCompare(dtA);
    });
  }, [selectedEmployee, calls, activities, bankLogins, attendance, auditTrail]);

  // Filter actions by Date Range, Category & Action Search
  const filteredEmployeeActions = useMemo(() => {
    return employeeActions.filter(item => {
      if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
      if (startDateFilter && item.date && item.date < startDateFilter) return false;
      if (endDateFilter && item.date && item.date > endDateFilter) return false;
      if (actionSearch.trim()) {
        const q = actionSearch.toLowerCase();
        const matchTitle = item.title?.toLowerCase().includes(q);
        const matchCust = item.customerName?.toLowerCase().includes(q);
        const matchMob = item.mobile?.includes(q);
        const matchDetails = item.details?.toLowerCase().includes(q);
        if (!matchTitle && !matchCust && !matchMob && !matchDetails) return false;
      }
      return true;
    });
  }, [employeeActions, categoryFilter, startDateFilter, endDateFilter, actionSearch]);

  const isSelectedRM = ['rm', 'relationship manager'].includes(String(selectedEmployee?.role || '').toLowerCase().trim());
  const isSelectedSalesManager = ['sales manager', 'field sales manager', 'sm'].includes(String(selectedEmployee?.role || '').toLowerCase().trim());

  // Role-specific KPI summary counts (RM call outcomes / Sales Manager daily activities known & unknown + shared ops/HR counts)
  const employeePeriodSummary = useMemo(() => {
    if (!selectedEmployee || (!isSelectedRM && !isSelectedSalesManager)) return null;
    const empId = selectedEmployee.id;
    const empName = selectedEmployee.name?.toLowerCase().trim();

    const toActionIso = (val) => {
      if (!val) return '';
      const iso = toIsoDateString(val);
      if (iso) return iso;
      const str = String(val).trim();
      return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : '';
    };

    const inSelectedPeriod = (val) => {
      const iso = toActionIso(val);
      if (startDateFilter && iso && iso < startDateFilter) return false;
      if (endDateFilter && iso && iso > endDateFilter) return false;
      return true;
    };

    const matchesEmp = (rec) =>
      rec?.employeeId === empId ||
      (empName && rec?.employeeName?.toLowerCase().includes(empName));

    const phoneCallActions = filteredEmployeeActions.filter(a => a.category === 'Phone Call');
    const okCalls = phoneCallActions.filter(a => a.status === 'OK' || a.status === 'Interested').length;
    const reminderCalls = phoneCallActions.filter(a => a.status === 'Reminder').length;
    const notAttendCalls = phoneCallActions.filter(a => a.status === 'Not Attend').length;
    const noNeedCalls = phoneCallActions.filter(a => a.status === 'No Need').length;
    const fieldVisitCalls = phoneCallActions.filter(a => a.status === 'Field Visit').length;

    const fieldActivityActions = filteredEmployeeActions.filter(a => a.category === 'Field Activity');
    const unknownActivitiesCount = fieldActivityActions.filter(a => a.customerType === 'unknown').length;
    const knownActivitiesCount = fieldActivityActions.length - unknownActivitiesCount;

    const bankLoginsCount = filteredEmployeeActions.filter(a => a.category === 'Bank File Login').length;
    const attendancePunchesCount = filteredEmployeeActions.filter(a => a.category === 'Attendance Punch').length;

    const empAdvances = (advanceAmounts || []).filter(
      a => matchesEmp(a) && inSelectedPeriod(a.requestDate || a.createdAt)
    );
    const advancesCount = empAdvances.length;
    const advancesTotalAmount = empAdvances.reduce(
      (sum, a) => sum + (Number(a.approvedAmount ?? a.requestedAmount) || 0),
      0
    );

    const empLeaves = (leaves || []).filter(
      l => matchesEmp(l) && inSelectedPeriod(l.startDate || l.appliedOn || l.requestedAt || l.createdAt)
    );
    const leavesCount = empLeaves.length;
    const leavesTotalDays = empLeaves.reduce(
      (sum, l) => sum + (Number(l.daysCount) || 1),
      0
    );

    const empResignations = (resignations || []).filter(
      r => matchesEmp(r) && inSelectedPeriod(r.resignationDate || r.createdAt)
    );
    const resignationsCount = empResignations.length;

    return {
      totalCalls: phoneCallActions.length,
      okCalls,
      reminderCalls,
      notAttendCalls,
      noNeedCalls,
      fieldVisitCalls,
      totalDailyActivities: fieldActivityActions.length,
      knownActivitiesCount,
      unknownActivitiesCount,
      bankLoginsCount,
      attendancePunchesCount,
      advancesCount,
      advancesTotalAmount,
      leavesCount,
      leavesTotalDays,
      resignationsCount
    };
  }, [selectedEmployee, isSelectedRM, isSelectedSalesManager, filteredEmployeeActions, advanceAmounts, leaves, resignations, startDateFilter, endDateFilter]);

  // Group actions by Day
  const actionsGroupedByDay = useMemo(() => {
    const map = {};
    filteredEmployeeActions.forEach(act => {
      const dayKey = act.date || 'Unspecified Date';
      if (!map[dayKey]) map[dayKey] = [];
      map[dayKey].push(act);
    });
    return Object.entries(map).sort(([dA], [dB]) => dB.localeCompare(dA));
  }, [filteredEmployeeActions]);

  // Export Work Audit to CSV
  const handleExportEmployeeWork = () => {
    if (!selectedEmployee || filteredEmployeeActions.length === 0) return;
    const rows = filteredEmployeeActions.map(a => ({
      'Employee ID': selectedEmployee.id,
      'Employee Name': selectedEmployee.name,
      'Role': selectedEmployee.role,
      'Date (DD-MM-YYYY)': formatDate(a.date),
      'Time': a.time,
      'Category': a.category,
      'Activity Title': a.title,
      'Customer / Client': a.customerName || '-',
      'Mobile Contact': a.mobile || '-',
      'Status / Outcome': a.status,
      'Duration': a.duration || '-',
      'Details / Remarks': a.details
    }));
    const filename = `${(selectedEmployee.name || selectedEmployee.id || 'Employee').replace(/\s+/g, '_')}_Daily_Work_Report_${startDateFilter || 'All'}_to_${endDateFilter || 'All'}.csv`;
    exportToCSV(rows, filename);
  };

  // ========================================================
  // USER MANAGEMENT / ACCOUNTS STATE (Original Form State)
  // ========================================================
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);

  const initialForm = {
    id: '',
    name: '',
    role: 'RM',
    title: '',
    department: 'Telecalling & Client Relations',
    location: '',
    email: '',
    mobile: '',
    password: '',
    status: 'Active',
    resignationDate: ''
  };

  const [formData, setFormData] = useState(initialForm);
  const [isEmailManuallyEdited, setIsEmailManuallyEdited] = useState(false);
  const [formErrors, setFormErrors] = useState({});

  const clearFieldError = (field) => {
    setFormErrors(prev => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const buildEmailFromName = (fullName) => {
    const slug = String(fullName || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\s.]/g, '')
      .replace(/\s+/g, '.')
      .replace(/\.+/g, '.')
      .replace(/^\.|\.$/g, '');
    return slug ? `${slug}@rajalakshmy.com` : '';
  };

  const handleOpenAddModal = () => {
    setEditingUserId(null);
    setIsEmailManuallyEdited(false);
    setFormErrors({});
    let maxNum = 0;
    (employees || []).forEach(e => {
      const m = e.id?.match(/^EMP(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    });
    const nextNum = maxNum + 1;
    const generatedId = `EMP${String(nextNum).padStart(3, '0')}`;
    setFormData({
      ...initialForm,
      id: generatedId,
      title: 'Relationship Manager',
      email: '',
      password: ''
    });
    setRegisterDocName('');
    setRegisterDocFile(null);
    setRegisterDocDrafts([]);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = async (emp) => {
    if (!canEditOrDelete) {
      showToast('Permission denied: Only Admin and Ops roles can edit staff profiles.', 'error');
      return;
    }
    setEditingUserId(emp.id);
    setFormErrors({});
    setFormData({
      id: emp.id,
      name: emp.name,
      role: emp.role || 'RM',
      title: emp.title || '',
      department: emp.department || '',
      location: emp.location || '',
      email: emp.email || '',
      mobile: emp.mobile ? sanitizeMobileInput(emp.mobile) : '',
      password: emp.password || '',
      status: emp.status || 'Active',
      resignationDate: emp.resignationDate ? String(emp.resignationDate).slice(0, 10) : ''
    });
    setRegisterDocName('');
    setRegisterDocFile(null);
    setRegisterDocDrafts([]);
    setUserDocs([]);
    setIsModalOpen(true);
    setLoadingUserDocs(true);
    try {
      const res = await api.users.getDocuments(emp.id);
      if (res && res.success && Array.isArray(res.data)) {
        setUserDocs(res.data);
      }
    } catch {
      // ignore if user has no docs yet
    } finally {
      setLoadingUserDocs(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const mobileDigits = sanitizeMobileInput(formData.mobile);
    const errors = {};

    const trimmedId = String(formData.id || '').trim().toUpperCase();
    if (!trimmedId) {
      errors.id = 'Employee ID is required';
    } else if (!editingUserId && !/^[A-Z][A-Z0-9_-]{2,14}$/.test(trimmedId)) {
      errors.id = 'Employee ID must be 3–15 characters, start with a letter, and use only letters, numbers, - or _';
    } else if (!editingUserId && (employees || []).some(emp => String(emp.id || '').trim().toUpperCase() === trimmedId)) {
      errors.id = `Employee ID "${trimmedId}" already exists`;
    }
    if (!formData.role) errors.role = 'System Role is required';
    const trimmedName = String(formData.name || '').trim();
    if (!trimmedName) {
      errors.name = 'Employee Full Name is required';
    } else if (!/^[A-Za-z][A-Za-z\s.]*$/.test(trimmedName)) {
      errors.name = 'Please enter a valid alphabetic name (letters, spaces, and initials only)';
    }
    if (!formData.title?.trim() || !hasAlphaChar(formData.title)) {
      errors.title = 'Please enter a valid Designation / Title';
    }
    if (!formData.department?.trim() || !hasAlphaChar(formData.department)) {
      errors.department = 'Please enter a valid Department';
    }
    if (!mobileDigits) {
      errors.mobile = 'Mobile Phone is required';
    } else if (!isValidIndianMobile(mobileDigits)) {
      errors.mobile = 'Please enter a valid 10-digit Indian mobile number (starting with 6-9)';
    } else {
      const dupEmp = (employees || []).find(
        emp => emp.id !== editingUserId && sanitizeMobileInput(emp.mobile) === mobileDigits
      );
      if (dupEmp) {
        errors.mobile = `Mobile number is already registered to ${dupEmp.name} (${dupEmp.id})`;
      }
    }
    if (!formData.status) errors.status = 'Account Status is required';
    if (isAdmin && formData.status === 'Inactive' && !String(formData.resignationDate || '').trim()) {
      errors.resignationDate = 'Resignation Date is required when status is Inactive';
    }
    const trimmedPassword = String(formData.password || '').trim();
    if (!editingUserId) {
      if (!trimmedPassword) {
        errors.password = 'Login Password is required';
      } else if (!isStrongEnoughPassword(trimmedPassword)) {
        errors.password = 'Password must be at least 6 characters with at least 1 letter and 1 number';
      }
    } else if (trimmedPassword && !isStrongEnoughPassword(trimmedPassword)) {
      errors.password = 'Password must be at least 6 characters with at least 1 letter and 1 number';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      showToast(
        errors.id ||
        errors.role ||
        errors.name ||
        errors.title ||
        errors.department ||
        errors.mobile ||
        errors.status ||
        errors.resignationDate ||
        errors.password ||
        'Please fill in all mandatory fields',
        'error'
      );
      return;
    }

    setFormErrors({});
    const formattedMobile = formData.mobile.trim() ? formatMobileNumber(formData.mobile.trim()) : '';

    if (editingUserId) {
      const updatePayload = {
        name: formData.name.trim(),
        role: formData.role,
        title: formData.title.trim(),
        department: formData.department.trim(),
        location: formData.location.trim(),
        email: formData.email.trim(),
        mobile: formattedMobile,
        status: formData.status,
        resignationDate: formData.status === 'Inactive' ? (formData.resignationDate || null) : null
      };
      if (formData.password && formData.password.trim()) {
        updatePayload.password = formData.password.trim();
      }
      const ok = await updateEmployee(editingUserId, updatePayload);
      if (ok) {
        setIsModalOpen(false);
      }
    } else {
      const newUserId = formData.id.trim().toUpperCase();
      const res = await addEmployee({
        id: newUserId,
        name: formData.name.trim(),
        role: formData.role,
        title: formData.title.trim() || `${formData.role} Specialist`,
        department: formData.department.trim(),
        location: formData.location?.trim() || '',
        email: formData.email.trim() || buildEmailFromName(formData.name),
        mobile: formattedMobile,
        password: formData.password.trim(),
        status: formData.status,
        resignationDate: formData.status === 'Inactive' ? (formData.resignationDate || null) : null
      });
      if (res?.success) {
        const docsToUpload = [...registerDocDrafts];
        if (registerDocName.trim() && hasAlphanumericChar(registerDocName.trim()) && registerDocFile) {
          docsToUpload.push({ docName: registerDocName.trim(), file: registerDocFile });
        }
        let uploadedCount = 0;
        for (const d of docsToUpload) {
          try {
            const upRes = await api.users.uploadDocument(res?.data?.id || newUserId, {
              docName: d.docName,
              file: d.file
            });
            if (upRes?.success) uploadedCount += 1;
          } catch (upErr) {
            showToast(upErr?.message || `Failed to upload ${d.docName}`, 'error');
          }
        }
        if (uploadedCount > 0) {
          showToast(`Saved ${uploadedCount} employee document${uploadedCount > 1 ? 's' : ''} to database`, 'success');
        }
        setRegisterDocName('');
        setRegisterDocFile(null);
        setRegisterDocDrafts([]);
        setIsModalOpen(false);
      }
    }
  };

  const handleDelete = (emp) => {
    if (!canEditOrDelete) {
      showToast('Permission denied: Only Admin and Ops roles can delete staff accounts.', 'error');
      return;
    }
    if (emp.id === 'admin' || emp.id === currentUser?.id) {
      showToast('Primary Admin or your active account cannot be deleted', 'error');
      return;
    }
    setConfirmDeleteTarget({ type: 'user', item: emp });
  };

  // Role Color Badges
  const getRoleBadge = (role) => {
    switch (role) {
      case 'Admin':
        return 'bg-purple-100 text-purple-900 border-purple-200';
      case 'Manager':
        return 'bg-blue-100 text-blue-900 border-blue-200';
      case 'RM':
        return 'bg-emerald-100 text-emerald-900 border-emerald-200';
      case 'Sales Manager':
        return 'bg-amber-100 text-amber-900 border-amber-200';
      case 'Ops':
        return 'bg-indigo-100 text-indigo-900 border-indigo-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  // Filtered employees for Accounts table
  const filteredEmployees = useMemo(() => {
    return employees.filter(emp => {
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch =
        !q ||
        emp.name?.toLowerCase().includes(q) ||
        emp.id?.toLowerCase().includes(q) ||
        emp.email?.toLowerCase().includes(q) ||
        matchesMobileSearch(emp.mobile, searchQuery) ||
        emp.department?.toLowerCase().includes(q) ||
        emp.role?.toLowerCase().includes(q);

      const matchesRole = selectedRoleFilter === 'ALL' || emp.role === selectedRoleFilter;
      const matchesStatus = selectedStatusFilter === 'ALL' || emp.status === selectedStatusFilter;

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [employees, searchQuery, selectedRoleFilter, selectedStatusFilter]);

  // Server-side Pagination for Accounts table (15 items per page, calls API on page change)
  const {
    rows: paginatedEmployees,
    totalItems: serverTotalEmployees,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    loading,
    reload
  } = useServerPagination(api.users.getAll, {
    pageSize: 15,
    params: {
      role: selectedRoleFilter !== 'ALL' ? selectedRoleFilter : undefined,
      status: selectedStatusFilter !== 'ALL' ? selectedStatusFilter : undefined,
      search: searchQuery.trim() || undefined
    },
    syncKey: employees.length,
    domains: ['users']
  });

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white font-corporate">
            {isAdmin ? 'User Management & Employee Directory' : 'Staff Directory & Access Control'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start md:self-auto">
          <button
            type="button"
            onClick={async () => {
              setIsRefreshing(true);
              try {
                await Promise.all([reload(), refreshMenuData?.('/users')]);
              } finally {
                setIsRefreshing(false);
              }
            }}
            disabled={isRefreshing || loading}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-60"
            title="Refresh staff directory"
          >
            {(isRefreshing || loading) ? (
              <FadeArc className="w-3.5 h-3.5 text-gold-300" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-gold-300" />
            )}
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          {/* Actions for Admin */}
          {isAdmin && (
            <button
              type="button"
              onClick={handleOpenAddModal}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-md transition"
            >
              <UserPlus className="w-4 h-4" />
              <span>Create User</span>
            </button>
          )}

          {/* Tab Switcher for Admin, Ops & Manager */}
          {canInspectDossier && (
            <div className="flex items-center gap-2 bg-black/30 p-1.5 rounded-2xl border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setActiveAdminTab('accounts');
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                  activeAdminTab === 'accounts'
                    ? 'bg-gold-500 text-amber-950 shadow-md'
                    : 'text-white/80 hover:bg-white/10'
                }`}
              >
                <UserCog className="w-4 h-4" />
                <span>User Accounts Directory</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveAdminTab('activities');
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 ${
                  activeAdminTab === 'activities'
                    ? 'bg-gold-500 text-amber-950 shadow-md'
                    : 'text-white/80 hover:bg-white/10'
                }`}
              >
                <Activity className="w-4 h-4" />
                <span>Employee Work Dossier</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ======================================================== */}
      {/* VIEW 1: EMPLOYEE WORK DOSSIER                            */}
      {/* ======================================================== */}
      {canInspectDossier && activeAdminTab === 'activities' && (
        <div className="space-y-6">
          {!selectedEmployee ? (
            /* SUB-VIEW 1A: SEARCH & SELECT EMPLOYEE */
            <div className="space-y-6">
              {/* Search & Filter Toolbar */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 font-corporate flex items-center gap-2">
                      <Search className="w-4 h-4 text-burgundy-900" />
                      <span>Search Employee</span>
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Search by user name, employee ID, mobile number, or email to inspect daily work details
                    </p>
                  </div>
                  <span className="text-xs font-bold text-burgundy-900 bg-burgundy-50 px-3 py-1 rounded-full border border-burgundy-200 self-start">
                    {matchingDossierEmployees.length} Employee{matchingDossierEmployees.length !== 1 ? 's' : ''} Found
                  </span>
                </div>

                {/* Big Search Input */}
                <div className="relative">
                  <Search className="absolute left-3.5 top-3 w-5 h-5 text-slate-600" />
                  <input
                    type="text"
                    placeholder="Search by User Name, Employee ID (e.g. EMP004), Mobile (+91...), or Email..."
                    value={dossierSearch}
                    onChange={(e) => setDossierSearch(e.target.value)}
                    className="w-full rounded-xl border-2 border-slate-200 py-2.5 pl-11 pr-10 text-sm focus:border-burgundy-900 focus:outline-none transition shadow-inner font-medium"
                    autoFocus
                  />
                  {dossierSearch && (
                    <button
                      type="button"
                      onClick={() => setDossierSearch('')}
                      className="absolute right-3.5 top-3 text-slate-600 hover:text-slate-600"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {/* Role Filter Pills */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs font-bold text-slate-500 mr-1 flex items-center gap-1">
                    <Filter className="w-3.5 h-3.5 text-slate-600" /> Role:
                  </span>
                  {['ALL', 'RM', 'Sales Manager', 'Ops'].map(role => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setDossierRoleFilter(role)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                        dossierRoleFilter === role
                          ? 'bg-burgundy-900 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {role === 'ALL' ? 'All Roles' : role}
                    </button>
                  ))}
                </div>
              </div>

              {/* Employee Cards Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {matchingDossierEmployees.length === 0 ? (
                  <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500">
                    <Users className="w-12 h-12 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-bold text-slate-800">No matching employees found</p>
                    <p className="text-xs text-slate-600 mt-1">Try refining your search keyword or selecting a different role filter.</p>
                  </div>
                ) : (
                  matchingDossierEmployees.map(emp => {
                    const empRoleLower = String(emp.role || '').toLowerCase().trim();
                    const isEmpRM = ['rm', 'relationship manager'].includes(empRoleLower);
                    const isEmpSM = ['sales manager', 'field sales manager', 'sm'].includes(empRoleLower);
                    const empCalls = calls.filter(c => c.employeeId === emp.id);
                    const empCallsCount = empCalls.length;
                    const empActivities = activities.filter(a => a.submittedBy === emp.id || a.employeeId === emp.id);
                    const empActCount = empActivities.length;
                    const empUnknownActCount = empActivities.filter(a => a.customerType === 'unknown' || String(a.classifiedTo || '').toLowerCase().includes('unknown')).length;
                    const empKnownActCount = empActCount - empUnknownActCount;
                    const empLoginsCount = bankLogins.filter(b => b.submittedBy === emp.id || b.createdBy === emp.id || b.assignedRMId === emp.id).length;
                    const empPunchCount = attendance.filter(att => att.employeeId === emp.id).length;
                    const empAdvCount = advanceAmounts.filter(a => a.employeeId === emp.id).length;
                    const empLeaveCount = leaves.filter(l => l.employeeId === emp.id).length;
                    const empResigCount = resignations.filter(r => r.employeeId === emp.id).length;

                    return (
                      <div
                        key={emp.id}
                        onClick={() => {
                          setSelectedEmployee(emp);
                          applyDatePreset('month');
                        }}
                        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow-md hover:border-gold-300 transition cursor-pointer flex flex-col justify-between group transform active:scale-98"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-burgundy-900 to-burgundy-950 text-gold-300 font-black text-base shadow-md group-hover:scale-105 transition-transform">
                                {emp.name?.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <h4 className="text-sm font-extrabold text-slate-900 group-hover:text-burgundy-900 transition flex items-center gap-1.5">
                                  <span>{emp.name}</span>
                                </h4>
                                <span className="font-mono text-xs font-bold text-burgundy-800 block">
                                  {emp.id}
                                </span>
                              </div>
                            </div>
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getRoleBadge(emp.role)}`}>
                              {emp.role}
                            </span>
                          </div>

                          <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                            <div className="flex items-center gap-2">
                              <Briefcase className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                              <span className="truncate">{emp.title || 'Staff Specialist'}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Phone className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                              <span className="font-mono font-semibold text-slate-800">{formatMobileNumber(emp.mobile)}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Mail className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                              <span className="truncate text-slate-500">{emp.email}</span>
                            </div>
                          </div>
                        </div>

                        {/* Quick Activity Preview Badges */}
                        <div className="mt-5 pt-3 border-t border-slate-100">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 mb-2">
                            <span className="shrink-0">Logged Actions:</span>
                            <span className="font-bold text-slate-800 text-right">
                              {isEmpRM
                                ? `${empCallsCount} calls • ${empLoginsCount} logins • ${empPunchCount} punches • ${empAdvCount} adv • ${empLeaveCount} leaves • ${empResigCount} resig`
                                : isEmpSM
                                ? `${empActCount} activities (${empKnownActCount} known / ${empUnknownActCount} unknown) • ${empLoginsCount} logins • ${empPunchCount} punches • ${empAdvCount} adv • ${empLeaveCount} leaves • ${empResigCount} resig`
                                : `${empCallsCount} calls • ${empActCount} activities • ${empLoginsCount} logins`}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="w-full py-2 px-3 rounded-xl bg-slate-50 group-hover:bg-burgundy-900 group-hover:text-white text-burgundy-900 font-bold text-xs transition flex items-center justify-center gap-1.5 shadow-xs"
                          >
                            <span>Inspect Daily Work & Activities</span>
                            <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* SUB-VIEW 1B: DETAILED WORK & ACTIVITY TIMELINE FOR SELECTED EMPLOYEE */
            <div className="space-y-6">
              {/* Back Bar & Employee Profile Card */}
              <div className="rounded-2xl border-2 border-gold-300 bg-gradient-to-br from-white via-gold-50/20 to-[#FAF6EF] p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gold-200">
                  <button
                    type="button"
                    onClick={() => setSelectedEmployee(null)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 transition shadow-xs"
                  >
                    <ArrowLeft className="w-4 h-4 text-burgundy-900" />
                    <span>Back to Employee Search</span>
                  </button>
                </div>

                {/* Profile Header Details */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-burgundy-900 to-burgundy-950 text-gold-300 font-black text-xl shadow-lg">
                      {selectedEmployee.name?.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-xl font-extrabold text-slate-900 font-corporate">
                          {selectedEmployee.name}
                        </h3>
                        <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${getRoleBadge(selectedEmployee.role)}`}>
                          {selectedEmployee.role}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-burgundy-900 font-mono mt-0.5">
                        Employee ID: {selectedEmployee.id} • {selectedEmployee.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {selectedEmployee.department}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-medium bg-white p-3 rounded-xl border border-gold-200 shadow-inner">
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <Phone className="w-4 h-4 text-burgundy-900" />
                      <span className="font-mono font-bold">{formatMobileNumber(selectedEmployee.mobile)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-700">
                      <Mail className="w-4 h-4 text-burgundy-900" />
                      <span>{selectedEmployee.email}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <BadgeCheck className="w-4 h-4 text-emerald-600" />
                      <span className="font-bold text-emerald-700">{selectedEmployee.status || 'Active'}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* DATE RANGE SELECTOR & WORK FILTERS */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-burgundy-900" />
                      <span>Date Range & Activity Filter</span>
                    </h4>
                    <p className="text-xs text-slate-500">
                      Select date range to inspect everything {selectedEmployee.name} has performed on every day
                    </p>
                  </div>

                  {/* Preset Pills & Reset */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: 'today', label: 'Today' },
                      { id: 'month', label: 'This Month' },
                      { id: 'all', label: 'All Time' }
                    ].map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyDatePreset(p.id)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                          datePreset === p.id
                            ? 'bg-burgundy-900 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                    {(datePreset !== 'month' || categoryFilter !== 'All' || actionSearch.trim()) && (
                      <button
                        type="button"
                        onClick={resetDossierFilters}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition shadow-xs cursor-pointer"
                        title="Reset filters to This Month"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Date Inputs & Search Row */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1 border-t border-slate-100">
                  {/* From Date */}
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">From Date</label>
                    <input
                      type="date"
                      value={startDateFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStartDateFilter(val);
                        if (val && endDateFilter && endDateFilter < val) {
                          setEndDateFilter(val);
                        }
                        setDatePreset('custom');
                      }}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>

                  {/* To Date */}
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">To Date</label>
                    <input
                      type="date"
                      min={startDateFilter || undefined}
                      value={endDateFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEndDateFilter(startDateFilter && val && val < startDateFilter ? startDateFilter : val);
                        setDatePreset('custom');
                      }}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>

                  {/* Category Filter */}
                  <div className="sm:col-span-3">
                    <label htmlFor="user-mgmt-category-filter" className="block text-[10px] font-bold text-slate-600 uppercase mb-1">Activity Type</label>
                    <select
                      id="user-mgmt-category-filter"
                      aria-label="Filter by activity type"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 font-medium text-slate-800"
                    >
                      <option value="All">All Activity Types</option>
                      <option value="Phone Call">Phone Calls (Telecalling)</option>
                      <option value="Field Activity">Field Activities & Visits</option>
                      <option value="Bank File Login">Bank File Logins</option>
                      <option value="Attendance Punch">Attendance Punch-Ins</option>
                      <option value="CRM Action">CRM Stage Changes</option>
                    </select>
                  </div>

                  {/* Search within actions */}
                  <div className="sm:col-span-3">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Keyword Search</label>
                    <div className="relative">
                      <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-600" />
                      <input
                        type="text"
                        placeholder="Customer, mobile, notes..."
                        value={actionSearch}
                        onChange={(e) => setActionSearch(e.target.value)}
                        className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-8 pr-3 focus:outline-none focus:border-burgundy-800"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* KPI Summary for this Employee in Date Range */}
              {(isSelectedRM || isSelectedSalesManager) && employeePeriodSummary ? (
                <div className="space-y-3">
                  {isSelectedRM ? (
                    /* RM Call Outcomes & Total Calls Breakdown */
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-slate-600 block">Total Calls</span>
                        <span className="text-xl font-black text-slate-900">{employeePeriodSummary.totalCalls}</span>
                        <span className="text-[10px] text-slate-500 block">All telecalling</span>
                      </div>

                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-emerald-800 block">OK Calls</span>
                        <span className="text-xl font-black text-emerald-900">{employeePeriodSummary.okCalls}</span>
                        <span className="text-[10px] text-emerald-700 block font-semibold">Interested / OK</span>
                      </div>

                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-amber-800 block">Reminder</span>
                        <span className="text-xl font-black text-amber-900">{employeePeriodSummary.reminderCalls}</span>
                        <span className="text-[10px] text-amber-700 block font-semibold">Follow-ups scheduled</span>
                      </div>

                      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-sky-800 block">Not Attend</span>
                        <span className="text-xl font-black text-sky-900">{employeePeriodSummary.notAttendCalls}</span>
                        <span className="text-[10px] text-sky-700 block font-semibold">Unanswered calls</span>
                      </div>

                      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-rose-800 block">No Need</span>
                        <span className="text-xl font-black text-rose-900">{employeePeriodSummary.noNeedCalls}</span>
                        <span className="text-[10px] text-rose-700 block font-semibold">Declined / closed</span>
                      </div>

                      <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-purple-800 block">Field Visit</span>
                        <span className="text-xl font-black text-purple-900">{employeePeriodSummary.fieldVisitCalls}</span>
                        <span className="text-[10px] text-purple-700 block font-semibold">Client visits logged</span>
                      </div>
                    </div>
                  ) : (
                    /* Field Sales Manager Daily Activities (Total, Known & Unknown) */
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-slate-600 block">Total Daily Activities</span>
                        <span className="text-xl font-black text-slate-900">{employeePeriodSummary.totalDailyActivities}</span>
                        <span className="text-[10px] text-slate-500 block">Field visits &amp; entries</span>
                      </div>

                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-emerald-800 block">Known Contacts</span>
                        <span className="text-xl font-black text-emerald-900">{employeePeriodSummary.knownActivitiesCount}</span>
                        <span className="text-[10px] text-emerald-700 block font-semibold">New Database - Known</span>
                      </div>

                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 shadow-sm text-center">
                        <span className="text-[10px] uppercase font-bold text-amber-800 block">Unknown Contacts</span>
                        <span className="text-xl font-black text-amber-900">{employeePeriodSummary.unknownActivitiesCount}</span>
                        <span className="text-[10px] text-amber-700 block font-semibold">New Database - Unknown</span>
                      </div>
                    </div>
                  )}

                  {/* Bank Logins, Attendance Punches, Advance Amt, Leaves & Resignation Counts */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 shadow-sm text-center">
                      <span className="text-[10px] uppercase font-bold text-blue-800 block">Bank Logins</span>
                      <span className="text-xl font-black text-blue-900">{employeePeriodSummary.bankLoginsCount}</span>
                      <span className="text-[10px] text-blue-700 block font-semibold">Logged file submissions</span>
                    </div>

                    <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 shadow-sm text-center">
                      <span className="text-[10px] uppercase font-bold text-teal-800 block">Attendance Punches</span>
                      <span className="text-xl font-black text-teal-900">{employeePeriodSummary.attendancePunchesCount}</span>
                      <span className="text-[10px] text-teal-700 block font-semibold">Recorded in-times</span>
                    </div>

                    <div className="rounded-xl border border-orange-200 bg-orange-50/70 p-3.5 shadow-sm text-center">
                      <span className="text-[10px] uppercase font-bold text-orange-800 block">Advance Amount</span>
                      <span className="text-xl font-black text-orange-900">{employeePeriodSummary.advancesCount}</span>
                      <span className="text-[10px] text-orange-700 block font-semibold">
                        {formatCurrency(employeePeriodSummary.advancesTotalAmount)} total
                      </span>
                    </div>

                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 shadow-sm text-center">
                      <span className="text-[10px] uppercase font-bold text-indigo-800 block">Leaves</span>
                      <span className="text-xl font-black text-indigo-900">{employeePeriodSummary.leavesCount}</span>
                      <span className="text-[10px] text-indigo-700 block font-semibold">
                        {employeePeriodSummary.leavesTotalDays} day(s) applied
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-300 bg-slate-100/80 p-3.5 shadow-sm text-center col-span-2 sm:col-span-1">
                      <span className="text-[10px] uppercase font-bold text-slate-600 block">Resignations</span>
                      <span className="text-xl font-black text-slate-900">{employeePeriodSummary.resignationsCount}</span>
                      <span className="text-[10px] text-slate-600 block font-semibold">Notices submitted</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm text-center">
                    <span className="text-[10px] uppercase font-bold text-slate-600 block">Total Work Actions</span>
                    <span className="text-xl font-black text-slate-900">{filteredEmployeeActions.length}</span>
                    <span className="text-[10px] text-slate-500 block">In selected period</span>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 shadow-sm text-center">
                    <span className="text-[10px] uppercase font-bold text-emerald-800 block">Calls Completed</span>
                    <span className="text-xl font-black text-emerald-900">
                      {filteredEmployeeActions.filter(a => a.category === 'Phone Call').length}
                    </span>
                    <span className="text-[10px] text-emerald-700 block font-semibold">Telecalling volume</span>
                  </div>

                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 shadow-sm text-center">
                    <span className="text-[10px] uppercase font-bold text-indigo-800 block">Field Activities</span>
                    <span className="text-xl font-black text-indigo-900">
                      {filteredEmployeeActions.filter(a => a.category === 'Field Activity').length}
                    </span>
                    <span className="text-[10px] text-indigo-700 block font-semibold">Visits & meetings</span>
                  </div>

                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 shadow-sm text-center">
                    <span className="text-[10px] uppercase font-bold text-blue-800 block">Bank Logins</span>
                    <span className="text-xl font-black text-blue-900">
                      {filteredEmployeeActions.filter(a => a.category === 'Bank File Login').length}
                    </span>
                    <span className="text-[10px] text-blue-700 block font-semibold">Logged file submissions</span>
                  </div>

                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 shadow-sm text-center col-span-2 sm:col-span-1">
                    <span className="text-[10px] uppercase font-bold text-teal-800 block">Attendance Punches</span>
                    <span className="text-xl font-black text-teal-900">
                      {filteredEmployeeActions.filter(a => a.category === 'Attendance Punch').length}
                    </span>
                    <span className="text-[10px] text-teal-700 block font-semibold">Recorded in-times</span>
                  </div>
                </div>
              )}

              {/* DAY-BY-DAY ACTIVITY TIMELINE ("wt he done on every day with date and time") */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-base font-extrabold text-slate-900 font-corporate flex items-center gap-2">
                    <Clock className="w-5 h-5 text-burgundy-900" />
                    <span>Daily Work Timeline ({filteredEmployeeActions.length} Actions Logged)</span>
                  </h4>
                  <span className="text-xs text-slate-500">
                    {startDateFilter && endDateFilter
                      ? `Range: ${formatDate(startDateFilter)} to ${formatDate(endDateFilter)}`
                      : 'Showing All Recorded Days'}
                  </span>
                </div>

                {filteredEmployeeActions.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-500">
                    <Activity className="w-12 h-12 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-bold text-slate-800">No activities recorded for this date range</p>
                    <p className="text-xs text-slate-600 mt-1">
                      No calls, visits, file logins, or attendance records found matching current criteria.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 min-w-[850px]">
                        <thead className="bg-[#FAF6EF] border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-4 py-3 w-12">Sl No</th>
                            <th className="px-4 py-3 whitespace-nowrap">Date</th>
                            <th className="px-4 py-3 whitespace-nowrap">Time</th>
                            <th className="px-4 py-3 whitespace-nowrap">Category</th>
                            <th className="px-4 py-3">Activity &amp; Details</th>
                            <th className="px-4 py-3 whitespace-nowrap">Customer / Mobile</th>
                            <th className="px-4 py-3 text-right whitespace-nowrap">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredEmployeeActions.map((action, idx) => (
                            <tr key={action.id} className="hover:bg-slate-50/80 transition align-top">
                              <td className="px-4 py-3 font-mono font-bold text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="px-4 py-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                                {formatDate(action.date)}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span className="font-mono text-[11px] font-extrabold text-burgundy-900 bg-gold-50 px-2 py-0.5 rounded border border-gold-200">
                                  {formatTimeNoSeconds(action.time)}
                                </span>
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${
                                  action.category === 'Phone Call'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                    : action.category === 'Field Activity'
                                    ? 'bg-amber-50 text-amber-900 border-amber-300'
                                    : action.category === 'Bank File Login'
                                    ? 'bg-blue-50 text-blue-800 border-blue-300'
                                    : action.category === 'Attendance Punch'
                                    ? 'bg-cyan-50 text-cyan-900 border-cyan-300'
                                    : 'bg-purple-50 text-purple-800 border-purple-300'
                                }`}>
                                  {action.category === 'Phone Call' && <PhoneCall className="w-3 h-3" />}
                                  {action.category === 'Field Activity' && <Briefcase className="w-3 h-3" />}
                                  {action.category === 'Bank File Login' && <Landmark className="w-3 h-3" />}
                                  {action.category === 'Attendance Punch' && <Clock className="w-3 h-3" />}
                                  {action.category === 'CRM Action' && <ShieldCheck className="w-3 h-3" />}
                                  <span>{action.category}</span>
                                </span>
                              </td>
                              <td className="px-4 py-3 max-w-xs">
                                <div className="font-bold text-slate-900">{action.title || '-'}</div>
                                {action.details && (
                                  <div className="text-[11px] text-slate-500 mt-0.5 break-words">{action.details}</div>
                                )}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
                                {action.customerName || action.mobile ? (
                                  <div>
                                    <div className="font-semibold text-slate-800">{action.customerName || '-'}</div>
                                    {action.mobile && (
                                      <div className="font-mono text-[11px] text-slate-500">{formatMobileNumber(action.mobile)}</div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-600">—</span>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                  action.status === 'OK' || action.status === 'Interested' || action.status === 'Disbursed' || action.status === 'Present'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : action.status === 'Reminder' || action.status === 'In Progress'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-slate-100 text-slate-700'
                                }`}>
                                  {action.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* VIEW 2: DIRECTORY & USER ACCOUNTS (ORIGINAL CONSOLE)     */}
      {/* ======================================================== */}
      {(!canInspectDossier || activeAdminTab === 'accounts') && (
        <div className="space-y-6">
          {/* Controls Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-1 flex-col sm:flex-row sm:items-center gap-3">
              {/* Search */}
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-600" />
                <input
                  type="text"
                  placeholder={canInspectDossier ? 'Search staff by Name, ID, Mobile, Email...' : 'Search staff by Name, ID, Role, Department...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-burgundy-800 bg-slate-50 focus:bg-white transition"
                />
              </div>

              {/* Role Filter */}
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-slate-600 shrink-0" />
                <select
                  aria-label="Filter employees by role"
                  value={selectedRoleFilter}
                  onChange={(e) => setSelectedRoleFilter(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-burgundy-800 font-medium"
                >
                  <option value="ALL">All Roles</option>
                  <option value="Admin">Admin</option>
                  <option value="Manager">Manager</option>
                  <option value="RM">RM (Relationship Manager)</option>
                  <option value="Sales Manager">Sales Manager</option>
                  <option value="Ops">Ops</option>
                </select>
              </div>

              {/* Status Filter */}
              <select
                aria-label="Filter employees by account status"
                value={selectedStatusFilter}
                onChange={(e) => setSelectedStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-burgundy-800 font-medium"
              >
                <option value="ALL">All Status</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>

          {/* Table Container */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700 min-w-[900px]">
                <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Role & Designation</th>
                    <th className="px-4 py-3">Department</th>
                    {canInspectDossier && <th className="px-4 py-3">Contact</th>}
                    <th className="px-4 py-3">Status</th>
                    {canInspectDossier && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedEmployees.length === 0 ? (
                    <tr>
                      <td colSpan={canInspectDossier ? 6 : 4} className="px-4 py-12 text-center text-slate-600">
                        <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                        <span className="text-xs">No employees found matching criteria</span>
                      </td>
                    </tr>
                  ) : (
                    paginatedEmployees.map(emp => {
                      const isCurrent = currentUser?.id === emp.id;
                      return (
                        <tr key={emp.id} className="hover:bg-[#FAF6EF]/60 transition">
                          {/* Employee Identity */}
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-burgundy-900 text-gold-300 font-bold text-xs shadow-xs">
                                {emp.name?.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <span className="font-bold text-slate-900 block flex items-center gap-1.5">
                                  {emp.name}
                                  {isCurrent && (
                                    <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-bold">You</span>
                                  )}
                                </span>
                                <span className="text-[10px] font-mono text-slate-600">{emp.id}</span>
                              </div>
                            </div>
                          </td>

                          {/* Role & Title */}
                          <td className="px-4 py-3">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border mb-0.5 ${getRoleBadge(emp.role)}`}>
                              {emp.role}
                            </span>
                            <span className="text-[11px] text-slate-600 block truncate max-w-[180px]">{emp.title || '-'}</span>
                          </td>

                          {/* Department */}
                          <td className="px-4 py-3 text-slate-700 font-medium">
                            {emp.department || 'General'}
                          </td>

                          {/* Contact Info (Admin & Manager Only) */}
                          {canInspectDossier && (
                            <td className="px-4 py-3">
                              <div className="space-y-0.5 font-mono text-[11px]">
                                <div className="text-slate-800 font-semibold">{formatMobileNumber(emp.mobile)}</div>
                                <div className="text-slate-600 text-[10px] truncate max-w-[170px]">{emp.email}</div>
                              </div>
                            </td>
                          )}

                          {/* Status */}
                          <td className="px-4 py-3">
                            <div className="flex flex-col items-start gap-1">
                              {isAdmin ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (emp.status !== 'Inactive') {
                                      handleOpenEditModal(emp);
                                      setFormData(prev => ({ ...prev, status: 'Inactive' }));
                                    } else {
                                      toggleEmployeeStatus(emp.id);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold transition cursor-pointer ${
                                    emp.status === 'Active'
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                                      : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                                  }`}
                                  title="Toggle Active/Inactive status"
                                >
                                  {emp.status === 'Active' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <XCircle className="w-3 h-3 text-rose-600" />}
                                  <span>{emp.status || 'Active'}</span>
                                </button>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                    emp.status === 'Active'
                                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                      : 'bg-rose-50 text-rose-800 border border-rose-200'
                                  }`}
                                >
                                  {emp.status === 'Active' ? <CheckCircle2 className="w-3 h-3 text-emerald-600" /> : <XCircle className="w-3 h-3 text-rose-600" />}
                                  <span>{emp.status || 'Active'}</span>
                                </span>
                              )}
                              {emp.status === 'Inactive' && emp.resignationDate && (
                                <span className="text-[10px] font-medium text-slate-500">
                                  Resigned: {formatDate(emp.resignationDate)}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Actions (Admin & Manager Only) */}
                          {canInspectDossier && (
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {/* Inspect Work Button */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedEmployee(emp);
                                    setActiveAdminTab('activities');
                                    applyDatePreset('month');
                                  }}
                                  className="p-1.5 rounded-lg border border-gold-300 bg-gold-50 hover:bg-gold-100 text-burgundy-900 transition"
                                  title="Inspect Employee Daily Work Timeline"
                                >
                                  <Activity className="w-3.5 h-3.5" />
                                </button>

                                {/* Edit & Delete (Admin Only) */}
                                {isAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenEditModal(emp)}
                                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition"
                                      title="Edit Staff Profile (Admin Only)"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>

                                    {String(emp.role || '').trim().toLowerCase() !== 'admin' && (
                                      <button
                                        type="button"
                                        onClick={() => handleDelete(emp)}
                                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition"
                                        title="Delete Staff Account (Admin Only)"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Component */}
            <Pagination
              currentPage={currentPage}
              totalItems={serverTotalEmployees}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              summaryLabel="employees"
            />
          </div>
        </div>
      )}

      {/* Modal: Add / Edit Employee */}
      {isModalOpen && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative my-auto w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserCog className="w-5 h-5 text-gold-300" />
                <h3 className="text-base font-bold text-white font-corporate">
                  {editingUserId ? `Edit Employee Account (${editingUserId})` : 'Register New Employee Account'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4 max-h-[85vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Employee ID */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Employee ID <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={15}
                    disabled={Boolean(editingUserId)}
                    value={formData.id}
                    onChange={(e) => {
                      clearFieldError('id');
                      const sanitized = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 15);
                      setFormData({ ...formData, id: sanitized });
                    }}
                    className={`w-full px-3 py-2 rounded-xl border font-mono font-bold text-xs bg-slate-50 disabled:opacity-60 focus:outline-none focus:ring-2 ${
                      formErrors.id ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                    }`}
                    placeholder="EMP021"
                  />
                  {formErrors.id && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.id}</p>}
                </div>

                {/* Role */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    System Role <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    disabled={Boolean(editingUserId)}
                    value={formData.role}
                    onChange={(e) => {
                      clearFieldError('role');
                      clearFieldError('title');
                      clearFieldError('department');
                      const newRole = e.target.value;
                      let suggestedTitle = formData.title;
                      let suggestedDept = formData.department;

                      if (newRole === 'RM') {
                        suggestedTitle = 'Relationship Manager';
                        suggestedDept = 'Telecalling & Client Relations';
                      } else if (newRole === 'Sales Manager') {
                        suggestedTitle = 'Field Sales Manager';
                        suggestedDept = 'Field Sales & Acquisitions';
                      } else if (newRole === 'Ops') {
                        suggestedTitle = 'CRM Database & Ops Executive';
                        suggestedDept = 'CRM Operations';
                      } else if (newRole === 'Manager') {
                        suggestedTitle = 'Branch Operations Manager';
                        suggestedDept = 'Operations & Administration';
                      } else if (newRole === 'Admin') {
                        suggestedTitle = 'Principal Administrator';
                        suggestedDept = 'Executive Management';
                      }

                      setFormData({
                        ...formData,
                        role: newRole,
                        title: suggestedTitle,
                        department: suggestedDept
                      });
                    }}
                    className={`w-full px-3 py-2 rounded-xl border bg-white font-bold text-slate-800 text-xs disabled:bg-slate-50 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 ${
                      formErrors.role ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                    }`}
                  >
                    <option value="RM">RM (Relationship Manager - Telecalling)</option>
                    <option value="Sales Manager">Sales Manager (Field & Approvals)</option>
                   
                    <option value="Ops">Ops (Database & Distribution)</option>
                    <option value="Manager">Manager (Branch Operations)</option>
                    <option value="Admin">Admin (Executive Partner)</option>
                  </select>
                  {formErrors.role && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.role}</p>}
                </div>
              </div>

              {/* Full Name */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Employee Full Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => {
                    const nextName = e.target.value.replace(/[^A-Za-z\s.]/g, '');
                    clearFieldError('name');
                    if (!editingUserId && !isEmailManuallyEdited) {
                      clearFieldError('email');
                    }
                    setFormData(prev => ({
                      ...prev,
                      name: nextName,
                      email: !editingUserId && !isEmailManuallyEdited ? buildEmailFromName(nextName) : prev.email
                    }));
                  }}
                  className={`w-full px-3 py-2 rounded-xl border text-xs focus:outline-none focus:ring-2 font-semibold text-slate-900 ${
                    formErrors.name ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                  }`}
                  placeholder="e.g. S. Jayachandran"
                />
                {formErrors.name && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.name}</p>}
              </div>

              {/* Designation & Department */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Designation / Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled
                    readOnly
                    value={formData.title}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 text-slate-600 cursor-not-allowed focus:outline-none"
                    placeholder="Senior RM / Specialist"
                  />
                  {formErrors.title && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.title}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Department <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    disabled
                    readOnly
                    value={formData.department}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 text-slate-600 cursor-not-allowed focus:outline-none"
                    placeholder="Telecalling & Client Relations"
                  />
                  {formErrors.department && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.department}</p>}
                </div>
              </div>

              {/* Mobile Contact */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Mobile Phone (10-Digits) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  minLength={10}
                  value={formData.mobile}
                  onChange={(e) => {
                    clearFieldError('mobile');
                    setFormData({ ...formData, mobile: sanitizeMobileInput(e.target.value) });
                  }}
                  className={`w-full px-3 py-2 rounded-xl border font-mono text-xs focus:outline-none focus:ring-2 ${
                    formErrors.mobile ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                  }`}
                  placeholder="9840123456"
                />
                {formErrors.mobile && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.mobile}</p>}
              </div>

              {/* Account Status & Login Password */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    Account Status <span className="text-rose-500">*</span>
                  </label>
                  <select
                    required
                    value={formData.status}
                    onChange={(e) => {
                      clearFieldError('status');
                      clearFieldError('resignationDate');
                      const nextStatus = e.target.value;
                      setFormData({
                        ...formData,
                        status: nextStatus,
                        resignationDate: nextStatus === 'Inactive' ? formData.resignationDate : ''
                      });
                    }}
                    className={`w-full px-3 py-2 rounded-xl border bg-white font-bold text-xs focus:outline-none focus:ring-2 ${
                      formErrors.status ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                    }`}
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                  {formErrors.status && <p className="text-[11px] font-semibold text-rose-600 mt-1">{formErrors.status}</p>}
                  {isAdmin && formData.status === 'Inactive' && (
                    <div className="mt-2.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                        Resignation Date <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={formData.resignationDate || ''}
                        onChange={(e) => {
                          clearFieldError('resignationDate');
                          setFormData({ ...formData, resignationDate: e.target.value });
                        }}
                        className={`w-full px-3 py-2 rounded-xl border bg-white font-semibold text-xs focus:outline-none focus:ring-2 ${
                          formErrors.resignationDate ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                        }`}
                      />
                      {formErrors.resignationDate && (
                        <p className="text-[11px] font-semibold text-rose-600 mt-1">{formErrors.resignationDate}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Login Password */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {editingUserId ? 'Reset Password (leave blank to keep current)' : <>Login Password <span className="text-rose-500">*</span></>}
                  </label>
                  <div className="relative">
                    <Key className="w-3.5 h-3.5 text-slate-600 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      required={!editingUserId}
                      value={formData.password}
                      onChange={(e) => {
                        clearFieldError('password');
                        setFormData({ ...formData, password: e.target.value.replace(/\s+/g, '') });
                      }}
                      className={`w-full pl-9 pr-3 py-2 rounded-xl border font-mono text-xs focus:outline-none focus:ring-2 ${
                        formErrors.password ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:ring-rose-500' : 'border-slate-200 focus:ring-burgundy-800'
                      }`}
                      placeholder={editingUserId ? 'Enter new password to reset' : 'Enter login password'}
                    />
                  </div>
                  {formErrors.password && <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.password}</p>}
                </div>
              </div>

              {/* Employee Documents Upload & Saved List (Create & Edit Employee Account) */}
              <div className="rounded-xl border border-slate-200 bg-[#FAF6EF]/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-burgundy-800" />
                    <span>{editingUserId ? `Employee Documents (${userDocs.length})` : 'Employee Documents (Optional)'}</span>
                  </span>
                  {!editingUserId && registerDocDrafts.length > 0 && (
                    <span className="text-[11px] font-bold text-burgundy-900 bg-burgundy-50 border border-burgundy-200 px-2 py-0.5 rounded-full">
                      {registerDocDrafts.length} queued
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Document Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Aadhaar Card, PAN, Offer Letter"
                      value={registerDocName}
                      onChange={(e) => setRegisterDocName(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Upload File
                    </label>
                    <input
                      ref={registerDocFileInputRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv"
                      onChange={(e) => setRegisterDocFile(e.target.files?.[0] || null)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-burgundy-50 file:px-2.5 file:py-1 file:text-[11px] file:font-bold file:text-burgundy-900 hover:file:bg-burgundy-100 cursor-pointer"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      disabled={uploadingUserDoc}
                      onClick={handleAddRegisterDoc}
                      className="w-full inline-flex items-center justify-center gap-1 rounded-xl border border-burgundy-300 bg-burgundy-50 hover:bg-burgundy-100 px-3 py-2 text-xs font-bold text-burgundy-900 transition cursor-pointer disabled:opacity-60"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{uploadingUserDoc ? '...' : 'Add'}</span>
                    </button>
                  </div>
                </div>

                {!editingUserId && registerDocDrafts.length > 0 && (
                  <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
                    {registerDocDrafts.map((d) => (
                      <div key={d.key} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900">{d.docName}</span>
                          <span className="text-[11px] text-slate-500 ml-2 truncate">({d.file?.name})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setRegisterDocDrafts(prev => prev.filter(x => x.key !== d.key))}
                          className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          title="Remove document"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {editingUserId && (
                  loadingUserDocs ? (
                    <div className="py-3 text-center text-xs text-slate-500">Loading saved documents...</div>
                  ) : userDocs.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 py-3 text-center text-[11px] text-slate-600 italic">
                      No documents uploaded for this employee yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                      {userDocs.map((doc) => (
                        <div key={doc.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50/80 transition">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{doc.docName || doc.fileName}</div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {doc.fileName} • {doc.size || '—'} • {doc.uploadDate ? formatDate(doc.uploadDate) : '—'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleViewUserDoc(doc, editingUserId)}
                              className="inline-flex items-center gap-1 rounded-lg border border-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 px-2 py-1 text-[11px] font-bold text-burgundy-900 transition cursor-pointer"
                              title="View Document"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadUserDoc(doc, editingUserId)}
                              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                              title="Download Document"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUserDoc(doc, editingUserId)}
                                className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer"
                                title="Delete Document (Admin Only)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>

              {/* Modal Buttons */}
              <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 text-white text-xs font-bold transition shadow-sm flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{editingUserId ? 'Save Profile Changes' : 'Create Staff Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Employee Documents Modal (Binary DB Upload & View) */}
      {docModalUser && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="relative my-auto w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 px-6 py-4 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-400/20 border border-gold-300/30 text-gold-300">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white font-corporate">
                    Employee Documents — {docModalUser.name} ({docModalUser.id})
                  </h3>
                  <p className="text-[11px] text-white/75">
                    Upload and view employee documents stored securely as binary in the database
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDocModalUser(null)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto text-xs">
              <form onSubmit={handleUploadUserDoc} className="rounded-xl border border-slate-200 bg-[#FAF6EF]/60 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Document Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Aadhaar Card, PAN, Offer Letter"
                      value={docNameInput}
                      onChange={(e) => setDocNameInput(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Select File <span className="text-rose-500">*</span>
                    </label>
                    <input
                      ref={editDocFileInputRef}
                      type="file"
                      required
                      accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.csv"
                      onChange={(e) => setDocFileInput(e.target.files?.[0] || null)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-burgundy-50 file:px-2.5 file:py-1 file:text-[11px] file:font-bold file:text-burgundy-900 hover:file:bg-burgundy-100 cursor-pointer"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={uploadingUserDoc}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-60"
                  >
                    <Upload className="w-3.5 h-3.5 text-gold-300" />
                    <span>{uploadingUserDoc ? 'Uploading...' : 'Upload Document'}</span>
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Saved Documents ({userDocs.length})
                  </h4>
                </div>
                {loadingUserDocs ? (
                  <div className="py-8 text-center text-slate-500">Loading saved documents...</div>
                ) : userDocs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-slate-600 italic">
                    No documents uploaded for this employee yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                    {userDocs.map((doc) => (
                      <div key={doc.id} className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{doc.docName || doc.fileName}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {doc.fileName} • {doc.size || '—'} • {doc.uploadDate ? formatDate(doc.uploadDate) : '—'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleViewUserDoc(doc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 px-2.5 py-1.5 text-[11px] font-bold text-burgundy-900 transition cursor-pointer"
                            title="View Document"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadUserDoc(doc)}
                            className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                            title="Download Document"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDeleteUserDoc(doc)}
                              className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 transition cursor-pointer"
                              title="Delete Document (Admin Only)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <DocumentPreviewModal
        previewDoc={previewDoc}
        loading={previewLoading}
        onClose={handleClosePreview}
        onDownload={() => previewDoc && handleDownloadUserDoc(previewDoc)}
      />

      {/* In-App Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div
          className="fixed inset-0 !mt-0 z-[10000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => !isDeletingConfirm && setConfirmDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-rose-700 to-rose-900 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/15">
                  <Trash2 className="w-4 h-4 text-white" />
                </div>
                <h3 className="text-base font-bold text-white font-corporate">
                  {confirmDeleteTarget.type === 'user' ? 'Delete Staff Account' : 'Delete Employee Document'}
                </h3>
              </div>
              <button
                type="button"
                disabled={isDeletingConfirm}
                onClick={() => setConfirmDeleteTarget(null)}
                className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-rose-950">
                {confirmDeleteTarget.type === 'user' ? (
                  <>
                    Are you sure you want to permanently delete staff account{' '}
                    <strong>{confirmDeleteTarget.item.name} ({confirmDeleteTarget.item.id})</strong>?
                  </>
                ) : (
                  <>
                    Are you sure you want to delete document{' '}
                    <strong>{confirmDeleteTarget.item.docName || confirmDeleteTarget.item.fileName}</strong>?
                  </>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isDeletingConfirm}
                  onClick={() => setConfirmDeleteTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingConfirm}
                  onClick={handleConfirmDelete}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-60"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeletingConfirm ? 'Deleting...' : 'Delete'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
