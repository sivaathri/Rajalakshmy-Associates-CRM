import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import {
  Clock,
  Calendar,
  CheckCircle2,
  Search,
  Download,
  User,
  ShieldCheck,
  CalendarCheck,
  Building,
  History,
  Plus,
  X,
  Check,
  XCircle,
  AlertTriangle,
  AlertCircle,
  Filter,
  Users,
  RotateCcw,
  Sparkles,
  Trash2,
  Zap,
  Briefcase,
  Eye,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import {
  formatDateDDMMYYYY,
  formatDate,
  exportToCSV,
  isSundayDate,
  isHolidayDate,
  getHolidayForDate,
  toIsoDateString,
  getISTDateDDMMYYYY,
  getISTDateISO,
  isISTSunday,
  formatTimeNoSeconds,
  hasAlphaChar,
  getMaxFutureDateISO
} from '../utils/formatters';
import { Pagination } from '../components/common/Pagination';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const AttendancePage = ({ initialTab }) => {
  const location = useLocation();
  const {
    attendance,
    punchIn,
    leaves = [],
    requestLeave,
    approveLeave,
    rejectLeave,
    holidays = [],
    addHoliday,
    deleteHoliday,
    regularizations = [],
    requestRegularization,
    approveRegularization,
    rejectRegularization,
    refreshMenuData
  } = useCRM();
  const { currentUser, showToast, canEditOrDelete } = useAuth();

  useEffect(() => {
    refreshMenuData?.(location?.pathname || '/attendance');
  }, [location?.pathname, refreshMenuData]);

  // Check if logged-in user is Admin / Manager for approvals
  const isAdmin = currentUser?.role === 'Admin' || currentUser?.role === 'Manager';
  const isStrictAdmin = currentUser?.role === 'Admin';

  const isLeaveRoute = location?.state?.activeTab === 'leaves' || initialTab === 'leaves' || location?.pathname === '/approve-leaves' || isStrictAdmin;

  // Top Tab Switcher: 'attendance' vs 'leaves'
  const [activeTab, setActiveTab] = useState(() => location?.state?.activeTab || (isLeaveRoute ? 'leaves' : 'attendance'));

  useEffect(() => {
    if (location?.state?.activeTab) {
      setActiveTab(location.state.activeTab);
    } else if (isStrictAdmin || location?.pathname === '/approve-leaves') {
      setActiveTab('leaves');
    } else if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, location?.pathname, location?.state?.activeTab, isStrictAdmin]);

  // Live Clock State
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Today's date strictly in Indian Standard Time (IST, DD-MM-YYYY / YYYY-MM-DD)
  const todayFormatted = useMemo(() => getISTDateDDMMYYYY(currentTime), [currentTime]);
  const todayIso = useMemo(() => getISTDateISO(currentTime), [currentTime]);
  const tomorrowIso = useMemo(() => getISTDateISO(currentTime.getTime() + 86400000), [currentTime]);
  const isTodaySunday = isISTSunday(currentTime);

  // Check if today is a company declared holiday
  const todayHoliday = useMemo(() => getHolidayForDate(todayIso, holidays), [todayIso, holidays]);

  // Upcoming / Active Holidays (today or future; passed dates excluded)
  const [confirmDeleteHoliday, setConfirmDeleteHoliday] = useState(null);
  const upcomingHolidays = useMemo(() => {
    return (holidays || []).filter(h => h.date && h.date >= todayIso);
  }, [holidays, todayIso]);

  // Current Month's Upcoming Holidays List (passed dates excluded)
  const currentMonthHolidays = useMemo(() => {
    const currentMonthPrefix = todayIso.slice(0, 7); // e.g. "2026-11"
    return upcomingHolidays.filter(h => h.date.startsWith(currentMonthPrefix));
  }, [upcomingHolidays, todayIso]);

  // Check if logged-in user has punched in for today (IST)
  const userTodayPunch = useMemo(() => {
    if (!currentUser) return null;
    return attendance.find(
      a => a.employeeId === currentUser.id && formatDateDDMMYYYY(a.date) === todayFormatted
    );
  }, [attendance, currentUser, todayFormatted]);

  // Default to current calendar month boundaries (YYYY-MM-DD)
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthNum = String(now.getMonth() + 1).padStart(2, '0');
  const defaultMonthStart = `${currentYear}-${currentMonthNum}-01`;
  const lastDayOfMonth = new Date(currentYear, now.getMonth() + 1, 0).getDate();
  const defaultMonthEnd = `${currentYear}-${currentMonthNum}-${String(lastDayOfMonth).padStart(2, '0')}`;

  // Filters State - Strictly personal to logged-in user (Always defaults to current month)
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRangeStart, setDateRangeStart] = useState(defaultMonthStart);
  const [dateRangeEnd, setDateRangeEnd] = useState(defaultMonthEnd);

  // Server-side Pagination (15 items per page, calls API on page change)
  const {
    rows: paginatedRecords,
    totalItems: serverTotalAttendance,
    currentPage,
    setCurrentPage,
    itemsPerPage
  } = useServerPagination(api.attendance.getAll, {
    pageSize: 15,
    params: {
      employeeId: currentUser?.id,
      startDate: dateRangeStart || undefined,
      endDate: dateRangeEnd || undefined,
      search: searchQuery.trim() || undefined
    },
    syncKey: `${currentUser?.id || ''}:${attendance.length}`,
    domains: ['attendance'],
    transform: (rows) => rows.filter(item => !isSundayDate(item.date) && !isHolidayDate(item.date, holidays))
  });

  const isCurrentMonthActive = dateRangeStart === defaultMonthStart && dateRangeEnd === defaultMonthEnd;

  // Filtered Personal Attendance Dataset (STRICTLY logged-in user only; Sundays & company holidays excluded)
  const myAttendanceRecords = useMemo(() => {
    if (!currentUser) return [];
    return attendance.filter(item => {
      if (item.employeeId !== currentUser.id) {
        return false;
      }

      // Sundays and declared company holidays are excluded from attendance punches
      if (isSundayDate(item.date) || isHolidayDate(item.date, holidays)) {
        return false;
      }
      
      // Date range filter using calendar picker (item.date is DD-MM-YYYY)
      if (dateRangeStart || dateRangeEnd) {
        let itemIso = '';
        if (item.date) {
          const parts = String(item.date).trim().split('-');
          if (parts.length === 3) {
            if (parts[0].length === 2 && parts[2].length === 4) {
              itemIso = `${parts[2]}-${parts[1]}-${parts[0]}`;
            } else if (parts[0].length === 4) {
              itemIso = item.date;
            }
          }
        }
        if (dateRangeStart && itemIso && itemIso < dateRangeStart) return false;
        if (dateRangeEnd && itemIso && itemIso > dateRangeEnd) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTime = item.inTime && item.inTime.toLowerCase().includes(q);
        const matchesDate = item.date && item.date.toLowerCase().includes(q);
        const matchesId = item.id && item.id.toLowerCase().includes(q);
        const matchesMode = item.punchMode && item.punchMode.toLowerCase().includes(q);
        const matchesStatus = item.status && item.status.toLowerCase().includes(q);
        if (!matchesTime && !matchesDate && !matchesId && !matchesMode && !matchesStatus) {
          return false;
        }
      }
      return true;
    });
  }, [attendance, dateRangeStart, dateRangeEnd, searchQuery, currentUser, holidays]);

  // Personal statistics (Sundays & declared company holidays excluded)
  const myTotalPunchesCount = useMemo(() => {
    if (!currentUser) return 0;
    return attendance.filter(a => a.employeeId === currentUser.id && !isSundayDate(a.date) && !isHolidayDate(a.date, holidays)).length;
  }, [attendance, currentUser, holidays]);

  const getApprovedLeaveFractionForDate = (iso, approvedLeaves = []) => {
    if (!iso) return 0;
    let totalFraction = 0;
    for (const l of approvedLeaves) {
      const s = toIsoDateString(l.startDate);
      const e = toIsoDateString(l.endDate || l.startDate);
      if (!s || !e || iso < s || iso > e) continue;
      const isHalf = Boolean(l.isHalfDay) || Number(l.daysCount) === 0.5;
      totalFraction += isHalf ? 0.5 : 1;
      if (totalFraction >= 1) return 1;
    }
    return totalFraction;
  };

  const myMonthPunchesCount = useMemo(() => {
    if (!currentUser) return 0;
    const currentMonthYear = todayFormatted.slice(3); // e.g. "11-2026"
    const approvedLeaves = (leaves || []).filter(
      l => l.employeeId === currentUser.id && l.status === 'Approved'
    );
    const seenDates = new Set();
    let totalPresent = 0;
    for (const a of attendance || []) {
      if (a.employeeId !== currentUser.id || !a.date?.endsWith(currentMonthYear)) continue;
      if (isSundayDate(a.date) || isHolidayDate(a.date, holidays)) continue;
      const iso = toIsoDateString(a.date);
      if (!iso || seenDates.has(iso)) continue;
      seenDates.add(iso);
      const leaveFraction = getApprovedLeaveFractionForDate(iso, approvedLeaves);
      totalPresent += Math.max(0, 1 - leaveFraction);
    }
    return Math.round(totalPresent * 10) / 10;
  }, [attendance, leaves, currentUser, todayFormatted, holidays]);

  // Total working days in current calendar month (Sundays & company declared holidays excluded)
  const totalWorkingDaysInCurrentMonth = useMemo(() => {
    const parts = todayFormatted.split('-');
    if (parts.length !== 3) return 25;
    const m = parseInt(parts[1], 10);
    const y = parseInt(parts[2], 10);
    const daysInMonth = new Date(y, m, 0).getDate();
    let workingDays = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(y, m - 1, day);
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const isSun = d.getDay() === 0;
      const isCompanyHoliday = (holidays || []).some(h => h.date === iso);
      if (!isSun && !isCompanyHoliday) { // Not Sunday and not company holiday
        workingDays++;
      }
    }
    return workingDays;
  }, [todayFormatted, holidays]);

  // Total absent working days in current calendar month up to yesterday
  // (Excludes Sundays, company declared holidays, Present punches, Approved leaves, and pre-joining days; half-day leaves without punch count 0.5 absent)
  const myMonthAbsentDays = useMemo(() => {
    if (!currentUser?.id) return 0;
    const parts = todayIso.split('-');
    if (parts.length !== 3) return 0;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const todayDay = parseInt(parts[2], 10);
    if (!y || !m || !todayDay || todayDay <= 1) return 0;

    const joiningIso = toIsoDateString(currentUser.dateOfJoining || currentUser.joiningDate || '');
    const presentDates = new Set(
      (attendance || [])
        .filter(a => a.employeeId === currentUser.id)
        .map(a => a.date)
    );
    const holidaySet = new Set((holidays || []).map(h => h.date));
    const approvedLeaves = (leaves || []).filter(
      l => l.employeeId === currentUser.id && l.status === 'Approved'
    );

    let absentCount = 0;
    for (let day = 1; day < todayDay; day++) {
      const d = new Date(y, m - 1, day);
      if (d.getDay() === 0) continue; // Sunday
      const dd = String(day).padStart(2, '0');
      const mm = String(m).padStart(2, '0');
      const iso = `${y}-${mm}-${dd}`;
      if (joiningIso && iso < joiningIso) continue;
      if (holidaySet.has(iso)) continue;
      const ddmmyyyy = `${dd}-${mm}-${y}`;
      if (presentDates.has(ddmmyyyy)) continue;
      const leaveFraction = getApprovedLeaveFractionForDate(iso, approvedLeaves);
      if (leaveFraction >= 1) continue;
      absentCount += Math.max(0, 1 - leaveFraction);
    }
    return Math.round(absentCount * 10) / 10;
  }, [currentUser, todayIso, attendance, holidays, leaves]);

  // ----------------------------------------------------
  // COMPANY HOLIDAY MANAGEMENT STATE
  // ----------------------------------------------------
  const [showHolidayModal, setShowHolidayModal] = useState(false);
  const [newHolidayName, setNewHolidayName] = useState('');
  const [newHolidayDate, setNewHolidayDate] = useState(todayIso);
  const [newHolidayType, setNewHolidayType] = useState('Festival Holiday');
  const [newHolidayCustomType, setNewHolidayCustomType] = useState('');
  const [newHolidayNotes, setNewHolidayNotes] = useState('');

  const resetHolidayForm = () => {
    setNewHolidayName('');
    setNewHolidayDate(todayIso);
    setNewHolidayType('Festival Holiday');
    setNewHolidayCustomType('');
    setNewHolidayNotes('');
  };

  useEffect(() => {
    if (showHolidayModal) {
      resetHolidayForm();
    }
  }, [showHolidayModal]);

  const handleDeclareHoliday = async (e) => {
    e.preventDefault();
    const maxHolidayIso = getMaxFutureDateISO(2);
    if (!newHolidayName.trim() || !hasAlphaChar(newHolidayName) || newHolidayName.trim().length < 3) {
      showToast('Please enter a valid holiday title (at least 3 characters with letters).', 'error');
      return;
    }
    if (!newHolidayDate) {
      showToast('Please select holiday date.', 'error');
      return;
    }
    if (newHolidayDate < todayIso) {
      showToast('Past dates cannot be declared as holidays.', 'error');
      return;
    }
    if (newHolidayDate > maxHolidayIso) {
      showToast('Holiday date cannot be more than 2 years in the future.', 'error');
      return;
    }
    const existingHoliday = (holidays || []).find(h => h.date === newHolidayDate);
    if (existingHoliday) {
      showToast(`A holiday ("${existingHoliday.name}") already exists on ${formatDateDDMMYYYY(newHolidayDate)}.`, 'error');
      return;
    }
    const resolvedHolidayType = newHolidayType === 'Other' ? newHolidayCustomType.trim() : newHolidayType;
    if (!resolvedHolidayType || !hasAlphaChar(resolvedHolidayType)) {
      showToast('Please enter a valid holiday type.', 'error');
      return;
    }
    const created = await addHoliday({
      name: newHolidayName.trim(),
      date: newHolidayDate,
      type: resolvedHolidayType,
      notes: newHolidayNotes.trim()
    });
    if (created) {
      setNewHolidayName('');
      setNewHolidayCustomType('');
      setNewHolidayType('Festival Holiday');
      setNewHolidayNotes('');
      setNewHolidayDate(todayIso);
    }
  };

  // ----------------------------------------------------
  // LEAVE MANAGEMENT STATE & FILTERS
  // ----------------------------------------------------
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [rejectingLeave, setRejectingLeave] = useState(null);
  const [rejectRemarks, setRejectRemarks] = useState('');
  const [approvingLeave, setApprovingLeave] = useState(null);
  const [approveRemarks, setApproveRemarks] = useState('');

  // Request Leave Form Inputs
  const [leaveType, setLeaveType] = useState('Casual Leave (CL)');
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDaySession, setHalfDaySession] = useState('First Half'); // 'First Half' | 'Second Half'
  const [leaveStartDate, setLeaveStartDate] = useState(tomorrowIso);
  const [leaveEndDate, setLeaveEndDate] = useState(tomorrowIso);
  const [leaveDaysCount, setLeaveDaysCount] = useState(1);
  const [leaveReason, setLeaveReason] = useState('');

  // Auto-calculate days count reactively whenever dates or half-day toggle change (Sundays & company holidays excluded)
  useEffect(() => {
    if (isHalfDay) {
      if (leaveStartDate) {
        setLeaveEndDate(leaveStartDate);
        const isOff = isSundayDate(leaveStartDate) || isHolidayDate(leaveStartDate, holidays);
        setLeaveDaysCount(isOff ? 0 : 0.5);
      } else {
        setLeaveDaysCount(0.5);
      }
    } else {
      if (!leaveStartDate) return;
      if (!leaveEndDate || leaveEndDate < leaveStartDate) {
        setLeaveEndDate(leaveStartDate);
        const isOff = isSundayDate(leaveStartDate) || isHolidayDate(leaveStartDate, holidays);
        setLeaveDaysCount(isOff ? 0 : 1);
      } else {
        const s = new Date(leaveStartDate + 'T00:00:00');
        const e = new Date(leaveEndDate + 'T00:00:00');
        let workingDaysCount = 0;
        const cur = new Date(s);
        while (cur <= e) {
          const curIso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
          const isSun = cur.getDay() === 0;
          const isCompanyHoliday = isHolidayDate(curIso, holidays);
          if (!isSun && !isCompanyHoliday) { // Sunday & Company Holiday are excluded
            workingDaysCount++;
          }
          cur.setDate(cur.getDate() + 1);
        }
        setLeaveDaysCount(workingDaysCount);
      }
    }
  }, [leaveStartDate, leaveEndDate, isHalfDay, holidays]);

  const zeroLeaveDaysLabel = useMemo(() => {
    if (!leaveStartDate) return '0 Days (Holiday)';
    const endIso = isHalfDay || !leaveEndDate || leaveEndDate < leaveStartDate ? leaveStartDate : leaveEndDate;
    const s = new Date(leaveStartDate + 'T00:00:00');
    const e = new Date(endIso + 'T00:00:00');
    let hasSunday = false;
    let hasCompanyHoliday = false;
    const cur = new Date(s);
    while (cur <= e) {
      const curIso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
      if (cur.getDay() === 0) hasSunday = true;
      if (isHolidayDate(curIso, holidays)) hasCompanyHoliday = true;
      cur.setDate(cur.getDate() + 1);
    }
    if (hasSunday && hasCompanyHoliday) return '0 Days (Sunday / Holiday)';
    if (hasCompanyHoliday) return '0 Days (Company Holiday)';
    if (hasSunday) return '0 Days (Sunday Holiday)';
    return '0 Days (Holiday)';
  }, [leaveStartDate, leaveEndDate, isHalfDay, holidays]);

  const resetLeaveModalForm = () => {
    setLeaveReason('');
    setLeaveType('Casual Leave (CL)');
    setIsHalfDay(false);
    setHalfDaySession('First Half');
    setLeaveStartDate(tomorrowIso);
    setLeaveEndDate(tomorrowIso);
    setLeaveDaysCount(1);
  };

  const closeLeaveModal = () => {
    resetLeaveModalForm();
    setShowRequestModal(false);
  };

  // Submit Leave Requisition
  const handleSubmitLeaveRequest = (e) => {
    e.preventDefault();
    if (!leaveStartDate) {
      showToast('Please select a leave start date.', 'error');
      return;
    }
    const effectiveEndDate = isHalfDay ? leaveStartDate : (leaveEndDate || leaveStartDate);
    const maxLeaveIso = getMaxFutureDateISO(1);
    if (leaveStartDate <= todayIso || effectiveEndDate <= todayIso) {
      showToast('Current date and past dates are not allowed for leave requests.', 'error');
      return;
    }
    if (leaveStartDate > maxLeaveIso || effectiveEndDate > maxLeaveIso) {
      showToast('Leave dates cannot be more than 1 year in the future.', 'error');
      return;
    }
    if (!leaveReason.trim() || !hasAlphaChar(leaveReason) || leaveReason.trim().length < 3) {
      showToast('Please enter a valid leave reason (at least 3 characters with letters).', 'error');
      return;
    }

    const calculatedDays = leaveDaysCount;
    if (calculatedDays <= 0) {
      showToast('Selected dates fall only on Sundays or Company Holidays (0 working days).', 'error');
      return;
    }

    const hasOverlap = (myLeaves || []).some(l => {
      if (!l || !['Pending Approval', 'Approved'].includes(l.status)) return false;
      const exStart = String(l.startDate || '').slice(0, 10);
      const exEnd = String(l.endDate || l.startDate || '').slice(0, 10);
      if (!exStart || !exEnd) return false;
      return leaveStartDate <= exEnd && effectiveEndDate >= exStart;
    });
    if (hasOverlap) {
      showToast('You already have a Pending or Approved leave overlapping these dates.', 'error');
      return;
    }

    requestLeave({
      leaveType,
      startDate: leaveStartDate,
      endDate: effectiveEndDate,
      daysCount: calculatedDays,
      isHalfDay,
      halfDaySession: isHalfDay ? halfDaySession : undefined,
      reason: leaveReason.trim()
    });

    closeLeaveModal();
  };

  // Leave filters (Default to current month)
  const [adminStatusFilter, setAdminStatusFilter] = useState('All');
  const [adminRoleFilter, setAdminRoleFilter] = useState('All');
  const [adminLeaveTypeFilter, setAdminLeaveTypeFilter] = useState('All');
  const [leaveDateRangeStart, setLeaveDateRangeStart] = useState('');
  const [leaveDateRangeEnd, setLeaveDateRangeEnd] = useState('');
  const [leaveSearch, setLeaveSearch] = useState('');

  const isLeaveCurrentMonthActive = leaveDateRangeStart === defaultMonthStart && leaveDateRangeEnd === defaultMonthEnd;

  // Pending leaves count for admin badge
  const pendingLeavesAdminCount = useMemo(() => {
    return leaves.filter(l => l.status === 'Pending Approval').length;
  }, [leaves]);

  const [myLeaveStatusFilter, setMyLeaveStatusFilter] = useState('All');
  const [myLeaveTypeFilter, setMyLeaveTypeFilter] = useState('All');
  const [myLeaveSearch, setMyLeaveSearch] = useState('');

  // Personal leaves for current user
  const myLeaves = useMemo(() => {
    if (!currentUser) return [];
    return leaves.filter(l => l.employeeId === currentUser.id);
  }, [leaves, currentUser]);

  // Personal leaves filtered by current month / date range, status, leave type, and search
  const filteredMyLeaves = useMemo(() => {
    if (!currentUser) return [];
    return myLeaves.filter(l => {
      if (leaveDateRangeStart || leaveDateRangeEnd) {
        const start = l.startDate || l.requestedAt?.slice(0, 10);
        const end = l.endDate || start;
        if (leaveDateRangeStart && end && end < leaveDateRangeStart) return false;
        if (leaveDateRangeEnd && start && start > leaveDateRangeEnd) return false;
      }
      if (myLeaveStatusFilter !== 'All' && l.status !== myLeaveStatusFilter) return false;
      if (myLeaveTypeFilter !== 'All' && l.leaveType !== myLeaveTypeFilter) return false;
      if (myLeaveSearch) {
        const q = myLeaveSearch.toLowerCase();
        const matchType = l.leaveType?.toLowerCase().includes(q);
        const matchReason = l.reason?.toLowerCase().includes(q);
        const matchId = l.id?.toLowerCase().includes(q);
        const matchRemarks = l.actionRemarks?.toLowerCase().includes(q);
        if (!matchType && !matchReason && !matchId && !matchRemarks) return false;
      }
      return true;
    });
  }, [myLeaves, currentUser, leaveDateRangeStart, leaveDateRangeEnd, myLeaveStatusFilter, myLeaveTypeFilter, myLeaveSearch]);

  // Approved leave days for current user in the current month
  const myMonthApprovedLeaveDays = useMemo(() => {
    if (!currentUser) return 0;
    const currentMonthIso = todayIso.slice(0, 7); // e.g. "2026-11"
    return myLeaves
      .filter(l => l.status === 'Approved' && (
        l.startDate?.startsWith(currentMonthIso) ||
        l.endDate?.startsWith(currentMonthIso) ||
        l.requestedAt?.startsWith(currentMonthIso)
      ))
      .reduce((acc, c) => acc + (Number(c.daysCount) || 1), 0);
  }, [myLeaves, todayIso, currentUser]);

  // Admin view: leaves matching active date scope (in default current-month view, always include Pending Approval requests regardless of month)
  const adminDateScopedLeaves = useMemo(() => {
    return leaves.filter(l => {
      if (leaveDateRangeStart || leaveDateRangeEnd) {
        if (isLeaveCurrentMonthActive && l.status === 'Pending Approval') {
          return true;
        }
        const start = l.startDate || l.requestedAt?.slice(0, 10);
        const end = l.endDate || start;
        if (leaveDateRangeStart && end && end < leaveDateRangeStart) return false;
        if (leaveDateRangeEnd && start && start > leaveDateRangeEnd) return false;
      }
      return true;
    });
  }, [leaves, leaveDateRangeStart, leaveDateRangeEnd, isLeaveCurrentMonthActive]);

  // Admin view: all employee leaves across all roles (Defaults to current month + all pending requests)
  const filteredAdminLeaves = useMemo(() => {
    return adminDateScopedLeaves.filter(l => {
      if (adminStatusFilter !== 'All' && l.status !== adminStatusFilter) return false;
      if (adminRoleFilter !== 'All' && l.employeeRole !== adminRoleFilter) return false;
      if (adminLeaveTypeFilter !== 'All' && l.leaveType !== adminLeaveTypeFilter) return false;

      if (leaveSearch.trim()) {
        const q = leaveSearch.toLowerCase();
        const matchesName = l.employeeName?.toLowerCase().includes(q);
        const matchesEmpId = l.employeeId?.toLowerCase().includes(q);
        const matchesRole = l.employeeRole?.toLowerCase().includes(q);
        const matchesType = l.leaveType?.toLowerCase().includes(q);
        const matchesReason = l.reason?.toLowerCase().includes(q);
        if (!matchesName && !matchesEmpId && !matchesRole && !matchesType && !matchesReason) return false;
      }
      return true;
    });
  }, [adminDateScopedLeaves, adminStatusFilter, adminRoleFilter, adminLeaveTypeFilter, leaveSearch]);

  const hasActiveAdminLeaveFilters = 
    adminStatusFilter !== 'All' || 
    adminRoleFilter !== 'All' || 
    adminLeaveTypeFilter !== 'All' || 
    Boolean(leaveDateRangeStart || leaveDateRangeEnd) || 
    Boolean(leaveSearch.trim());

  const resetAdminLeaveFilters = () => {
    setAdminStatusFilter('All');
    setAdminRoleFilter('All');
    setAdminLeaveTypeFilter('All');
    setLeaveDateRangeStart('');
    setLeaveDateRangeEnd('');
    setLeaveSearch('');
  };

  // ----------------------------------------------------
  // ATTENDANCE REGULARIZATION STATE & FILTERS
  // ----------------------------------------------------
  const [activeSubTab, setActiveSubTab] = useState(() => location?.state?.activeSubTab || 'leaves'); // 'leaves' | 'regularizations'
  const [showRegularizeModal, setShowRegularizeModal] = useState(false);

  useEffect(() => {
    if (location?.state?.activeTab) {
      setActiveTab(location.state.activeTab);
    }
    if (location?.state?.activeSubTab) {
      setActiveSubTab(location.state.activeSubTab);
    }
  }, [location?.key, location?.state]);

  // Default missed date to yesterday
  const defaultMissedDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toISOString().split('T')[0];
  }, []);

  const resetRegularizeModalForm = () => {
    setRegMissedDate(defaultMissedDate);
    setRegExpectedInTime('09:30 AM');
    setRegReason('Whole Day Field Visit');
    setRegCustomReason('');
    setRegRemarks('');
  };

  const closeRegularizeModal = () => {
    resetRegularizeModalForm();
    setShowRegularizeModal(false);
  };

  const [regMissedDate, setRegMissedDate] = useState(defaultMissedDate);
  const [regExpectedInTime, setRegExpectedInTime] = useState('09:30 AM');
  const [regReason, setRegReason] = useState('Whole Day Field Visit');
  const [regCustomReason, setRegCustomReason] = useState('');
  const [regRemarks, setRegRemarks] = useState('');

  // Admin action dialogs for Regularizations
  const [approvingReg, setApprovingReg] = useState(null);
  const [approveRegRemarks, setApproveRegRemarks] = useState('');
  const [rejectingReg, setRejectingReg] = useState(null);
  const [rejectRegRemarks, setRejectRegRemarks] = useState('');
  const [viewingReg, setViewingReg] = useState(null);

  // Lock background page scroll whenever any modal is open
  const isAnyModalOpen = Boolean(
    showHolidayModal ||
    showRequestModal ||
    showRegularizeModal ||
    approvingLeave ||
    rejectingLeave ||
    approvingReg ||
    rejectingReg ||
    viewingReg
  );
  useEffect(() => {
    if (!isAnyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAnyModalOpen]);

  // Regularization Filters (Default to current month)
  const [regStatusFilter, setRegStatusFilter] = useState('All');
  const [regRoleFilter, setRegRoleFilter] = useState('All');
  const [regDateRangeStart, setRegDateRangeStart] = useState(defaultMonthStart);
  const [regDateRangeEnd, setRegDateRangeEnd] = useState(defaultMonthEnd);
  const [regSearchQuery, setRegSearchQuery] = useState('');

  const isRegCurrentMonthActive = regDateRangeStart === defaultMonthStart && regDateRangeEnd === defaultMonthEnd;

  // Selected date validation helpers for the Regularize modal
  const yesterdayIso = useMemo(() => {
    const d = new Date(`${todayIso}T00:00:00`);
    d.setDate(d.getDate() - 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, [todayIso]);
  const isSelectedDateSunday = useMemo(() => isSundayDate(regMissedDate), [regMissedDate]);
  const selectedDateHoliday = useMemo(() => getHolidayForDate(regMissedDate, holidays), [regMissedDate, holidays]);
  const isSelectedDateFuture = regMissedDate >= todayIso;
  const overlappingLeaveForDate = useMemo(() => {
    if (!currentUser || !regMissedDate) return null;
    return (leaves || []).find(l => {
      if (l.employeeId !== currentUser.id) return false;
      if (!['Approved', 'Pending Approval'].includes(l.status)) return false;
      const start = String(l.startDate || '').slice(0, 10);
      const end = String(l.endDate || l.startDate || '').slice(0, 10);
      return start && end && regMissedDate >= start && regMissedDate <= end;
    }) || null;
  }, [leaves, currentUser, regMissedDate]);
  const isSelectedDateAlreadyPunched = useMemo(() => {
    if (!currentUser || !regMissedDate) return false;
    const formatted = formatDateDDMMYYYY(regMissedDate);
    return attendance.some(a => a.employeeId === currentUser.id && a.date === formatted && a.status === 'Present');
  }, [attendance, currentUser, regMissedDate]);
  const existingRegForDate = useMemo(() => {
    if (!currentUser || !regMissedDate) return null;
    const formatted = formatDateDDMMYYYY(regMissedDate);
    return regularizations.find(r => r.employeeId === currentUser.id && (r.missedDate === regMissedDate || r.formattedDate === formatted) && r.status !== 'Rejected');
  }, [regularizations, currentUser, regMissedDate]);

  // Pending count for regularizations
  const pendingRegAdminCount = useMemo(() => {
    return regularizations.filter(r => r.status === 'Pending Approval').length;
  }, [regularizations]);

  // Total pending approvals for Tab 2 badge
  const totalPendingTabApprovals = pendingLeavesAdminCount + pendingRegAdminCount;

  // Personal regularizations for logged-in user
  const myRegularizations = useMemo(() => {
    if (!currentUser) return [];
    return regularizations.filter(r => r.employeeId === currentUser.id);
  }, [regularizations, currentUser]);

  const [calendarMonth, setCalendarMonth] = useState(() => todayIso.slice(0, 7));
  const [selectedMissedDate, setSelectedMissedDate] = useState(null);

  const shiftCalendarMonth = (delta) => {
    const [y, m] = calendarMonth.split('-').map(Number);
    if (!y || !m) return;
    const d = new Date(y, m - 1 + delta, 1);
    setCalendarMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    setSelectedMissedDate(null);
  };

  const attendanceCalendar = useMemo(() => {
    const [y, m] = calendarMonth.split('-').map(Number);
    if (!y || !m) return { label: '', firstWeekday: 0, days: [] };
    const monthLabel = new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const daysInMonth = new Date(y, m, 0).getDate();
    const firstWeekday = new Date(y, m - 1, 1).getDay();

    const attByIso = new Map();
    if (currentUser?.id) {
      (attendance || []).forEach(a => {
        if (a.employeeId === currentUser.id) {
          const iso = toIsoDateString(a.date);
          if (iso) attByIso.set(iso, a);
        }
      });
    }

    const regByIso = new Map();
    (myRegularizations || []).forEach(r => {
      const iso = toIsoDateString(r.missedDate);
      if (!iso) return;
      const prev = regByIso.get(iso);
      if (!prev || prev.status === 'Rejected') regByIso.set(iso, r);
    });

    const days = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const weekday = new Date(y, m - 1, day).getDay();
      const isSunday = weekday === 0;
      const holidayObj = getHolidayForDate(iso, holidays);
      const punchRec = attByIso.get(iso) || null;
      const regRec = regByIso.get(iso) || null;
      const isToday = iso === todayIso;
      const isPast = iso < todayIso;
      const isMissed = isPast && !isSunday && !holidayObj && !punchRec;
      days.push({
        day,
        iso,
        isSunday,
        holidayObj,
        punchRec,
        regRec,
        isToday,
        isPast,
        isMissed
      });
    }
    return { label: monthLabel, firstWeekday, days };
  }, [calendarMonth, attendance, holidays, myRegularizations, currentUser?.id, todayIso]);

  const [myRegStatusFilter, setMyRegStatusFilter] = useState('All');
  const [myRegSearch, setMyRegSearch] = useState('');

  // Filtered personal regularizations
  const filteredMyRegularizations = useMemo(() => {
    if (!currentUser) return [];
    return myRegularizations.filter(r => {
      if (regDateRangeStart || regDateRangeEnd) {
        const d = r.missedDate || r.requestedAt?.slice(0, 10);
        if (regDateRangeStart && d && d < regDateRangeStart) return false;
        if (regDateRangeEnd && d && d > regDateRangeEnd) return false;
      }
      if (myRegStatusFilter !== 'All' && r.status !== myRegStatusFilter) return false;
      if (myRegSearch) {
        const q = myRegSearch.toLowerCase();
        const matchReason = r.reason?.toLowerCase().includes(q);
        const matchRemarks = r.remarks?.toLowerCase().includes(q);
        const matchDate = r.formattedDate?.toLowerCase().includes(q);
        const matchId = r.id?.toLowerCase().includes(q);
        const matchActionRemarks = r.actionRemarks?.toLowerCase().includes(q);
        if (!matchReason && !matchRemarks && !matchDate && !matchId && !matchActionRemarks) return false;
      }
      return true;
    });
  }, [myRegularizations, currentUser, regDateRangeStart, regDateRangeEnd, myRegStatusFilter, myRegSearch]);

  // Admin view: all regularizations (in default current-month view, always include Pending Approval requests regardless of month)
  const filteredAdminRegularizations = useMemo(() => {
    return regularizations.filter(r => {
      if (regStatusFilter !== 'All' && r.status !== regStatusFilter) return false;
      if (regRoleFilter !== 'All' && r.employeeRole !== regRoleFilter) return false;
      if (regDateRangeStart || regDateRangeEnd) {
        if (!(isRegCurrentMonthActive && r.status === 'Pending Approval')) {
          const d = r.missedDate || r.requestedAt?.slice(0, 10);
          if (regDateRangeStart && d && d < regDateRangeStart) return false;
          if (regDateRangeEnd && d && d > regDateRangeEnd) return false;
        }
      }
      if (regSearchQuery.trim()) {
        const q = regSearchQuery.toLowerCase();
        const mName = r.employeeName?.toLowerCase().includes(q);
        const mEmpId = r.employeeId?.toLowerCase().includes(q);
        const mRole = r.employeeRole?.toLowerCase().includes(q);
        const mReason = r.reason?.toLowerCase().includes(q);
        const mRemarks = r.remarks?.toLowerCase().includes(q);
        const mDate = (r.formattedDate || r.missedDate)?.toLowerCase().includes(q);
        if (!mName && !mEmpId && !mRole && !mReason && !mRemarks && !mDate) return false;
      }
      return true;
    });
  }, [regularizations, regStatusFilter, regRoleFilter, regDateRangeStart, regDateRangeEnd, regSearchQuery]);

  // Submit handler for Regularization
  const handleSubmitRegularization = async (e) => {
    e.preventDefault();
    if (!regMissedDate) {
      showToast('Please select the missed attendance date.', 'error');
      return;
    }
    if (isSelectedDateFuture) {
      showToast('Only past missed dates can be regularized. Use Punch In for today.', 'error');
      return;
    }
    if (overlappingLeaveForDate) {
      showToast(`You already have a ${overlappingLeaveForDate.status} leave on ${formatDateDDMMYYYY(regMissedDate)}.`, 'error');
      return;
    }
    if (isSelectedDateSunday) {
      showToast('Sundays are weekly holidays. Attendance regularization is not applicable.', 'error');
      return;
    }
    if (selectedDateHoliday) {
      showToast(`${formatDateDDMMYYYY(regMissedDate)} was a company holiday (${selectedDateHoliday.name}). Regularization is not required.`, 'error');
      return;
    }
    if (isSelectedDateAlreadyPunched) {
      showToast(`You already have a Present attendance record for ${formatDateDDMMYYYY(regMissedDate)}.`, 'info');
      return;
    }
    if (existingRegForDate) {
      showToast(`A regularization request for ${formatDateDDMMYYYY(regMissedDate)} is already ${existingRegForDate.status.toLowerCase()}.`, 'warning');
      return;
    }
    const resolvedRegReason = regReason === 'Other' ? regCustomReason.trim() : regReason;
    if (!resolvedRegReason || !hasAlphaChar(resolvedRegReason)) {
      showToast('Please specify a valid reason for the missed punch.', 'error');
      return;
    }
    if (!regRemarks.trim() || !hasAlphaChar(regRemarks) || regRemarks.trim().length < 3) {
      showToast('Please provide valid explanation remarks (at least 3 characters with letters).', 'error');
      return;
    }

    const created = await requestRegularization({
      missedDate: regMissedDate,
      expectedInTime: regExpectedInTime,
      reason: resolvedRegReason,
      remarks: regRemarks.trim()
    });

    if (created) {
      closeRegularizeModal();
      if (activeTab === 'leaves') {
        setActiveSubTab('regularizations');
      }
    }
  };

  // Handle Export CSV (Exports ONLY logged-in user's punch records)
  const handleExportCSV = () => {
    const exportData = myAttendanceRecords.map(a => ({
      'Punch ID': a.id,
      'Date (DD-MM-YYYY)': a.date,
      'Employee ID': a.employeeId,
      'Employee Name': a.employeeName,
      'Role': a.employeeRole || a.role || currentUser?.role || '-',
      'In Time': formatTimeNoSeconds(a.inTime),
      'Status': a.status,
      'Punch Mode': a.punchMode || 'Web In-Punch'
    }));
    exportToCSV(exportData, `My_Attendance_Report_${currentUser?.id}_${todayFormatted}.csv`);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 text-gold-300 text-xs font-bold uppercase tracking-wider">
            
            
          </div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            {isStrictAdmin ? 'Approve Employee Leaves' : `${currentUser?.name} — Attendance & Leave Desk`}
          </h2>

          <div className="mt-3 inline-flex items-center gap-2 bg-white/10 px-3 py-1 rounded-lg text-xs font-mono border border-white/10">
            <span>User ID: <strong>{currentUser?.id}</strong></span>
            <span>•</span>
            <span>Role: <strong>{currentUser?.role}</strong></span>
          </div>
        </div>

        {/* Live Clock Card */}
        <div className="rounded-2xl bg-black/40 border border-white/15 p-4 text-center min-w-[220px] shadow-inner backdrop-blur-sm self-start md:self-auto">
          <div className="text-[11px] font-bold text-gold-300 uppercase tracking-widest flex items-center justify-center gap-1.5 mb-1">
            <Calendar className="w-3.5 h-3.5 text-gold-400" />
            <span>Today (DD-MM-YYYY)</span>
          </div>
          <div className="text-xl font-extrabold text-white tracking-wider font-mono">
            {todayFormatted}
          </div>
          <div className="text-xs font-mono text-emerald-400 font-bold mt-1 bg-white/10 py-1 px-2.5 rounded-lg inline-block">
            {currentTime.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
          </div>
          <div className="text-[10px] text-white/60 mt-1 capitalize">
            {currentTime.toLocaleDateString('en-IN', { weekday: 'long' })}
          </div>
        </div>
      </div>

      {/* TOP TAB NAVIGATION BAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex items-center gap-2">
          {/* Tab 1: Daily In-Punch & History */}
          {!isStrictAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-xs ${
              activeTab === 'attendance'
                ? 'bg-burgundy-900 text-white shadow-md'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <History className="w-4 h-4 text-gold-300" />
            <span>Daily In-Punch & History</span>
          </button>
          )}

          {/* Tab 2: Leave Management & Approvals */}
          <button
            type="button"
            onClick={() => setActiveTab('leaves')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition shadow-xs relative ${
              activeTab === 'leaves'
                ? 'bg-burgundy-900 text-white shadow-md'
                : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <CalendarCheck className="w-4 h-4 text-emerald-300" />
            <span>{isStrictAdmin ? 'Approve Leaves & Regularizations' : 'Leave & Regularization Desk'}</span>
            {!isStrictAdmin && isAdmin && totalPendingTabApprovals > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-amber-950 animate-pulse" title={`${pendingLeavesAdminCount} pending leaves, ${pendingRegAdminCount} pending regularizations`}>
                {totalPendingTabApprovals}
              </span>
            )}
            {isStrictAdmin && totalPendingTabApprovals > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-amber-950 animate-pulse" title={`${pendingLeavesAdminCount} pending leaves, ${pendingRegAdminCount} pending regularizations`}>
                {totalPendingTabApprovals}
              </span>
            )}
          </button>
        </div>

        {/* Action Buttons: Company Holidays, Declare Holiday (Admin), Regularize, Request Leave */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Company Holidays Button (Visible to all users) */}
          <button
            type="button"
            onClick={() => setShowHolidayModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold shadow-2xs transition active:scale-98 cursor-pointer"
            title="View Company Holidays Calendar"
          >
            <Calendar className="w-4 h-4 text-burgundy-800" />
            <span>Company Holidays</span>
            {upcomingHolidays.length > 0 && (
              <span className="ml-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-extrabold text-white shadow-sm">
                {upcomingHolidays.length}
              </span>
            )}
          </button>

          {/* Declare Holiday Button (Admin / Manager only) */}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setShowHolidayModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-burgundy-900 to-burgundy-950 hover:bg-burgundy-950 text-white text-xs font-bold shadow-sm transition active:scale-98 cursor-pointer"
              title="Declare new holiday for all company employees"
            >
              <Sparkles className="w-3.5 h-3.5 text-gold-300" />
              <span>+ Declare Holiday</span>
            </button>
          )}

          {/* Action Button: Apply Leave (Opens modal directly, hidden for Admin) */}
          {!isStrictAdmin && (
            <button
              type="button"
              onClick={() => setShowRequestModal(true)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-sm transition active:scale-98 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Request Leave</span>
            </button>
          )}
        </div>
      </div>

      {/* ==================================================== */}
      {/* TAB 1: DAILY IN-PUNCH & HISTORY                      */}
      {/* ==================================================== */}
      {!isStrictAdmin && activeTab === 'attendance' && (
        <div className="space-y-5">
          {/* This Month's Declared Holidays Alert Banner (Visible to all users) */}
          {currentMonthHolidays.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50/90 via-[#FAF6EF] to-amber-50/70 p-3.5 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 shadow-xs">
                  <Calendar className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                      Company Holidays on this Month ({todayIso.slice(0, 7)})
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-950">
                      {currentMonthHolidays.length} Day{currentMonthHolidays.length > 1 ? 's' : ''} Off
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap mt-1.5">
                    {currentMonthHolidays.map(h => (
                      <span key={h.id} className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-950 bg-white px-2.5 py-1 rounded-lg border border-amber-300 shadow-2xs">
                        <span className="w-2 h-2 rounded-full bg-amber-500" />
                        <strong className="font-mono text-burgundy-900">{formatDate(h.date)}:</strong>
                        <span>{h.name}</span>
                        <span className="text-[10px] font-normal text-amber-700 font-sans">({h.type})</span>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHolidayModal(true)}
                className="text-xs font-bold text-burgundy-900 hover:text-burgundy-950 flex items-center gap-1 shrink-0 bg-white hover:bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-300 transition cursor-pointer self-start md:self-auto"
              >
                <span>{isAdmin ? 'Manage Holidays' : 'View Holiday List'}</span>
                <span>→</span>
              </button>
            </div>
          )}

          {/* 1. Personal Summary Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Today's Status */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-sm hover:shadow-md transition-all relative overflow-hidden group">
              <div className={`absolute top-0 left-0 h-1 w-full ${isTodaySunday ? 'bg-indigo-500' : todayHoliday ? 'bg-amber-500' : userTodayPunch ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 tracking-wide">Today's Attendance</span>
                <span className={`p-2 rounded-xl ${
                  isTodaySunday
                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                    : todayHoliday
                    ? 'bg-amber-50 text-amber-700 border border-amber-200'
                    : userTodayPunch
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}>
                  {isTodaySunday ? <Calendar className="w-4 h-4 text-indigo-600" /> : todayHoliday ? <Sparkles className="w-4 h-4 text-amber-600" /> : userTodayPunch ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Clock className="w-4 h-4 text-amber-600" />}
                </span>
              </div>
              <div className="mt-3">
                <div className="flex items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                    isTodaySunday
                      ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                      : todayHoliday
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : userTodayPunch 
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' 
                      : 'bg-amber-100 text-amber-800 border border-amber-300'
                  }`}>
                    <span className={`w-2 h-2 rounded-full ${isTodaySunday ? 'bg-indigo-500' : todayHoliday ? 'bg-amber-500 animate-pulse' : userTodayPunch ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
                    {isTodaySunday ? 'Sunday (Weekly Holiday)' : todayHoliday ? `Holiday: ${todayHoliday.name}` : userTodayPunch ? 'Present (In-Time)' : 'Not Punched In'}
                  </span>
                </div>
                <p className="text-xs font-medium text-slate-600 mt-2 flex items-center gap-1.5">
                  {isTodaySunday ? (
                    <span className="text-indigo-700 font-semibold">Weekly Holiday • Office Closed</span>
                  ) : todayHoliday ? (
                    <span className="text-amber-800 font-semibold">{todayHoliday.type} • Office Closed</span>
                  ) : userTodayPunch ? (
                    <>
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span>In-Time: <strong className="font-mono text-slate-900">{formatTimeNoSeconds(userTodayPunch.inTime)}</strong></span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      <span className="text-slate-500">Punch required for today</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Card 2: This Month's Punches */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-sm hover:shadow-md transition-all relative overflow-hidden group">
              <div className="absolute top-0 left-0 h-1 w-full bg-blue-500" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 tracking-wide">Present This Month</span>
                <span className="p-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
                  <Calendar className="w-4 h-4 text-blue-600" />
                </span>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold text-slate-900 font-mono flex items-baseline gap-1.5">
                  {myMonthPunchesCount}
                  <span className="text-xs font-bold text-slate-400 font-sans uppercase">
                    / {totalWorkingDaysInCurrentMonth} Working Days
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5 flex items-center gap-1">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>Sundays &amp; {currentMonthHolidays.length} holiday{currentMonthHolidays.length === 1 ? '' : 's'} excluded</span>
                </p>
              </div>
            </div>

            {/* Card 3: Approved Leaves */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-sm hover:shadow-md transition-all relative overflow-hidden group">
              <div className="absolute top-0 left-0 h-1 w-full bg-purple-500" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 tracking-wide">Approved Leaves (This Month)</span>
                <span className="p-2 rounded-xl bg-purple-50 text-purple-700 border border-purple-200">
                  <CalendarCheck className="w-4 h-4 text-purple-600" />
                </span>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold text-purple-900 font-mono flex items-baseline gap-1.5">
                  {myMonthApprovedLeaveDays}
                  <span className="text-xs font-bold text-slate-400 font-sans uppercase">Days Taken</span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Authorized leave approved for this month
                </p>
              </div>
            </div>

            {/* Card 4: Absent Days (Current Month) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-sm hover:shadow-md transition-all relative overflow-hidden group">
              <div className="absolute top-0 left-0 h-1 w-full bg-rose-500" />
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 tracking-wide">Absent This Month</span>
                <span className="p-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200">
                  <XCircle className="w-4 h-4 text-rose-600" />
                </span>
              </div>
              <div className="mt-3">
                <div className="text-2xl font-extrabold text-rose-700 font-mono flex items-baseline gap-1.5">
                  {myMonthAbsentDays}
                  <span className="text-xs font-bold text-slate-400 font-sans uppercase">
                    {myMonthAbsentDays === 1 ? 'Day' : 'Days'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">
                  Working days missed (excl. holidays &amp; leaves)
                </p>
              </div>
            </div>
          </div>

          {/* 2. Today's Punch Action Banner / Status */}
          {isTodaySunday ? (
            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 via-purple-50/40 to-indigo-50/80 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
                  <Calendar className="w-6 h-6 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-indigo-950 uppercase tracking-wide">
                      Sunday — Weekly Holiday
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-600 text-white shadow-xs">
                      Office Closed
                    </span>
                  </div>
                  <p className="text-xs text-indigo-900/80 mt-0.5">
                    Sundays are always holidays. Attendance punch is not required today (<strong className="font-mono">{todayFormatted}</strong>).
                  </p>
                </div>
              </div>
              <div className="text-xs text-indigo-700 font-bold bg-white px-3.5 py-1.5 rounded-xl border border-indigo-200 shadow-2xs font-mono self-start sm:self-auto">
                Weekly Off
              </div>
            </div>
          ) : todayHoliday ? (
            <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-gold-50/40 to-amber-50 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
                  <Sparkles className="w-6 h-6 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-amber-950 uppercase tracking-wide">
                      Company Holiday — {todayHoliday.name}
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white shadow-xs">
                      {todayHoliday.type}
                    </span>
                  </div>
                  <p className="text-xs text-amber-900/80 mt-0.5">
                    Official holiday declared for all company offices on <strong className="font-mono">{todayFormatted}</strong>. Attendance punch is not required today.
                  </p>
                </div>
              </div>
              <div className="text-xs text-amber-900 font-bold bg-white px-3.5 py-1.5 rounded-xl border border-amber-300 shadow-2xs font-mono self-start sm:self-auto">
                Office Closed
              </div>
            </div>
          ) : userTodayPunch ? null : (
            <div className="rounded-2xl border-2 border-gold-300 bg-gradient-to-br from-white via-[#FAF6EF]/60 to-gold-50/40 p-5 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-burgundy-900 text-gold-300">
                    <Clock className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900 font-corporate">
                    Daily In-Time Attendance Punch Pending
                  </h3>
                </div>
                <p className="text-xs text-slate-600 max-w-xl">
                  You haven't marked your in-time attendance punch for <strong className="font-mono">{todayFormatted}</strong> yet. Register your in-punch before starting your workday.
                </p>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => setShowRegularizeModal(true)}
                  className="px-4 py-3.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                  title="Missed a previous day punch due to field visit or power cut? Apply to regularize"
                >
                  <RotateCcw className="w-4 h-4 text-amber-700" />
                  <span>Regularize Missed Day</span>
                </button>
                <button
                  type="button"
                  onClick={punchIn}
                  className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-emerald-600 via-emerald-700 to-teal-800 text-white font-extrabold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-98"
                >
                  <Clock className="w-4 h-4 text-emerald-200" />
                  <span>PUNCH IN (IN TIME)</span>
                </button>
              </div>
            </div>
          )}

          {/* Interactive Monthly Attendance Calendar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-lg bg-burgundy-50 text-burgundy-900">
                  <Calendar className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-corporate">
                    Monthly Attendance Calendar
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Click any missed working day to submit an attendance regularization request
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(-1)}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="min-w-[140px] text-center text-xs font-extrabold text-slate-900">
                  {attendanceCalendar.label}
                </span>
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(1)}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                {calendarMonth !== todayIso.slice(0, 7) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCalendarMonth(todayIso.slice(0, 7));
                      setSelectedMissedDate(null);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 text-[11px] font-bold text-burgundy-900 transition cursor-pointer"
                  >
                    Current Month
                  </button>
                )}
              </div>
            </div>

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-400 border border-emerald-600 inline-block" />
                Punched / Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-rose-400 border border-rose-600 inline-block" />
                Sunday (Weekly Off)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-orange-400 border border-orange-600 inline-block" />
                Company Holiday
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-100 border border-amber-400 inline-block" />
                Missed Punch (Click to Regularize)
              </span>
            </div>

            {/* Weekday Header + 7-col Calendar Grid */}
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, idx) => (
                <div
                  key={d}
                  className={`py-1.5 text-[11px] font-extrabold uppercase tracking-wider rounded-lg ${
                    idx === 0 ? 'text-rose-700 bg-rose-50/70' : 'text-slate-600 bg-slate-50'
                  }`}
                >
                  {d}
                </div>
              ))}

              {Array.from({ length: attendanceCalendar.firstWeekday }).map((_, i) => (
                <div key={`empty-${i}`} className="min-h-[68px] rounded-xl bg-slate-50/40" />
              ))}

              {attendanceCalendar.days.map((cell) => {
                const isSelected = selectedMissedDate === cell.iso;
                let tileStyle = 'bg-slate-50 border-slate-200 text-slate-400';
                let statusText = cell.isToday ? 'Not Punched' : '';

                if (cell.isSunday) {
                  tileStyle = 'bg-rose-100 border-rose-300 text-rose-800';
                  statusText = 'Sunday';
                } else if (cell.holidayObj) {
                  tileStyle = 'bg-orange-100 border-orange-400 text-orange-900';
                  statusText = cell.holidayObj.title || 'Holiday';
                } else if (cell.punchRec) {
                  tileStyle = 'bg-emerald-100 border-emerald-400 text-emerald-900';
                  statusText = formatTimeNoSeconds(cell.punchRec.inTime) || 'Present';
                } else if (cell.isMissed) {
                  tileStyle = isSelected
                    ? 'bg-amber-200 border-burgundy-800 text-burgundy-950 ring-2 ring-burgundy-800/30 cursor-pointer'
                    : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100 cursor-pointer';
                  statusText = cell.regRec?.status === 'Pending Approval'
                    ? 'Reg. Pending'
                    : 'Missed';
                } else if (cell.isToday) {
                  tileStyle = 'bg-burgundy-50 border-burgundy-300 text-burgundy-900';
                }

                const clickable = cell.isMissed && !isStrictAdmin;

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    disabled={!clickable}
                    onClick={() => {
                      if (!clickable) return;
                      setSelectedMissedDate(prev => (prev === cell.iso ? null : cell.iso));
                    }}
                    title={
                      cell.holidayObj
                        ? `Company Holiday: ${cell.holidayObj.title || 'Holiday'}`
                        : cell.punchRec
                        ? `Punched In at ${formatTimeNoSeconds(cell.punchRec.inTime)}`
                        : clickable
                        ? `Missed punch on ${formatDate(cell.iso)} — click to request regularization`
                        : formatDate(cell.iso)
                    }
                    className={`min-h-[68px] rounded-xl border p-1.5 flex flex-col justify-between text-left transition disabled:cursor-default ${tileStyle} ${
                      cell.isToday ? 'ring-2 ring-burgundy-600/30' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-xs font-extrabold">{cell.day}</span>
                      {cell.isToday && (
                        <span className="text-[9px] font-bold px-1 rounded bg-burgundy-900 text-white">
                          Today
                        </span>
                      )}
                    </div>
                    {statusText && (
                      <span className="text-[10px] font-bold leading-tight truncate w-full">
                        {statusText}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Selected Missed Date -> Regularization Action Bar */}
            {selectedMissedDate && !isStrictAdmin && (() => {
              const picked = attendanceCalendar.days.find(d => d.iso === selectedMissedDate);
              if (!picked || !picked.isMissed) return null;
              const hasPendingReg = picked.regRec?.status === 'Pending Approval';
              return (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-amber-950">
                    <span className="font-extrabold">Selected Missed Date: {formatDate(selectedMissedDate)}</span>
                    <span className="block text-[11px] text-amber-800 mt-0.5">
                      {hasPendingReg
                        ? 'A regularization request is already Pending Approval for this date.'
                        : 'No punch-in recorded on this working day. Submit an attendance regularization request.'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSelectedMissedDate(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Close
                    </button>
                    {!hasPendingReg && (
                      <button
                        type="button"
                        onClick={() => {
                          setRegMissedDate(selectedMissedDate);
                          setShowRegularizeModal(true);
                          setSelectedMissedDate(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-burgundy-900 hover:bg-burgundy-800 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5 text-gold-300" />
                        <span>Request Regularization</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Personal Attendance History Table Section */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            {/* Table Header */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-lg bg-burgundy-50 text-burgundy-900">
                  <History className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900 font-corporate">
                    My Attendance In-Time History
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Sundays are always holidays and excluded from monthly calculations
                  </p>
                </div>
              </div>
            </div>

            {/* Filter Bar with Search and Calendar Date Range Picker */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search by In-Time, Date, or Status..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                  className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-8 pr-8 focus:outline-none focus:border-burgundy-800 bg-white"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => { setSearchQuery(''); setCurrentPage(1); }}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Custom Date Range in Calendar */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Calendar Date Range Pickers */}
                <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 shadow-xs">
                  <Calendar className="w-3.5 h-3.5 text-burgundy-800 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-600">From:</span>
                  <input
                    type="date"
                    value={dateRangeStart}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDateRangeStart(val);
                      if (val && dateRangeEnd && dateRangeEnd < val) {
                        setDateRangeEnd(val);
                      }
                      setCurrentPage(1);
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                  />
                  <span className="text-[11px] font-bold text-slate-600 ml-1">To:</span>
                  <input
                    type="date"
                    min={dateRangeStart || undefined}
                    value={dateRangeEnd}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDateRangeEnd(dateRangeStart && val && val < dateRangeStart ? dateRangeStart : val);
                      setCurrentPage(1);
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                  />
                </div>

                {(!isCurrentMonthActive || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDateRangeStart(defaultMonthStart);
                      setDateRangeEnd(defaultMonthEnd);
                      setSearchQuery('');
                      setCurrentPage(1);
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 border border-rose-700 rounded-xl shadow-sm transition cursor-pointer"
                    title="Reset to current month"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            {/* Personal Attendance Records Table */}
            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700 min-w-[700px]">
                  <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Sl.No</th>
                      <th className="px-4 py-3 font-mono">Date (DD-MM-YYYY)</th>
                      <th className="px-4 py-3">User Details</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3 font-mono">In Time</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedRecords.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 italic">
                          No personal attendance punch records found matching your filters.
                        </td>
                      </tr>
                    ) : (
                      paginatedRecords.map((item, idx) => (
                        <tr key={item.id} className="hover:bg-[#FAF6EF]/60 transition">
                          <td className="px-4 py-3 font-mono font-bold text-slate-700">
                            {(currentPage - 1) * itemsPerPage + idx + 1}
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-slate-900 bg-amber-50/50">
                            {formatDate(item.date)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-bold text-slate-900">{item.employeeName}</div>
                            <div className="text-[10px] text-slate-400 font-mono">{item.employeeId}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              {item.employeeRole || item.role || currentUser?.role || '-'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono font-bold text-emerald-800">
                            <div className="flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{formatTimeNoSeconds(item.inTime)}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {item.isRegularized ? (
                              <div className="flex flex-col gap-0.5">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-900 border border-teal-300">
                                  <CheckCircle2 className="w-3 h-3 text-teal-600" />
                                  <span>Present (Regularized)</span>
                                </span>
                                {item.regularizationReason && (
                                  <span className="text-[10px] text-teal-700 italic font-medium ml-1">
                                    • {item.regularizationReason}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>{item.status || 'Present'}</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Reusable Pagination */}
              <Pagination
                currentPage={currentPage}
                totalItems={serverTotalAttendance}
                itemsPerPage={itemsPerPage}
                onPageChange={setCurrentPage}
                summaryLabel="attendance entries"
              />
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* TAB 2: LEAVE MANAGEMENT & REGULARIZATION             */}
      {/* ==================================================== */}
      {activeTab === 'leaves' && (
        <div className="space-y-6">
          {/* Sub-navigation pills inside Tab 2 */}
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <button
              type="button"
              onClick={() => setActiveSubTab('leaves')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeSubTab === 'leaves'
                  ? 'bg-burgundy-900 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <CalendarCheck className="w-4 h-4 text-emerald-300" />
              <span>Leave Applications</span>
              {pendingLeavesAdminCount > 0 && isAdmin && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-amber-950">
                  {pendingLeavesAdminCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('regularizations')}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeSubTab === 'regularizations'
                  ? 'bg-burgundy-900 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <RotateCcw className="w-4 h-4 text-amber-300" />
              <span>Attendance Regularizations</span>
              {pendingRegAdminCount > 0 && isAdmin && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-black bg-amber-400 text-amber-950 animate-pulse">
                  {pendingRegAdminCount}
                </span>
              )}
            </button>
          </div>

          {activeSubTab === 'leaves' && (
            <div className="space-y-6">
          {/* Quick Metrics for Leaves */}
          {isStrictAdmin ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Requisitions</span>
                <span className="text-2xl font-black text-slate-900">{adminDateScopedLeaves.length}</span>
                <span className="text-[10px] text-slate-500 block mt-1 font-semibold">Across all employee roles</span>
              </div>

              <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-white via-amber-50/50 to-amber-100/30 p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-amber-900 block flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Pending Admin Approvals
                </span>
                <span className="text-2xl font-black text-amber-900">
                  {adminDateScopedLeaves.filter(l => l.status === 'Pending Approval').length}
                </span>
                <span className="text-[10px] text-amber-800 font-semibold block mt-1">Action required by Admin</span>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-emerald-800 block">Approved Leaves</span>
                <span className="text-2xl font-black text-emerald-900">
                  {adminDateScopedLeaves.filter(l => l.status === 'Approved').length}
                </span>
                <span className="text-[10px] text-emerald-700 block mt-1 font-semibold">Sanctioned employee requests</span>
              </div>

              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-rose-800 block">Rejected Leaves</span>
                <span className="text-2xl font-black text-rose-900">
                  {adminDateScopedLeaves.filter(l => l.status === 'Rejected').length}
                </span>
                <span className="text-[10px] text-rose-700 block mt-1 font-semibold">Declined applications</span>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">My Submitted Applications</span>
                <span className="text-2xl font-black text-slate-900">{myLeaves.length}</span>
                <span className="text-[10px] text-slate-500 block mt-1">Total requests recorded</span>
              </div>

              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-amber-800 block">My Pending Requests</span>
                <span className="text-2xl font-black text-amber-900">
                  {myLeaves.filter(l => l.status === 'Pending Approval').length}
                </span>
                <span className="text-[10px] text-amber-700 block mt-1 font-semibold">Waiting for Admin approval</span>
              </div>

              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
                <span className="text-[10px] uppercase font-bold text-emerald-800 block">My Approved Days</span>
                <span className="text-2xl font-black text-emerald-900">
                  {myLeaves.filter(l => l.status === 'Approved').reduce((acc, c) => acc + (Number(c.daysCount) || 1), 0)}
                </span>
                <span className="text-[10px] text-emerald-700 block mt-1 font-semibold">Days sanctioned</span>
              </div>

              {isAdmin ? (
                <div className="rounded-2xl border-2 border-gold-300 bg-gradient-to-br from-white via-gold-50/30 to-[#FAF6EF] p-4 shadow-sm">
                  <span className="text-[10px] uppercase font-bold text-burgundy-900 block flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Admin Pending Action
                  </span>
                  <span className="text-2xl font-black text-burgundy-900">{pendingLeavesAdminCount}</span>
                  <span className="text-[10px] text-burgundy-800 font-semibold block mt-1">
                    Requisitions across company
                  </span>
                </div>
              ) : (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
                  <span className="text-[10px] uppercase font-bold text-rose-800 block">My Rejected Requests</span>
                  <span className="text-2xl font-black text-rose-900">
                    {myLeaves.filter(l => l.status === 'Rejected').length}
                  </span>
                  <span className="text-[10px] text-rose-700 block mt-1">Declined with remarks</span>
                </div>
              )}
            </div>
          )}

          {/* ADMIN APPROVAL CONSOLE (Req: "admin action show the users of who raise the leave") */}
          {isAdmin && (
            <div className="rounded-2xl border-2 border-burgundy-900/30 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-burgundy-900 text-gold-300">
                    <ShieldCheck className="w-5 h-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 font-corporate flex items-center gap-2">
                      <span>Admin Leave Approval Console</span>
                      {pendingLeavesAdminCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                          {pendingLeavesAdminCount} Action Required
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Review requisitions raised across all roles (RM, Sales Manager, Ops, Manager) and sanction or reject
                    </p>
                  </div>
                </div>

                {/* Status Filter Buttons & Reset */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {['All', 'Pending Approval', 'Approved', 'Rejected'].map(status => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setAdminStatusFilter(status)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                          adminStatusFilter === status
                            ? status === 'Pending Approval'
                              ? 'bg-amber-500 text-amber-950 font-black shadow-xs ring-2 ring-amber-400/40'
                              : 'bg-burgundy-900 text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>

                  {hasActiveAdminLeaveFilters && (
                    <button
                      type="button"
                      onClick={resetAdminLeaveFilters}
                      className="flex items-center gap-1 text-xs text-white font-bold px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 transition border border-rose-700 shadow-sm cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Filters</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Role Filter Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                  <Filter className="w-3.5 h-3.5 text-slate-400" /> Filter by Role:
                </span>
                {['All', 'RM', 'Sales Manager', 'Ops', 'Manager'].map(role => {
                  const statusScoped = adminStatusFilter === 'All'
                    ? adminDateScopedLeaves
                    : adminDateScopedLeaves.filter(l => l.status === adminStatusFilter);
                  const roleCount = role === 'All'
                    ? statusScoped.length
                    : statusScoped.filter(l => l.employeeRole === role).length;
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setAdminRoleFilter(role)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                        adminRoleFilter === role
                          ? 'bg-burgundy-900 text-white shadow-xs font-bold'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <span>{role === 'All' ? 'All Roles' : role}</span>
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                        adminRoleFilter === role
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-200 text-slate-600'
                      }`}>
                        {roleCount}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Search, Leave Type & Date Range Filter Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1 items-center">
                {/* Search Bar (5 cols) */}
                <div className="sm:col-span-5 relative">
                  <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search by Employee Name, Role, ID, Reason..."
                    value={leaveSearch}
                    onChange={(e) => setLeaveSearch(e.target.value)}
                    className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-9 pr-8 focus:outline-none focus:border-burgundy-800 bg-white"
                  />
                  {leaveSearch && (
                    <button
                      type="button"
                      onClick={() => setLeaveSearch('')}
                      className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Leave Type Select (3 cols) */}
                <div className="sm:col-span-3">
                  <select
                    value={adminLeaveTypeFilter}
                    onChange={(e) => setAdminLeaveTypeFilter(e.target.value)}
                    className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white font-medium text-slate-700"
                  >
                    <option value="All">All Leave Types</option>
                    <option value="Casual Leave (CL)">Casual Leave (CL)</option>
                    <option value="Sick Leave (SL)">Sick Leave (SL)</option>
                    <option value="Earned Leave (EL)">Earned Leave (EL)</option>
                    <option value="Privileged Leave (PL)">Privileged Leave (PL)</option>
                  </select>
                </div>

                {/* Date Range Pickers (4 cols, Defaults to Current Month) */}
                <div className="sm:col-span-4 flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 shadow-xs">
                  <Calendar className="w-3.5 h-3.5 text-burgundy-800 shrink-0" />
                  <span className="text-[11px] font-bold text-slate-600">From:</span>
                  <input
                    type="date"
                    value={leaveDateRangeStart}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLeaveDateRangeStart(val);
                      if (val && leaveDateRangeEnd && leaveDateRangeEnd < val) {
                        setLeaveDateRangeEnd(val);
                      }
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                  />
                  <span className="text-[11px] font-bold text-slate-600 ml-1">To:</span>
                  <input
                    type="date"
                    min={leaveDateRangeStart || undefined}
                    value={leaveDateRangeEnd}
                    onChange={(e) => {
                      const val = e.target.value;
                      setLeaveDateRangeEnd(leaveDateRangeStart && val && val < leaveDateRangeStart ? leaveDateRangeStart : val);
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                  />
                </div>
              </div>

              {/* Admin Leaves Table Showing WHO Raised the Leave */}
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 min-w-[850px]">
                    <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Sl.No</th>
                        <th className="px-4 py-3">Raised By (User Details)</th>
                        <th className="px-4 py-3">Leave Type</th>
                        <th className="px-4 py-3">Duration & Dates</th>
                        <th className="px-4 py-3">Reason</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Admin Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAdminLeaves.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-4 py-12 text-center">
                            <div className="max-w-sm mx-auto space-y-2">
                              <CalendarCheck className="w-8 h-8 text-slate-300 mx-auto" />
                              <p className="text-xs font-bold text-slate-700">No Leave Applications Found</p>
                              <p className="text-[11px] text-slate-400">
                                {leaves.length === 0
                                  ? 'No employee leave applications have been submitted yet.'
                                  : 'No applications match the current month or filter criteria.'}
                              </p>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        filteredAdminLeaves.map((leave, idx) => {
                          const isPending = leave.status === 'Pending Approval';
                          return (
                            <tr key={leave.id} className={`hover:bg-slate-50/80 transition ${
                              isPending ? 'bg-amber-50/30' : ''
                            }`}>
                              {/* Sl.No & Applied Date */}
                              <td className="px-4 py-3 font-mono">
                                <span className="font-bold text-slate-700 block">{idx + 1}</span>
                                <span className="text-[10px] text-slate-400 block mt-0.5 font-normal">Applied: {formatDate(leave.requestedAt)}</span>
                              </td>

                              {/* Raised By (Req: "show the users of who raise the leave") */}
                              <td className="px-4 py-3">
                                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                  <Users className="w-3.5 h-3.5 text-burgundy-800" />
                                  <span>{leave.employeeName}</span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
                                  <span>ID: {leave.employeeId}</span>
                                  <span>•</span>
                                  <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                    leave.employeeRole === 'RM'
                                      ? 'bg-blue-50 text-blue-700 border-blue-200'
                                      : leave.employeeRole === 'Sales Manager'
                                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                      : leave.employeeRole === 'Ops'
                                      ? 'bg-cyan-50 text-cyan-700 border-cyan-200'
                                      : leave.employeeRole === 'Manager'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-slate-100 text-slate-700 border-slate-200'
                                  }`}>
                                    {leave.employeeRole}
                                  </span>
                                </div>
                              </td>

                              {/* Leave Type */}
                              <td className="px-4 py-3 font-semibold text-slate-800">
                                {leave.leaveType}
                              </td>

                              {/* Duration & Dates */}
                              <td className="px-4 py-3">
                                <div className="font-mono font-bold text-slate-900">
                                  {formatDate(leave.startDate)} {leave.endDate && leave.endDate !== leave.startDate ? `to ${formatDate(leave.endDate)}` : ''}
                                </div>
                                <div className="mt-0.5">
                                  {leave.isHalfDay || leave.daysCount === 0.5 ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                      0.5 Day (Half Day{leave.halfDaySession ? ` • ${leave.halfDaySession}` : ''})
                                    </span>
                                  ) : (
                                    <span className="text-[11px] font-bold text-emerald-800">
                                      {leave.daysCount} Day{leave.daysCount > 1 ? 's' : ''}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Reason */}
                              <td className="px-4 py-3 max-w-xs">
                                <p className="text-xs text-slate-700 leading-snug" title={leave.reason}>
                                  {leave.reason}
                                </p>
                                {leave.actionRemarks && (
                                  <div className="text-[10px] text-slate-500 italic mt-1 bg-slate-50 p-1.5 rounded border border-slate-100">
                                    <strong>Admin Note:</strong> {leave.actionRemarks} ({leave.actionedBy})
                                  </div>
                                )}
                              </td>

                              {/* Status */}
                              <td className="px-4 py-3">
                                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                  leave.status === 'Approved'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                    : leave.status === 'Rejected'
                                    ? 'bg-rose-50 text-rose-800 border-rose-300'
                                    : 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                                }`}>
                                  {leave.status === 'Approved' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                                  {leave.status === 'Rejected' && <XCircle className="w-3 h-3 text-rose-600" />}
                                  {leave.status === 'Pending Approval' && <AlertTriangle className="w-3 h-3 text-amber-600" />}
                                  <span>{leave.status}</span>
                                </span>
                              </td>

                              {/* Admin Action */}
                              <td className="px-4 py-3 text-right">
                                {isPending ? (
                                  leave.employeeId === currentUser?.id ? (
                                    <span className="text-[11px] text-amber-700 font-semibold italic">
                                      Own Request (Admin Review)
                                    </span>
                                  ) : (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setApprovingLeave(leave);
                                        setApproveRemarks('Approved');
                                      }}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-[11px] font-bold text-white shadow-xs transition flex items-center gap-1"
                                      title="Approve Leave Requisition"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>Approve</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRejectingLeave(leave);
                                        setRejectRemarks('');
                                      }}
                                      className="px-2 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-semibold transition flex items-center gap-1"
                                      title="Reject Leave Requisition"
                                    >
                                      <X className="w-3 h-3" />
                                      <span>Reject</span>
                                    </button>
                                  </div>
                                  )
                                ) : (
                                  <span className="text-[11px] text-slate-400 font-medium italic">
                                    Actioned ({leave.actionedAt ? formatDate(leave.actionedAt) : 'Done'})
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}


          {/* MY PERSONAL LEAVE APPLICATIONS TABLE (Hidden for Admin) */}
          {!isStrictAdmin && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className="p-2 rounded-lg bg-emerald-50 text-emerald-800">
                    <CalendarCheck className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-slate-900 font-corporate">
                      My Personal Leave Applications
                    </h3>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Search */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={myLeaveSearch}
                      onChange={(e) => setMyLeaveSearch(e.target.value)}
                      placeholder="Search reason, remarks, ID..."
                      className="bg-slate-50 border border-slate-300 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-burgundy-800 w-44 sm:w-48"
                    />
                  </div>

                  {/* Status Filter */}
                  <select
                    value={myLeaveStatusFilter}
                    onChange={(e) => setMyLeaveStatusFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-burgundy-800 cursor-pointer"
                  >
                    <option value="All">Status: All</option>
                    <option value="Pending Approval">Pending Approval</option>
                    <option value="Approved">Approved</option>
                    <option value="Rejected">Rejected</option>
                  </select>

                  {/* Leave Type Filter */}
                  <select
                    value={myLeaveTypeFilter}
                    onChange={(e) => setMyLeaveTypeFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-burgundy-800 cursor-pointer"
                  >
                    <option value="All">Type: All</option>
                    <option value="Casual Leave (CL)">Casual Leave (CL)</option>
                    <option value="Sick Leave (SL)">Sick Leave (SL)</option>
                    <option value="Earned Leave (EL)">Earned Leave (EL)</option>
                    <option value="Half-Day Leave">Half-Day Leave</option>
                  </select>

                  {/* Calendar Date Range Pickers (Defaults to Current Month) */}
                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 shadow-xs">
                    <Calendar className="w-3.5 h-3.5 text-burgundy-800 shrink-0" />
                    <span className="text-[11px] font-bold text-slate-600">From:</span>
                    <input
                      type="date"
                      value={leaveDateRangeStart}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLeaveDateRangeStart(val);
                        if (val && leaveDateRangeEnd && leaveDateRangeEnd < val) {
                          setLeaveDateRangeEnd(val);
                        }
                      }}
                      className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                    />
                    <span className="text-[11px] font-bold text-slate-600 ml-1">To:</span>
                    <input
                      type="date"
                      min={leaveDateRangeStart || undefined}
                      value={leaveDateRangeEnd}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLeaveDateRangeEnd(leaveDateRangeStart && val && val < leaveDateRangeStart ? leaveDateRangeStart : val);
                      }}
                      className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                    />
                  </div>

                  {(leaveDateRangeStart || leaveDateRangeEnd || myLeaveStatusFilter !== 'All' || myLeaveTypeFilter !== 'All' || myLeaveSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLeaveDateRangeStart('');
                        setLeaveDateRangeEnd('');
                        setMyLeaveStatusFilter('All');
                        setMyLeaveTypeFilter('All');
                        setMyLeaveSearch('');
                      }}
                      className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 border border-rose-700 rounded-xl shadow-sm transition cursor-pointer"
                      title="Reset filters"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 min-w-[700px]">
                    <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Sl.No</th>
                        <th className="px-4 py-3">Leave Type</th>
                        <th className="px-4 py-3">Dates & Days</th>
                        <th className="px-4 py-3">Reason</th>
                        <th className="px-4 py-3">Application Status</th>
                        <th className="px-4 py-3">Admin Response</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMyLeaves.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 italic">
                            No personal leave applications found for the selected period.
                          </td>
                        </tr>
                      ) : (
                        filteredMyLeaves.map((leave, idx) => (
                          <tr key={leave.id} className="hover:bg-[#FAF6EF]/60 transition">
                            <td className="px-4 py-3 font-mono">
                              <span className="font-bold text-slate-700 block">{idx + 1}</span>
                              <span className="text-[10px] text-slate-400 block font-normal">
                                Applied: {formatDate(leave.requestedAt)}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-bold text-slate-800">
                              {leave.leaveType}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-mono text-slate-900 font-semibold">
                                {formatDate(leave.startDate)} {leave.endDate !== leave.startDate ? `to ${formatDate(leave.endDate)}` : ''}
                              </div>
                              <div className="mt-0.5">
                                {leave.isHalfDay || leave.daysCount === 0.5 ? (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                    0.5 Day (Half Day{leave.halfDaySession ? ` • ${leave.halfDaySession}` : ''})
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-bold text-emerald-800">
                                    {leave.daysCount} Day{leave.daysCount > 1 ? 's' : ''}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-slate-700 max-w-xs">
                              {leave.reason}
                            </td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                leave.status === 'Approved'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : leave.status === 'Rejected'
                                  ? 'bg-rose-50 text-rose-800 border-rose-300'
                                  : 'bg-amber-50 text-amber-900 border-amber-300'
                              }`}>
                                {leave.status === 'Approved' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                                {leave.status === 'Rejected' && <XCircle className="w-3 h-3 text-rose-600" />}
                                {leave.status === 'Pending Approval' && <AlertTriangle className="w-3 h-3 text-amber-600" />}
                                <span>{leave.status}</span>
                              </span>
                            </td>
                            <td className="px-4 py-3 text-[11px] text-slate-600">
                              {leave.actionRemarks ? (
                                <div>
                                  <span className="font-semibold text-slate-800">"{leave.actionRemarks}"</span>
                                  <span className="text-[10px] text-slate-400 block">by {leave.actionedBy}</span>
                                </div>
                              ) : (
                                <span className="text-slate-400 italic">Waiting for Admin review</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
          </div>
          )}

          {/* SUB-TAB 2: ATTENDANCE REGULARIZATIONS */}
          {activeSubTab === 'regularizations' && (
            <div className="space-y-6">
              {/* Quick Metrics for Regularizations */}
              {isStrictAdmin ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Regularization Requests</span>
                    <span className="text-2xl font-black text-slate-900">{regularizations.length}</span>
                    <span className="text-[10px] text-slate-500 block mt-1 font-semibold">Across all employees</span>
                  </div>

                  <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-white via-amber-50/50 to-amber-100/30 p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-amber-900 block flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Pending Admin Approvals
                    </span>
                    <span className="text-2xl font-black text-amber-900">{pendingRegAdminCount}</span>
                    <span className="text-[10px] text-amber-800 font-semibold block mt-1">Action required by Admin</span>
                  </div>

                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-emerald-800 block">Approved & Marked Present</span>
                    <span className="text-2xl font-black text-emerald-900">
                      {regularizations.filter(r => r.status === 'Approved').length}
                    </span>
                    <span className="text-[10px] text-emerald-700 block mt-1 font-semibold">Regularized into attendance</span>
                  </div>

                  <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-rose-800 block">Rejected Requests</span>
                    <span className="text-2xl font-black text-rose-900">
                      {regularizations.filter(r => r.status === 'Rejected').length}
                    </span>
                    <span className="text-[10px] text-rose-700 block mt-1 font-semibold">Declined applications</span>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">My Regularization Requests</span>
                    <span className="text-2xl font-black text-slate-900">{myRegularizations.length}</span>
                    <span className="text-[10px] text-slate-500 block mt-1">Total requests recorded</span>
                  </div>

                  <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-amber-800 block">My Pending Requests</span>
                    <span className="text-2xl font-black text-amber-900">
                      {myRegularizations.filter(r => r.status === 'Pending Approval').length}
                    </span>
                    <span className="text-[10px] text-amber-700 block mt-1 font-semibold">Waiting for Admin review</span>
                  </div>

                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
                    <span className="text-[10px] uppercase font-bold text-emerald-800 block">Approved & Marked Present</span>
                    <span className="text-2xl font-black text-emerald-900">
                      {myRegularizations.filter(r => r.status === 'Approved').length}
                    </span>
                    <span className="text-[10px] text-emerald-700 block mt-1 font-semibold">Credited as Present</span>
                  </div>

                  {isAdmin ? (
                    <div className="rounded-2xl border-2 border-gold-300 bg-gradient-to-br from-white via-gold-50/30 to-[#FAF6EF] p-4 shadow-sm">
                      <span className="text-[10px] uppercase font-bold text-burgundy-900 block flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Admin Pending Action
                      </span>
                      <span className="text-2xl font-black text-burgundy-900">{pendingRegAdminCount}</span>
                      <span className="text-[10px] text-burgundy-800 font-semibold block mt-1">
                        Requests awaiting decision
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
                      <span className="text-[10px] uppercase font-bold text-rose-800 block">Rejected Requests</span>
                      <span className="text-2xl font-black text-rose-900">
                        {myRegularizations.filter(r => r.status === 'Rejected').length}
                      </span>
                      <span className="text-[10px] text-rose-700 block mt-1">Declined with feedback</span>
                    </div>
                  )}
                </div>
              )}

              {/* ADMIN REGULARIZATION CONSOLE */}
              {isAdmin && (
                <div className="rounded-2xl border-2 border-burgundy-900/30 bg-white p-5 shadow-sm space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-burgundy-900 text-gold-300">
                        <ShieldCheck className="w-5 h-5" />
                      </span>
                      <div>
                        <h3 className="text-base font-extrabold text-slate-900 font-corporate flex items-center gap-2">
                          <span>Admin Attendance Regularization Console</span>
                          {pendingRegAdminCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-100 text-amber-900 border border-amber-300 animate-pulse">
                              {pendingRegAdminCount} Action Required
                            </span>
                          )}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Review missed punch requests due to whole day power cut, field visit, or off-site duty. Approving immediately credits the user as Present.
                        </p>
                      </div>
                    </div>

                    {/* Status Filter Buttons & Reset */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {['All', 'Pending Approval', 'Approved', 'Rejected'].map(status => (
                          <button
                            key={status}
                            type="button"
                            onClick={() => setRegStatusFilter(status)}
                            className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                              regStatusFilter === status
                                ? status === 'Pending Approval'
                                  ? 'bg-amber-500 text-amber-950 font-black shadow-xs ring-2 ring-amber-400/40'
                                  : 'bg-burgundy-900 text-white shadow-xs'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {status}
                          </button>
                        ))}
                      </div>

                      {(regStatusFilter !== 'All' || regRoleFilter !== 'All' || !isRegCurrentMonthActive || Boolean(regSearchQuery.trim())) && (
                        <button
                          type="button"
                          onClick={() => {
                            setRegStatusFilter('All');
                            setRegRoleFilter('All');
                            setRegDateRangeStart(defaultMonthStart);
                            setRegDateRangeEnd(defaultMonthEnd);
                            setRegSearchQuery('');
                          }}
                          className="flex items-center gap-1 text-xs text-white font-bold px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 transition border border-rose-700 shadow-sm cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset Filters</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Role Filter Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                      <Filter className="w-3.5 h-3.5 text-slate-400" /> Filter by Role:
                    </span>
                    {['All', 'RM', 'Sales Manager', 'Ops', 'Manager'].map(role => (
                      <button
                        key={role}
                        type="button"
                        onClick={() => setRegRoleFilter(role)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 ${
                          regRoleFilter === role
                            ? 'bg-burgundy-900 text-white shadow-xs font-bold'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <span>{role}</span>
                      </button>
                    ))}
                  </div>

                  {/* Filter Toolbar: Search & Calendar Date Range */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs pt-1">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search regularizations by employee name, ID, reason, or date..."
                        value={regSearchQuery}
                        onChange={(e) => setRegSearchQuery(e.target.value)}
                        className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-8 pr-8 focus:outline-none focus:border-burgundy-800 bg-white"
                      />
                      {regSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setRegSearchQuery('')}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 shadow-xs">
                        <Calendar className="w-3.5 h-3.5 text-burgundy-800 shrink-0" />
                        <span className="text-[11px] font-bold text-slate-600">From:</span>
                        <input
                          type="date"
                          value={regDateRangeStart}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRegDateRangeStart(val);
                            if (val && regDateRangeEnd && regDateRangeEnd < val) {
                              setRegDateRangeEnd(val);
                            }
                          }}
                          className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                        />
                        <span className="text-[11px] font-bold text-slate-600 ml-1">To:</span>
                        <input
                          type="date"
                          min={regDateRangeStart || undefined}
                          value={regDateRangeEnd}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRegDateRangeEnd(regDateRangeStart && val && val < regDateRangeStart ? regDateRangeStart : val);
                          }}
                          className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-burgundy-800 cursor-pointer"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Regularizations Table */}
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 min-w-[850px]">
                        <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                          <tr>
                            <th className="px-4 py-3">Sl.No</th>
                            <th className="px-4 py-3">Missed Date</th>
                            <th className="px-4 py-3">Employee Details</th>
                            <th className="px-4 py-3">Reason &amp; Details</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Admin Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredAdminRegularizations.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-400 italic">
                                No attendance regularization requests found matching your filter criteria.
                              </td>
                            </tr>
                          ) : (
                            filteredAdminRegularizations.map((reg, idx) => {
                              const isPending = reg.status === 'Pending Approval';
                              return (
                                <tr key={reg.id} className="hover:bg-slate-50 transition">
                                  <td className="px-4 py-3 font-mono font-bold text-slate-700">
                                    {idx + 1}
                                  </td>
                                  <td className="px-4 py-3 font-mono font-bold text-slate-900 bg-amber-50/40">
                                    {reg.formattedDate || reg.missedDate}
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-bold text-slate-900">{reg.employeeName}</div>
                                    <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
                                      <span>{reg.employeeId}</span>
                                      <span>•</span>
                                      <span className="font-semibold text-slate-600">{reg.employeeRole}</span>
                                    </div>
                                  </td>
                                  <td className="px-4 py-3">
                                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                      {reg.reason === 'Power Cut / Office Blackout' ? (
                                        <Zap className="w-3.5 h-3.5 text-amber-600" />
                                      ) : (
                                        <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                                      )}
                                      <span>{reg.reason}</span>
                                    </div>
                                    {reg.remarks && (
                                      <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2" title={reg.remarks}>
                                        "{reg.remarks}"
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-4 py-3">
                                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                      reg.status === 'Approved'
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                        : reg.status === 'Rejected'
                                        ? 'bg-rose-50 text-rose-800 border-rose-300'
                                        : 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                                    }`}>
                                      {reg.status === 'Approved' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                                      {reg.status === 'Rejected' && <XCircle className="w-3 h-3 text-rose-600" />}
                                      {reg.status === 'Pending Approval' && <AlertTriangle className="w-3 h-3 text-amber-600" />}
                                      <span>{reg.status === 'Approved' ? 'Approved • Present' : reg.status}</span>
                                    </span>
                                  </td>
                                  <td className="px-4 py-3 text-right">
                                    {isPending ? (
                                      reg.employeeId === currentUser?.id ? (
                                        <span className="text-[11px] text-amber-700 font-semibold italic">
                                          Own Request (Admin Review)
                                        </span>
                                      ) : (
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setApprovingReg(reg);
                                            setApproveRegRemarks('Approved • Regularized present');
                                          }}
                                          className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-[11px] font-bold text-white shadow-xs transition flex items-center gap-1 cursor-pointer"
                                          title="Approve regularization and mark employee Present"
                                        >
                                          <Check className="w-3 h-3" />
                                          <span>Approve</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setRejectingReg(reg);
                                            setRejectRegRemarks('');
                                          }}
                                          className="px-2 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-semibold transition flex items-center gap-1 cursor-pointer"
                                          title="Reject regularization request"
                                        >
                                          <XCircle className="w-3 h-3" />
                                          <span>Reject</span>
                                        </button>
                                      </div>
                                      )
                                    ) : (
                                      <div className="flex items-center justify-end gap-2">
                                        {reg.actionedBy && (
                                          <span className="text-[10px] text-slate-400">
                                            By {reg.actionedBy}
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => setViewingReg(reg)}
                                          className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold transition inline-flex items-center gap-1 cursor-pointer"
                                          title="View regularization decision details & remarks"
                                        >
                                          <Eye className="w-3 h-3" />
                                          <span>View</span>
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* EMPLOYEE VIEW: MY SUBMITTED REGULARIZATIONS */}
              {!isStrictAdmin && (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <span className="p-2 rounded-lg bg-amber-50 text-amber-900">
                        <RotateCcw className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="text-base font-bold text-slate-900 font-corporate">
                          My Attendance Regularization Requests
                        </h3>
                        <p className="text-xs text-slate-500">
                          Showing regularizations for field visits, client inspections, power cuts, etc.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowRegularizeModal(true)}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-xs transition active:scale-98 cursor-pointer self-start sm:self-auto"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Regularize Missed Day</span>
                    </button>
                  </div>

                  {/* Filter Bar */}
                  <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={myRegSearch}
                        onChange={(e) => setMyRegSearch(e.target.value)}
                        placeholder="Search reason, date, remarks, ID..."
                        className="bg-white border border-slate-300 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-amber-600 w-52 sm:w-56"
                      />
                    </div>

                    <select
                      value={myRegStatusFilter}
                      onChange={(e) => setMyRegStatusFilter(e.target.value)}
                      className="bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:border-amber-600 cursor-pointer"
                    >
                      <option value="All">Status: All</option>
                      <option value="Pending Approval">Pending Approval</option>
                      <option value="Approved">Approved</option>
                      <option value="Rejected">Rejected</option>
                    </select>

                    <div className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 shadow-xs">
                      <Calendar className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span className="text-[11px] font-bold text-slate-600">From:</span>
                      <input
                        type="date"
                        value={regDateRangeStart}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRegDateRangeStart(val);
                          if (val && regDateRangeEnd && regDateRangeEnd < val) {
                            setRegDateRangeEnd(val);
                          }
                        }}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-amber-600 cursor-pointer"
                      />
                      <span className="text-[11px] font-bold text-slate-600 ml-1">To:</span>
                      <input
                        type="date"
                        min={regDateRangeStart || undefined}
                        value={regDateRangeEnd}
                        onChange={(e) => {
                          const val = e.target.value;
                          setRegDateRangeEnd(regDateRangeStart && val && val < regDateRangeStart ? regDateRangeStart : val);
                        }}
                        className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-800 font-mono focus:outline-none focus:border-amber-600 cursor-pointer"
                      />
                    </div>

                    {(!isRegCurrentMonthActive || myRegStatusFilter !== 'All' || myRegSearch) && (
                      <button
                        type="button"
                        onClick={() => {
                          setRegDateRangeStart(defaultMonthStart);
                          setRegDateRangeEnd(defaultMonthEnd);
                          setMyRegStatusFilter('All');
                          setMyRegSearch('');
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 border border-rose-700 rounded-xl shadow-sm transition cursor-pointer"
                        title="Reset filters"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>

                  {/* Table */}
                  <div className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-slate-700 min-w-[700px]">
                        <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                          <tr>
                            <th className="px-4 py-3">Sl.No</th>
                            <th className="px-4 py-3">Missed Date</th>
                            <th className="px-4 py-3">Reason &amp; Explanation</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3">Admin Response</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredMyRegularizations.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-400 italic">
                                No attendance regularization requests found. Click "+ Regularize Missed Day" to request regularizing a missed punch.
                              </td>
                            </tr>
                          ) : (
                            filteredMyRegularizations.map((reg, idx) => (
                              <tr key={reg.id} className="hover:bg-slate-50 transition">
                                <td className="px-4 py-3 font-mono font-bold text-slate-700">
                                  {idx + 1}
                                </td>
                                <td className="px-4 py-3 font-mono font-bold text-slate-900 bg-amber-50/40">
                                  {reg.formattedDate || reg.missedDate}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                    {reg.reason === 'Power Cut / Office Blackout' ? (
                                      <Zap className="w-3.5 h-3.5 text-amber-600" />
                                    ) : (
                                      <Briefcase className="w-3.5 h-3.5 text-blue-600" />
                                    )}
                                    <span>{reg.reason}</span>
                                  </div>
                                  {reg.remarks && (
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      "{reg.remarks}"
                                    </div>
                                  )}
                                </td>
                                <td className="px-4 py-3">
                                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                    reg.status === 'Approved'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                      : reg.status === 'Rejected'
                                      ? 'bg-rose-50 text-rose-800 border-rose-300'
                                      : 'bg-amber-100 text-amber-900 border-amber-300 animate-pulse'
                                  }`}>
                                    {reg.status === 'Approved' && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                                    {reg.status === 'Rejected' && <XCircle className="w-3 h-3 text-rose-600" />}
                                    {reg.status === 'Pending Approval' && <AlertTriangle className="w-3 h-3 text-amber-600" />}
                                    <span>{reg.status === 'Approved' ? 'Approved • Present' : reg.status}</span>
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-[11px] text-slate-600">
                                  {reg.actionRemarks ? (
                                    <div>
                                      <span className="font-semibold text-slate-800">"{reg.actionRemarks}"</span>
                                      <span className="text-[10px] text-slate-400 block">by {reg.actionedBy}</span>
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 italic">Waiting for Admin review</span>
                                  )}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL 1: REQUEST LEAVE APPLICATION                   */}
      {/* ==================================================== */}
      {!isStrictAdmin && showRequestModal && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-gold-300" />
                <h3 className="text-base font-bold text-white font-corporate">Request Leave Application</h3>
              </div>
              <button
                type="button"
                onClick={closeLeaveModal}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitLeaveRequest} className="p-6 space-y-5 text-xs">
              

              {/* Row 1: Leave Type & Leave Duration Mode (Full Day vs Half Day) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Leave Type */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Leave Type *
                  </label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 bg-white font-medium"
                  >
                    <option value="Casual Leave (CL)">Casual Leave (CL)</option>
                    <option value="Sick Leave (SL)">Sick Leave (SL)</option>
                    <option value="Earned / Privilege Leave (PL)">Earned / Privilege Leave (PL)</option>
                    <option value="Compensatory Off (Comp-Off)">Compensatory Off (Comp-Off)</option>
                    <option value="Emergency Personal Leave">Emergency Personal Leave</option>
                    <option value="Maternity / Paternity Leave">Maternity / Paternity Leave</option>
                  </select>
                </div>

                {/* Leave Duration Option: Full Day vs Half Day */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Leave Duration Option *
                  </label>
                  <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setIsHalfDay(false)}
                      className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        !isHalfDay
                          ? 'bg-white text-burgundy-900 shadow-sm border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>Full Day</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsHalfDay(true)}
                      className={`py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        isHalfDay
                          ? 'bg-white text-burgundy-900 shadow-sm border border-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>Half Day (0.5)</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 2: Dates Selection */}
              {!isHalfDay ? (
                /* Full Day: Start Date & End Date */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Start Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={tomorrowIso}
                      max={getMaxFutureDateISO(1)}
                      value={leaveStartDate}
                      onChange={(e) => setLeaveStartDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 cursor-pointer font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      End Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={leaveStartDate && leaveStartDate >= tomorrowIso ? leaveStartDate : tomorrowIso}
                      max={getMaxFutureDateISO(1)}
                      value={leaveEndDate}
                      onChange={(e) => setLeaveEndDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 cursor-pointer font-mono text-xs"
                    />
                  </div>
                </div>
              ) : (
                /* Half Day: Leave Date & Session (First Half / Second Half) */
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Leave Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={tomorrowIso}
                      max={getMaxFutureDateISO(1)}
                      value={leaveStartDate}
                      onChange={(e) => {
                        setLeaveStartDate(e.target.value);
                        setLeaveEndDate(e.target.value);
                      }}
                      className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 cursor-pointer font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                      Half Day Session *
                    </label>
                    <select
                      value={halfDaySession}
                      onChange={(e) => setHalfDaySession(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 bg-white font-medium text-xs"
                    >
                      <option value="First Half">First Half (Morning Session)</option>
                      <option value="Second Half">Second Half (Afternoon Session)</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Row 3: Automatically Calculated & Displayed Total Leave Days */}
              <div className="p-4 bg-gradient-to-r from-amber-50/60 via-[#FAF6EF] to-amber-50/40 rounded-xl border border-amber-200/80 flex items-center justify-between shadow-xs">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <CalendarCheck className="w-4 h-4 text-burgundy-800" />
                    <span>Total Leave Days *</span>
                  </span>
                  <span className="text-xs text-slate-600 mt-1 block">
                    {isHalfDay ? (
                      <span>Session: <strong className="text-burgundy-900">{halfDaySession}</strong> on <strong className="font-mono text-slate-900">{formatDate(leaveStartDate)}</strong></span>
                    ) : (
                      <span>Duration: <strong className="font-mono text-slate-900">{formatDate(leaveStartDate)}</strong> to <strong className="font-mono text-slate-900">{formatDate(leaveEndDate)}</strong> <span className="text-amber-800 font-semibold">• Sundays &amp; holidays excluded</span></span>
                    )}
                  </span>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 text-base font-extrabold font-mono text-burgundy-950 bg-white px-3.5 py-1.5 rounded-xl border border-amber-300 shadow-sm">
                    {leaveDaysCount === 0
                      ? zeroLeaveDaysLabel
                      : isHalfDay
                      ? '0.5 Day (Half Day)'
                      : `${leaveDaysCount} Day${leaveDaysCount > 1 ? 's' : ''}`}
                  </span>
                </div>
              </div>

              {/* Row 3: Reason */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Reason for Leave *
                </label>
                <textarea
                  required
                  rows={4}
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="Specify clear reason for leave requisition..."
                  className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeLeaveModal}
                  className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-burgundy-900 hover:bg-burgundy-950 text-white font-bold transition shadow-sm cursor-pointer"
                >
                  Submit Application
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL 2: ADMIN REJECT LEAVE REASON MODAL             */}
      {/* ==================================================== */}
      {rejectingLeave && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-rose-700 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-200" />
                <h3 className="text-base font-bold text-white">Decline Leave Requisition</h3>
              </div>
              <button
                type="button"
                onClick={() => setRejectingLeave(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 text-rose-900">
                <p className="font-semibold">
                  Declining leave request <strong>{rejectingLeave.id}</strong> submitted by <strong>{rejectingLeave.employeeName}</strong> ({rejectingLeave.daysCount} day(s)).
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Reason for Rejection *
                </label>
                <textarea
                  rows={3}
                  value={rejectRemarks}
                  onChange={(e) => setRejectRemarks(e.target.value)}
                  placeholder="Enter specific managerial reason for rejection (e.g. Critical deployment, insufficient coverage)..."
                  className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-rose-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectingLeave(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!rejectRemarks.trim()) {
                      showToast('Please provide a reason for rejecting this leave request.', 'error');
                      return;
                    }
                    rejectLeave(rejectingLeave.id, rejectRemarks.trim());
                    setRejectingLeave(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold transition shadow-sm"
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL 3: ADMIN APPROVE LEAVE CONFIRMATION MODAL      */}
      {/* ==================================================== */}
      {approvingLeave && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-700 to-teal-800 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-200" />
                <h3 className="text-base font-bold text-white font-corporate">Confirm Leave Approval</h3>
              </div>
              <button
                type="button"
                onClick={() => setApprovingLeave(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-950">
                <p className="text-sm font-extrabold text-emerald-900 flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-700" />
                  <span>Are you sure you want to approve this leave request?</span>
                </p>
                <div className="mt-2.5 pt-2 border-t border-emerald-200/60 text-xs space-y-1 text-slate-800">
                  <p><strong>Employee:</strong> {approvingLeave.employeeName} ({approvingLeave.employeeRole} • {approvingLeave.employeeId})</p>
                  <p><strong>Leave Type:</strong> {approvingLeave.leaveType} ({approvingLeave.daysCount} Day{approvingLeave.daysCount > 1 ? 's' : ''})</p>
                  <p><strong>Duration:</strong> {formatDate(approvingLeave.startDate)} {approvingLeave.endDate !== approvingLeave.startDate ? `to ${formatDate(approvingLeave.endDate)}` : ''}</p>
                  <p className="text-slate-600"><strong>Reason:</strong> "{approvingLeave.reason}"</p>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Approval Remarks (Optional)
                </label>
                <input
                  type="text"
                  value={approveRemarks}
                  onChange={(e) => setApproveRemarks(e.target.value)}
                  placeholder="e.g. Approved. Handover completed."
                  className="w-full rounded-xl border border-slate-300 p-2.5 text-xs focus:outline-none focus:border-emerald-700"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApprovingLeave(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    approveLeave(approvingLeave.id, approveRemarks || 'Approved');
                    setApprovingLeave(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold transition shadow-sm flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Yes, Approve Leave</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ==================================================== */}
      {/* MODAL: REQUEST ATTENDANCE REGULARIZATION              */}
      {/* ==================================================== */}
      {!isStrictAdmin && showRegularizeModal && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-amber-700 via-amber-800 to-amber-900 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-amber-200" />
                <div>
                  <h3 className="text-base font-bold text-white font-corporate">Request Attendance Regularization</h3>
                  <p className="text-[11px] text-amber-100/90">Missed in-punch due to power cut, whole day field visit, or off-site duty</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeRegularizeModal}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRegularization} className="p-6 space-y-4">
             
               

              {/* Form Grid: Missed Date & Reason for Missed Punch */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Missed Date */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Missed Date *
                  </label>
                  <input
                    type="date"
                    required
                    max={yesterdayIso}
                    value={regMissedDate}
                    onChange={(e) => setRegMissedDate(e.target.value)}
                    className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-amber-600 font-mono bg-white cursor-pointer"
                  />
                  {/* Dynamic validation hints under date */}
                  {isSelectedDateFuture && (
                    <p className="text-[11px] text-rose-600 font-bold mt-1 flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5" /> Future date cannot be regularized
                    </p>
                  )}
                  {isSelectedDateSunday && (
                    <p className="text-[11px] text-indigo-700 font-bold mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" /> Sunday is a weekly off. Punch not required.
                    </p>
                  )}
                  {selectedDateHoliday && (
                    <p className="text-[11px] text-amber-800 font-bold mt-1 flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5" /> Official Holiday: {selectedDateHoliday.name}
                    </p>
                  )}
                  {isSelectedDateAlreadyPunched && (
                    <p className="text-[11px] text-blue-700 font-bold mt-1 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Already marked Present on this date
                    </p>
                  )}
                  {existingRegForDate && (
                    <p className="text-[11px] text-amber-700 font-bold mt-1 flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" /> Request already {existingRegForDate.status}
                    </p>
                  )}
                </div>

                {/* Reason for Missed Punch */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Reason for Missed Punch *
                  </label>
                  <select
                    value={regReason}
                    onChange={(e) => setRegReason(e.target.value)}
                    className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-amber-600 bg-white cursor-pointer"
                  >
                    <option value="Whole Day Field Visit">Whole Day Field Visit</option>
                    <option value="Power Cut / Office Blackout">Power Cut / Office Blackout</option>
                    <option value="Client Site Inspection & Verification">Client Site Inspection & Verification</option>
                    <option value="Network / Internet Connection Outage">Network / Internet Connection Outage</option>
                    <option value="Official Travel / Off-site Duty">Official Travel / Off-site Duty</option>
                    <option value="Client Meeting at External Location">Client Meeting at External Location</option>
                    <option value="Biometric / Device Technical Error">Biometric / Device Technical Error</option>
                    <option value="Other Official Duty">Other Official Duty</option>
                    <option value="Other">Other</option>
                  </select>
                  {regReason === 'Other' && (
                    <input
                      type="text"
                      required
                      value={regCustomReason}
                      onChange={(e) => setRegCustomReason(e.target.value)}
                      placeholder="Enter custom reason..."
                      className="mt-2 w-full text-xs rounded-xl border border-amber-400 p-2.5 focus:outline-none focus:border-amber-600 bg-amber-50/40"
                    />
                  )}
                </div>
              </div>

              {/* Detailed Remarks / Explanation */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Detailed Remarks &amp; Work Done *
                </label>
                <textarea
                  required
                  rows={3}
                  value={regRemarks}
                  onChange={(e) => setRegRemarks(e.target.value)}
                  placeholder="Specify details (e.g., Client names visited in field, location of inspection, power cut duration at branch, etc.)..."
                  className="w-full text-xs rounded-xl border border-slate-300 p-3 focus:outline-none focus:border-amber-600 bg-white"
                />
              </div>

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={closeRegularizeModal}
                  className="px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold transition cursor-pointer text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSelectedDateFuture || isSelectedDateSunday || Boolean(selectedDateHoliday) || isSelectedDateAlreadyPunched || Boolean(existingRegForDate)}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-700 hover:to-amber-800 disabled:from-slate-400 disabled:to-slate-400 text-white font-bold transition cursor-pointer text-xs shadow-md disabled:cursor-not-allowed"
                >
                  Submit Regularization Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL: VIEW REGULARIZATION DECISION DETAILS          */}
      {/* ==================================================== */}
      {viewingReg && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className={`p-4 text-white flex items-center justify-between ${
              viewingReg.status === 'Approved'
                ? 'bg-gradient-to-r from-emerald-700 to-emerald-900'
                : 'bg-gradient-to-r from-rose-700 to-rose-900'
            }`}>
              <div className="flex items-center gap-2">
                <Eye className="w-5 h-5 text-white/90" />
                <h3 className="text-base font-bold text-white font-corporate">Regularization Details</h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingReg(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-bold text-sm text-slate-900">
                  {viewingReg.employeeName} ({viewingReg.employeeRole})
                </div>
                <div className="text-slate-600">
                  Employee ID: <strong className="font-mono">{viewingReg.employeeId}</strong>
                </div>
                <div className="text-slate-600">
                  Missed Date: <strong className="font-mono">{viewingReg.formattedDate || viewingReg.missedDate}</strong>
                </div>
                <div className="text-slate-600">
                  Reason: <strong>{viewingReg.reason}</strong>
                </div>
                {viewingReg.remarks && (
                  <div className="text-slate-500 italic pt-1">
                    Employee Note: "{viewingReg.remarks}"
                  </div>
                )}
              </div>

              <div className={`p-3 rounded-xl border space-y-1 ${
                viewingReg.status === 'Approved'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-rose-50 border-rose-200 text-rose-950'
              }`}>
                <div className="font-bold">
                  Status: {viewingReg.status === 'Approved' ? 'Approved • Marked Present' : viewingReg.status}
                </div>
                {viewingReg.actionedBy && (
                  <div>
                    Actioned By: <strong>{viewingReg.actionedBy}</strong>
                  </div>
                )}
                {(viewingReg.actionedAt || viewingReg.updatedAt) && (
                  <div>
                    Actioned On: <strong>{formatDateDDMMYYYY(viewingReg.actionedAt || viewingReg.updatedAt)}</strong>
                  </div>
                )}
                {(viewingReg.adminRemarks || viewingReg.decisionRemarks || viewingReg.rejectionReason) && (
                  <div className="pt-1">
                    Admin Remarks: <strong>{viewingReg.adminRemarks || viewingReg.decisionRemarks || viewingReg.rejectionReason}</strong>
                  </div>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setViewingReg(null)}
                  className="px-4 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL: ADMIN APPROVE REGULARIZATION                  */}
      {/* ==================================================== */}
      {approvingReg && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-700 to-emerald-900 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-200" />
                <h3 className="text-base font-bold text-white font-corporate">Approve Regularization</h3>
              </div>
              <button
                type="button"
                onClick={() => setApprovingReg(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
                <div className="font-bold text-sm text-emerald-900">
                  {approvingReg.employeeName} ({approvingReg.employeeRole})
                </div>
                <div>
                  Missed Date: <strong className="font-mono">{approvingReg.formattedDate || approvingReg.missedDate}</strong>
                </div>
                <div>
                  Reason: <strong>{approvingReg.reason}</strong>
                </div>
                {approvingReg.remarks && (
                  <div className="text-slate-600 italic">
                    "{approvingReg.remarks}"
                  </div>
                )}
              </div>

              <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-[11px]">
                ℹ️ Upon approval, this employee will immediately be marked as <strong>Present</strong> on {approvingReg.formattedDate || approvingReg.missedDate} in attendance history.
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Approval Remarks (Optional):
                </label>
                <input
                  type="text"
                  value={approveRegRemarks}
                  onChange={(e) => setApproveRegRemarks(e.target.value)}
                  placeholder="e.g., Verified field visit / power blackout"
                  className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-emerald-600 bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApprovingReg(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const trimmedRemarks = approveRegRemarks.trim();
                    approveRegularization(approvingReg.id, trimmedRemarks || null);
                    setApprovingReg(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold transition shadow-sm cursor-pointer"
                >
                  Approve &amp; Mark Present
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL: ADMIN REJECT REGULARIZATION                   */}
      {/* ==================================================== */}
      {rejectingReg && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-700 to-rose-900 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-200" />
                <h3 className="text-base font-bold text-white font-corporate">Reject Regularization</h3>
              </div>
              <button
                type="button"
                onClick={() => setRejectingReg(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 space-y-1">
                <div className="font-bold text-sm text-rose-900">
                  {rejectingReg.employeeName} ({rejectingReg.employeeRole})
                </div>
                <div>
                  Missed Date: <strong className="font-mono">{rejectingReg.formattedDate || rejectingReg.missedDate}</strong>
                </div>
                <div>
                  Reason: <strong>{rejectingReg.reason}</strong>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Reason for Rejection *
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectRegRemarks}
                  onChange={(e) => setRejectRegRemarks(e.target.value)}
                  placeholder="Specify why regularization cannot be granted..."
                  className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-rose-600 bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectingReg(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!rejectRegRemarks.trim()) {
                      showToast('Please state a rejection reason.', 'error');
                      return;
                    }
                    rejectRegularization(rejectingReg.id, rejectRegRemarks.trim());
                    setRejectingReg(null);
                  }}
                  className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold transition shadow-sm cursor-pointer"
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================== */}
      {/* MODAL 4: COMPANY HOLIDAY MANAGEMENT (Admin & Users) */}
      {/* ==================================================== */}
      {showHolidayModal && (
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-burgundy-900 via-burgundy-950 to-slate-900 p-4 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <Calendar className="w-5 h-5 text-gold-300" />
                <div>
                  <h3 className="text-base font-bold text-white font-corporate">
                    Company Holiday Calendar
                  </h3>
                  <p className="text-[11px] text-white/70">
                    Official holidays declared by Admin — visible and applicable to all company employees
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetHolidayForm();
                  setShowHolidayModal(false);
                }}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto overscroll-contain space-y-5 text-xs flex-1">
              {/* ADMIN DECLARE HOLIDAY SECTION */}
              {isAdmin && (
                <div className="rounded-2xl border-2 border-burgundy-200 bg-gradient-to-br from-[#FAF6EF]/60 via-white to-amber-50/40 p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-burgundy-900">
                      <Sparkles className="w-4 h-4 text-amber-600" />
                      <span className="font-bold text-xs uppercase tracking-wide">
                        Declare New Company Holiday (Admin Option)
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-500 font-semibold">
                      Broadcasts instantly to all employee dashboards
                    </span>
                  </div>
                  <form onSubmit={handleDeclareHoliday} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Holiday Title / Occasion *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Karthigai Deepam, Diwali..."
                        value={newHolidayName}
                        onChange={(e) => setNewHolidayName(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 bg-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Holiday Date *
                      </label>
                      <input
                        type="date"
                        required
                        min={todayIso}
                        max={getMaxFutureDateISO(2)}
                        value={newHolidayDate}
                        onChange={(e) => setNewHolidayDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 bg-white cursor-pointer font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Holiday Type *
                      </label>
                      <select
                        value={newHolidayType}
                        onChange={(e) => setNewHolidayType(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 bg-white cursor-pointer"
                      >
                        <option value="Festival Holiday">Festival Holiday</option>
                        <option value="National Holiday">National Holiday</option>
                        <option value="Company Declared Holiday">Company Declared Holiday</option>
                        <option value="Special / Emergency Off">Special / Emergency Off</option>
                        <option value="Other">Other</option>
                      </select>
                      {newHolidayType === 'Other' && (
                        <input
                          type="text"
                          required
                          placeholder="Enter custom holiday type..."
                          value={newHolidayCustomType}
                          onChange={(e) => setNewHolidayCustomType(e.target.value)}
                          className="mt-2 w-full rounded-xl border border-burgundy-300 p-2.5 text-xs focus:outline-none focus:border-burgundy-800 bg-white"
                        />
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Holiday Note / Description (Optional)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Full day office closure for all branches..."
                        value={newHolidayNotes}
                        onChange={(e) => setNewHolidayNotes(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800 bg-white"
                      />
                    </div>

                    <div className="flex items-end">
                      <button
                        type="submit"
                        className="w-full py-2.5 px-4 rounded-xl bg-burgundy-900 hover:bg-burgundy-950 text-white font-bold text-xs shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                      >
                        <Plus className="w-4 h-4 text-gold-300" />
                        <span>Publish Holiday</span>
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* HOLIDAYS LIST TABLE */}
              <div>
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <span className="font-bold text-slate-900 text-xs uppercase tracking-wide flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-burgundy-800" />
                    <span>Upcoming Declared Holidays ({upcomingHolidays.length})</span>
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Sundays are weekly holidays by default
                  </span>
                </div>

                <div className="mt-3 rounded-xl border border-slate-200 overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 min-w-[600px]">
                    <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Holiday Title</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Declared By</th>
                        {isAdmin && <th className="px-4 py-3 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {upcomingHolidays.length === 0 ? (
                        <tr>
                          <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-400 italic">
                            No upcoming holidays declared.
                          </td>
                        </tr>
                      ) : (
                        upcomingHolidays
                          .slice()
                          .sort((a, b) => a.date.localeCompare(b.date))
                          .map(h => {
                            const isCurrentMonth = h.date && h.date.startsWith(todayIso.slice(0, 7));
                            const isToday = h.date === todayIso;
                            return (
                              <tr key={h.id} className={`hover:bg-slate-50 transition ${isToday ? 'bg-amber-100/40' : isCurrentMonth ? 'bg-amber-50/30' : ''}`}>
                                <td className="px-4 py-3 font-mono font-bold text-slate-900">
                                  {formatDate(h.date)}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                                    <span>{h.name}</span>
                                    {isToday && (
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-500 text-white uppercase animate-pulse">
                                        Today
                                      </span>
                                    )}
                                  </div>
                                  {h.notes && <div className="text-[10px] text-slate-500 mt-0.5">{h.notes}</div>}
                                </td>
                                <td className="px-4 py-3">
                                  <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    {h.type}
                                  </span>
                                </td>
                                <td className="px-4 py-3">
                                  {isCurrentMonth ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                      This Month
                                    </span>
                                  ) : h.date < todayIso ? (
                                    <span className="text-[10px] text-slate-400 font-semibold">Passed</span>
                                  ) : (
                                    <span className="text-[10px] text-blue-700 font-semibold">Upcoming</span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-[11px] text-slate-500">
                                  {h.declaredBy || 'Admin'}
                                </td>
                                {isAdmin && (
                                  <td className="px-4 py-3 text-right">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteHoliday(h)}
                                      className="p-1 text-slate-400 hover:text-rose-600 transition rounded hover:bg-rose-50 cursor-pointer"
                                      title="Remove Holiday"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

           
           
          </div>
        </div>
      )}

      {/* Confirm Holiday Delete Modal */}
      {confirmDeleteHoliday && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in"
          onClick={() => setConfirmDeleteHoliday(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-rose-900 to-rose-800 px-5 py-3.5 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Confirm Holiday Delete</h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteHoliday(null)}
                className="text-white/75 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                Are you sure you want to delete{' '}
                <span className="font-bold text-slate-900">{confirmDeleteHoliday.name}</span>{' '}
                ({formatDate(confirmDeleteHoliday.date)})?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteHoliday(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteHoliday(confirmDeleteHoliday.id);
                    setConfirmDeleteHoliday(null);
                  }}
                  className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-sm cursor-pointer"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
