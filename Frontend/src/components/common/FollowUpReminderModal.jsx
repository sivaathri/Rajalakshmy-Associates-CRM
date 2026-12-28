import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../context/AuthContext';
import { useCRM } from '../../context/CRMContext';
import {
  CalendarCheck,
  Clock,
  CheckCircle2,
  PhoneMissed,
  XCircle,
  CalendarClock,
  MapPin,
  X,
  AlertTriangle,
  ArrowRight,
  LogIn,
  ShieldCheck,
  Building2,
  FileCheck,
  IndianRupee
} from 'lucide-react';
import {
  formatDate,
  formatDateDDMMYYYY,
  formatMobileNumber,
  formatCurrency,
  isHolidayDate,
  getISTDateISO,
  getISTDateDDMMYYYY,
  isISTSunday,
  isValidInterestRate,
  getNextISTMidnightMs,
  formatISTTime
} from '../../utils/formatters';

const MANDATORY_ROLES = ['RM', 'Sales Manager'];
const LOGIN_FOLLOWUP_ROLES = ['RM', 'Sales Manager'];

export const FollowUpReminderModal = () => {
  const { showFollowUpModal, setShowFollowUpModal, currentUser, showToast, loginSessionNonce } = useAuth();
  const {
    customers,
    bankLogins = [],
    logCall,
    updateCustomer,
    addLoginUpdate,
    disburseLogin,
    rejectLogin,
    attendance = [],
    holidays = [],
    punchIn,
    isInitialLoadDone,
    isAttendanceLoaded
  } = useCRM();

  // Per-contact selected outcome state
  const [selectedOutcomes, setSelectedOutcomes] = useState({});
  const [remarksMap, setRemarksMap] = useState({});
  const [rescheduleDates, setRescheduleDates] = useState({});
  // Track follow-ups responded in the current login session (handles rescheduling via "4. Reminder")
  const [respondedIds, setRespondedIds] = useState([]);

  // Per-bank-login 2-day routine follow-up action state (for RM and Sales Manager)
  const [respondedLoginIds, setRespondedLoginIds] = useState([]);
  const [selectedLoginActions, setSelectedLoginActions] = useState({}); // { [loginId]: 'update' | 'disburse' | 'reject' }
  const [loginForms, setLoginForms] = useState({});

  // Live clock + exact IST midnight (12:00 AM IST / 24h cycle) trigger
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const msUntilISTMidnight = Math.max(1000, getNextISTMidnightMs(nowMs) - Date.now() + 250);
    const midnightTimer = setTimeout(() => {
      setNowMs(Date.now());
    }, msUntilISTMidnight);
    return () => clearTimeout(midnightTimer);
  }, [nowMs]);

  // Reset per-login session state whenever user changes or re-logs in
  useEffect(() => {
    setRespondedIds([]);
    setSelectedOutcomes({});
    setRemarksMap({});
    setRescheduleDates({});
    setRespondedLoginIds([]);
    setSelectedLoginActions({});
    setLoginForms({});
    setNowMs(Date.now());
  }, [currentUser?.id, loginSessionNonce]);

  const isMandatoryFollowUpRole = Boolean(currentUser && MANDATORY_ROLES.includes(currentUser.role));
  const isLoginFollowUpRole = Boolean(currentUser && LOGIN_FOLLOWUP_ROLES.includes(currentUser.role));
  const todayIsoStr = getISTDateISO(nowMs);

  // Filter pending telecalling follow-up reminders scoped to current user (excluded for Ops who do not have /telecalling access)
  const myReminders = useMemo(() => {
    if (!currentUser) return [];
    const roleLower = String(currentUser.role || '').toLowerCase().trim();
    if (roleLower === 'ops' || roleLower === 'operations' || roleLower === 'admin') return [];
    return (customers || []).filter(c => {
      if (c.callingStatus !== 'Reminder') return false;
      if (respondedIds.includes(c.id)) return false;
      const remDateStr = c.reminderDate ? String(c.reminderDate).slice(0, 10) : '';
      if (remDateStr && /^\d{4}-\d{2}-\d{2}$/.test(remDateStr) && remDateStr > todayIsoStr) {
        return false;
      }

      if (roleLower === 'rm') {
        return c.assignedTo === currentUser.id || c.actionedBy === currentUser.id;
      }
      if (roleLower === 'sales manager') {
        return c.actionedBy === currentUser.id;
      }
      return c.assignedTo === currentUser.id || c.actionedBy === currentUser.id;
    });
  }, [customers, currentUser, respondedIds, todayIsoStr]);

  // Filter 2-day due Bank Login customer follow-ups for RM & Sales Manager roles
  const myDueBankLogins = useMemo(() => {
    if (!currentUser || !isLoginFollowUpRole) return [];
    const myNameLower = (currentUser.name || '').trim().toLowerCase();

    return (bankLogins || []).filter(b => {
      if (b.status !== 'In Progress') return false;
      if (respondedLoginIds.includes(b.id)) return false;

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
      if (!matchId && !matchName) return false;

      const toIso = (val) => {
        if (!val) return '';
        const s = String(val).trim();
        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
        const dmy = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
        if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
        const parsed = new Date(s);
        return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
      };

      const nextIso = toIso(b.nextFollowUpDate);
      if (!nextIso) {
        const refDate = b.lastUpdateDate || b.loginDate || b.createdAt;
        const refIso = toIso(refDate);
        if (!refIso) return true;
        const diffMs = new Date(todayIsoStr) - new Date(refIso);
        return diffMs / (1000 * 60 * 60 * 24) >= 2;
      }
      return nextIso <= todayIsoStr;
    });
  }, [bankLogins, currentUser, isLoginFollowUpRole, respondedLoginIds, todayIsoStr]);

  const isAdmin = Boolean(
    currentUser &&
      (String(currentUser.role || '').toLowerCase().trim() === 'admin' ||
        String(currentUser.role || '').toLowerCase().includes('admin') ||
        String(currentUser.id || '').toLowerCase() === 'admin')
  );

  // Determine Daily Punch-In status strictly in IST (Asia/Kolkata) — Admin, IST Sunday & Holidays exempted
  const punchStatus = useMemo(() => {
    if (!currentUser || isAdmin || isISTSunday(nowMs) || isHolidayDate(todayIsoStr, holidays)) {
      return { isPunchDue: false, lastPunch: null };
    }

    // Wait until attendance data has been hydrated from MySQL before checking punch status
    if (!isInitialLoadDone || !isAttendanceLoaded) {
      return { isPunchDue: false, lastPunch: null };
    }

    const todayFormatted = getISTDateDDMMYYYY(nowMs);
    const myEmpId = currentUser.id || currentUser.employeeId;
    const myRecords = (attendance || []).filter(
      a => a && (a.employeeId === myEmpId || a.employeeId === currentUser.id)
    );
    const todayPunch = myRecords.find(
      a => formatDateDDMMYYYY(a.date) === todayFormatted
    );
    const latestPunch = todayPunch || myRecords[0] || null;

    if (todayPunch) {
      return {
        isPunchDue: false,
        lastPunch: latestPunch
      };
    }

    return {
      isPunchDue: true,
      lastPunch: latestPunch
    };
  }, [attendance, holidays, currentUser, nowMs, todayIsoStr, isAdmin, isInitialLoadDone, isAttendanceLoaded]);

  const totalPendingFollowUps = myReminders.length + myDueBankLogins.length;
  const isPunchDueForUser = Boolean(currentUser && !isAdmin && punchStatus.isPunchDue);
  const hasMandatoryFollowUps = isMandatoryFollowUpRole && totalPendingFollowUps > 0;
  const hasVisibleFollowUps = totalPendingFollowUps > 0 && (isMandatoryFollowUpRole || showFollowUpModal);

  // Mandatory modal behavior:
  // 1) For RM / Sales Manager / Ops: if due follow-ups or 2-day bank login reminders exist -> complete all follow-ups first (no Close button)
  // 2) For other roles (except Admin): every IST day, without Punch In -> cannot close popup or start work until Punch In is completed
  // 3) Admin role is completely exempted from mandatory punch in and reminder popup
  const shouldForceOpen = Boolean(currentUser && !isAdmin && (isPunchDueForUser || hasMandatoryFollowUps));
  const shouldOpen = shouldForceOpen || (showFollowUpModal && totalPendingFollowUps > 0);

  if (!currentUser || isAdmin || !isInitialLoadDone || !shouldOpen) return null;

  // Step mode: for RM/Sales Manager/Ops follow-ups come first; for other roles show follow-ups only if manually opened, otherwise mandatory Punch In
  const currentStep = hasMandatoryFollowUps || (showFollowUpModal && hasVisibleFollowUps && !isPunchDueForUser)
    ? 'followups'
    : 'punchin';
  const canClosePopup = currentStep === 'punchin'
    ? !isPunchDueForUser
    : (!hasMandatoryFollowUps && !isPunchDueForUser);

  const handleSelectOutcome = (customerId, outcome) => {
    setSelectedOutcomes(prev => ({ ...prev, [customerId]: outcome }));
    const customer = customers.find(c => c.id === customerId);
    if (outcome === 'Reminder') {
      const existing = customer?.reminderDate ? String(customer.reminderDate).slice(0, 10) : '';
      const defaultDate = existing && existing >= todayIsoStr ? existing : todayIsoStr;
      setRescheduleDates(prev => ({ ...prev, [customerId]: defaultDate }));
    }
  };

  const handleCancelOutcome = (customerId) => {
    setSelectedOutcomes(prev => {
      const copy = { ...prev };
      delete copy[customerId];
      return copy;
    });
  };

  const [savingCallId, setSavingCallId] = useState(null);
  const [savingLoginId, setSavingLoginId] = useState(null);
  const [isPunchingIn, setIsPunchingIn] = useState(false);

  const handleSaveDisposition = async (customerId) => {
    if (savingCallId === customerId) return;
    const outcome = selectedOutcomes[customerId];
    if (!outcome) return;

    const customer = customers.find(c => c.id === customerId);
    if (!customer) return;

    const cName = customer?.name || 'Customer';

    setSavingCallId(customerId);
    try {
      if (outcome === 'Reminder') {
        const remDate = rescheduleDates[customerId] || '';
        if (!remDate) {
          showToast('Please select a Follow-up Date for Reminder', 'error');
          return;
        }
        if (remDate < todayIsoStr) {
          showToast('Past dates are not allowed for Follow-up Date.', 'error');
          return;
        }
        const remNote = remarksMap[customerId]?.trim() || customer.reminderRemark || 'Rescheduled follow-up call';

        const ok = await logCall({
          customerId,
          outcome: 'Reminder',
          duration: 'Manual Call',
          remarks: remNote,
          reminderDate: remDate,
          silent: true
        });
        if (!ok) {
          showToast('Failed to save follow-up reminder. Please try again.', 'error');
          return;
        }

        showToast(`Follow-up rescheduled for ${cName} to ${formatDate(remDate)}`, 'info');
      } else {
        const plannedVisitDate = outcome === 'Field Visit' ? (rescheduleDates[customerId] || '') : '';
        if (outcome === 'Field Visit' && plannedVisitDate && plannedVisitDate < todayIsoStr) {
          showToast('Past dates are not allowed for Planned Visit Date.', 'error');
          return;
        }
        const defaultNotes = {
          'OK': 'Interested / Converted - Customer confirmed interest in advisory services',
          'Not Attend': 'Not Attend - Ringing / Busy / Switched Off',
          'No Need': 'No Need - Not Interested / DND requested',
          'Field Visit': 'Field Visit - Customer requested direct / in-person meeting or site inspection'
        };
        const note = remarksMap[customerId]?.trim() || defaultNotes[outcome] || `Outcome: ${outcome}`;

        const ok = await logCall({
          customerId,
          outcome,
          duration: 'Manual Call',
          remarks: note,
          reminderDate: plannedVisitDate,
          silent: true
        });
        if (!ok) {
          showToast('Failed to save follow-up outcome. Please try again.', 'error');
          return;
        }

        showToast(`Follow-up saved: ${cName} marked as ${outcome}`, 'success');
      }

      // Mark responded in current login flow so next step (Punch In) unlocks once all are answered
      const updatedResponded = [...respondedIds, customerId];
      setRespondedIds(updatedResponded);
      handleCancelOutcome(customerId);

      // If that was the last follow-up and Punch In is already satisfied (< 24h), auto-close smoothly
      const remainingRemindersCount = myReminders.filter(r => r.id !== customerId).length;
      if (remainingRemindersCount + myDueBankLogins.length === 0 && !isPunchDueForUser) {
        setShowFollowUpModal(false);
      }
    } finally {
      setSavingCallId(null);
    }
  };

  // Bank Login 2-Day Reminder Action Handlers (for RM and Sales Manager)
  const handleSelectLoginAction = (login, actionType) => {
    setSelectedLoginActions(prev => ({ ...prev, [login.id]: actionType }));
    setLoginForms(prev => ({
      ...prev,
      [login.id]: prev[login.id] || {
        updateNote: '',
        bankName: login.bankName || '',
        loanAmount: login.loanAmount || '',
        loanType: login.loanType || 'Personal Loan',
        interestRate: login.interestRate || '',
        disbursementDate: todayIsoStr,
        disburseRemarks: '',
        rejectionRemarks: ''
      }
    }));
  };

  const handleCancelLoginAction = (loginId) => {
    setSelectedLoginActions(prev => {
      const copy = { ...prev };
      delete copy[loginId];
      return copy;
    });
  };

  const updateLoginFormField = (loginId, field, value) => {
    setLoginForms(prev => ({
      ...prev,
      [loginId]: {
        ...(prev[loginId] || {}),
        [field]: value
      }
    }));
  };

  const handleSaveLoginAction = async (login) => {
    if (savingLoginId === login.id) return;
    const actionType = selectedLoginActions[login.id];
    const form = loginForms[login.id] || {};
    if (!actionType) return;

    setSavingLoginId(login.id);
    try {
      let ok = false;
      if (actionType === 'update') {
        if (!form.updateNote?.trim()) {
          showToast("Please enter today's update / bank progress note", 'error');
          return;
        }
        ok = Boolean(await addLoginUpdate(login.id, form.updateNote.trim()));
      } else if (actionType === 'disburse') {
        const cleanAmt = String(form.loanAmount || '').replace(/,/g, '').trim();
        const numericAmt = Number(cleanAmt);
        if (!form.bankName?.trim() || !cleanAmt || !form.loanType?.trim()) {
          showToast('Please enter Bank Name, Disbursed Amount, and Loan Type', 'error');
          return;
        }
        if (!/^\d+$/.test(cleanAmt) || !Number.isFinite(numericAmt) || numericAmt <= 0 || cleanAmt.length > 10) {
          showToast('Please enter a valid positive Disbursed Amount (numbers only, max 10 digits)', 'error');
          return;
        }
        if (form.interestRate?.trim() && !isValidInterestRate(form.interestRate.trim())) {
          showToast('Please enter a valid Rate of Interest (e.g. 9.25% p.a.)', 'error');
          return;
        }
        const disbDate = form.disbursementDate || todayIsoStr;
        if (disbDate > todayIsoStr) {
          showToast('Disbursement Date cannot be in the future.', 'error');
          return;
        }
        ok = Boolean(await disburseLogin(login.id, {
          bankName: form.bankName.trim(),
          loanAmount: cleanAmt,
          loanType: form.loanType.trim(),
          interestRate: (form.interestRate || '').trim(),
          disbursementDate: disbDate,
          remarks: (form.disburseRemarks || '').trim()
        }));
      } else if (actionType === 'reject') {
        if (!form.rejectionRemarks?.trim()) {
          showToast('Please enter rejection remarks / reason', 'error');
          return;
        }
        ok = Boolean(await rejectLogin(login.id, {
          remarks: form.rejectionRemarks.trim()
        }));
      }

      if (!ok) return;

      setRespondedLoginIds(prev => [...prev, login.id]);
      handleCancelLoginAction(login.id);

      const remainingLoginCount = myDueBankLogins.filter(b => b.id !== login.id).length;
      if (myReminders.length + remainingLoginCount === 0 && !isPunchDueForUser) {
        setShowFollowUpModal(false);
      }
    } finally {
      setSavingLoginId(null);
    }
  };

  const handleMandatoryPunchIn = async () => {
    if (isPunchingIn) return;
    setIsPunchingIn(true);
    try {
      const res = await punchIn();
      if (res?.success || res?.alreadyPunched) {
        setNowMs(Date.now());
        setShowFollowUpModal(false);
      }
    } finally {
      setIsPunchingIn(false);
    }
  };

  const todayDisplay = getISTDateDDMMYYYY(nowMs);
  const liveClockStr = formatISTTime(nowMs, false);

  return createPortal(
    <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/70 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
      <div className="relative my-auto w-full max-w-3xl rounded-2xl bg-white shadow-2xl border border-gold-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-burgundy-900 via-burgundy-800 to-burgundy-950 px-4 sm:px-6 py-3 sm:py-4 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold-400 text-burgundy-950 shadow-md">
              {currentStep === 'followups' ? (
                <CalendarCheck className="w-6 h-6" />
              ) : (
                <Clock className="w-6 h-6" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-bold">
                {currentStep === 'followups'
                  ? 'Action Required: Pending Follow-ups'
                  : 'Daily Attendance: Punch In Required'}
              </h2>
              <p className="text-xs text-gold-200">
                Logged in as <span className="font-semibold text-white">{currentUser?.name}</span> ({currentUser?.role})
              </p>
            </div>
          </div>

          {canClosePopup && (
            <button
              onClick={() => setShowFollowUpModal(false)}
              className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* STEP 1: MANDATORY FOLLOW-UPS */}
        {currentStep === 'followups' ? (
          <>
            <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 bg-amber-50 px-3 py-1.5 rounded-lg border border-amber-200 flex-wrap">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    Respond to all <strong>{totalPendingFollowUps}</strong> pending follow-up(s) to continue
                    {isPunchDueForUser ? ' to Daily Punch In.' : '.'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {myDueBankLogins.length > 0 && (
                    <span className="text-[11px] font-bold text-burgundy-900 bg-burgundy-50 border border-burgundy-200 px-2.5 py-1 rounded-lg">
                      Login 2-Day Due ({myDueBankLogins.length})
                    </span>
                  )}
                  {myReminders.length > 0 && (
                    <span className="text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                      Call Reminders ({myReminders.length})
                    </span>
                  )}
                </div>
              </div>

              {/* 2-Day Bank Login Customer Follow-ups (for RM & Sales Manager) */}
              {myDueBankLogins.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-burgundy-900">
                    <Building2 className="w-4 h-4 text-burgundy-700" />
                    <span>2-Day Login Customer Follow-ups ({myDueBankLogins.length})</span>
                  </div>

                  {myDueBankLogins.map(b => {
                    const activeLoginAction = selectedLoginActions[b.id];
                    const form = loginForms[b.id] || {};
                    const lastUpdate = b.updates?.[0];
                    const displayAmount = b.loanAmount
                      ? (typeof b.loanAmount === 'number'
                          ? formatCurrency(b.loanAmount)
                          : /^\d+(\.\d+)?$/.test(String(b.loanAmount).replace(/,/g, '').trim())
                          ? formatCurrency(Number(String(b.loanAmount).replace(/,/g, '').trim()))
                          : String(b.loanAmount).startsWith('₹')
                          ? b.loanAmount
                          : `₹ ${b.loanAmount}`)
                      : '-';

                    return (
                      <div
                        key={`login-${b.id}`}
                        className="rounded-2xl border-2 border-burgundy-200 bg-gradient-to-br from-burgundy-50/40 via-white to-amber-50/40 p-4 transition hover:border-burgundy-400 hover:shadow-md space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-[10px] font-extrabold uppercase bg-burgundy-900 text-gold-300 px-2 py-0.5 rounded-full">
                                Bank Login
                              </span>
                              <span className="text-sm font-bold text-burgundy-950">{b.customerName}</span>
                              {b.customerId && (
                                <span className="text-[10px] font-mono font-bold text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded">
                                  {b.customerId}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 mt-1 flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-slate-800 font-mono">{formatMobileNumber(b.mobile)}</span>
                              <span>•</span>
                              <span className="font-bold text-burgundy-900">{b.bankName}</span>
                              <span>•</span>
                              <span>{b.loanType || 'Loan'} ({displayAmount})</span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg self-start sm:self-center">
                            <Clock className="w-3.5 h-3.5 text-rose-600" />
                            <span>
                              2-Day Due: {b.nextFollowUpDate ? formatDate(b.nextFollowUpDate) : 'Immediate'}
                            </span>
                          </div>
                        </div>

                        {lastUpdate && (
                          <div className="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200 italic">
                            <span className="not-italic font-bold text-slate-500 mr-1">
                              Last ({formatDate(lastUpdate.date)}):
                            </span>
                            "{lastUpdate.note}"
                          </div>
                        )}

                        {/* Login Action Selection Buttons */}
                        <div className="pt-2 border-t border-slate-200/70 space-y-2">
                          <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                            <span>Take Action on Login File (Any One):</span>
                            {activeLoginAction && (
                              <span className="text-[10px] text-burgundy-900 font-bold bg-burgundy-50 px-2 py-0.5 rounded border border-burgundy-200 uppercase">
                                Selected: {activeLoginAction === 'update' ? '2-Day Update' : activeLoginAction}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => handleSelectLoginAction(b, 'update')}
                              className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                                activeLoginAction === 'update'
                                  ? 'border-amber-600 bg-amber-50 text-amber-950 font-bold ring-2 ring-amber-500/20 shadow-sm'
                                  : 'border-slate-200 bg-white hover:border-amber-300 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <CalendarClock className={`w-4 h-4 mb-1 ${activeLoginAction === 'update' ? 'text-amber-600' : 'text-slate-400'}`} />
                              <span className="text-xs font-bold">1. 2-Day Update</span>
                              <span className="text-[10px] text-slate-500">Add progress &amp; +2d reminder</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSelectLoginAction(b, 'disburse')}
                              className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                                activeLoginAction === 'disburse'
                                  ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold ring-2 ring-emerald-500/20 shadow-sm'
                                  : 'border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <CheckCircle2 className={`w-4 h-4 mb-1 ${activeLoginAction === 'disburse' ? 'text-emerald-600' : 'text-slate-400'}`} />
                              <span className="text-xs font-bold">2. Disbursed</span>
                              <span className="text-[10px] text-slate-500">Loan sanctioned / closed</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSelectLoginAction(b, 'reject')}
                              className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                                activeLoginAction === 'reject'
                                  ? 'border-rose-600 bg-rose-50 text-rose-950 font-bold ring-2 ring-rose-500/20 shadow-sm'
                                  : 'border-slate-200 bg-white hover:border-rose-300 hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <XCircle className={`w-4 h-4 mb-1 ${activeLoginAction === 'reject' ? 'text-rose-600' : 'text-slate-400'}`} />
                              <span className="text-xs font-bold">3. Rejected</span>
                              <span className="text-[10px] text-slate-500">File declined by bank</span>
                            </button>
                          </div>

                          {activeLoginAction && (
                            <div className="mt-3 p-3 bg-white rounded-xl border border-slate-200 shadow-sm space-y-2.5 animate-fade-in">
                              {activeLoginAction === 'update' && (
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    Today's Bank Update / Progress Note <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="e.g. Credit verification completed, sanction expected in 2 days"
                                    value={form.updateNote || ''}
                                    onChange={(e) => updateLoginFormField(b.id, 'updateNote', e.target.value)}
                                    className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                              )}

                              {activeLoginAction === 'disburse' && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Bank Name <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                      type="text"
                                      value={form.bankName || ''}
                                      onChange={(e) => updateLoginFormField(b.id, 'bankName', e.target.value)}
                                      className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Disbursed Amount (₹) <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      maxLength={10}
                                      value={form.loanAmount || ''}
                                      onChange={(e) => updateLoginFormField(b.id, 'loanAmount', e.target.value.replace(/\D/g, '').slice(0, 10))}
                                      className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Loan Type <span className="text-rose-500">*</span>
                                    </label>
                                    <input
                                      type="text"
                                      value={form.loanType || ''}
                                      onChange={(e) => updateLoginFormField(b.id, 'loanType', e.target.value)}
                                      className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Rate of Interest (%)
                                    </label>
                                    <input
                                      type="text"
                                      placeholder="e.g. 9.25% p.a."
                                      value={form.interestRate || ''}
                                      onChange={(e) => updateLoginFormField(b.id, 'interestRate', e.target.value)}
                                      className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Disbursement Date
                                    </label>
                                    <input
                                      type="date"
                                      max={todayIsoStr}
                                      value={form.disbursementDate || todayIsoStr}
                                      onChange={(e) => updateLoginFormField(b.id, 'disbursementDate', e.target.value)}
                                      className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                    />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                      Remarks (Optional)
                                    </label>
                                    <input
                                      type="text"
                                      placeholder="e.g. Sanctioned and disbursed to customer account"
                                      value={form.disburseRemarks || ''}
                                      onChange={(e) => updateLoginFormField(b.id, 'disburseRemarks', e.target.value)}
                                      className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                    />
                                  </div>
                                </div>
                              )}

                              {activeLoginAction === 'reject' && (
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    Rejection Reason / Remarks <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="e.g. Low CIBIL score / insufficient ITR eligibility"
                                    value={form.rejectionRemarks || ''}
                                    onChange={(e) => updateLoginFormField(b.id, 'rejectionRemarks', e.target.value)}
                                    className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                              )}

                              <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                                <button
                                  type="button"
                                  onClick={() => handleCancelLoginAction(b.id)}
                                  className="px-3 py-1 text-xs text-slate-500 hover:text-slate-800 font-semibold"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={savingLoginId === b.id}
                                  onClick={() => handleSaveLoginAction(b)}
                                  className={`px-4 py-1.5 text-xs font-bold text-white rounded-lg shadow-sm transition disabled:opacity-60 disabled:cursor-not-allowed ${
                                    activeLoginAction === 'disburse'
                                      ? 'bg-emerald-700 hover:bg-emerald-800'
                                      : activeLoginAction === 'reject'
                                      ? 'bg-rose-700 hover:bg-rose-800'
                                      : 'bg-amber-700 hover:bg-amber-800'
                                  }`}
                                >
                                  {activeLoginAction === 'update'
                                    ? 'Save 2-Day Update'
                                    : activeLoginAction === 'disburse'
                                    ? 'Confirm Disbursed'
                                    : 'Confirm Rejected'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {myReminders.length > 0 && (
                <div className="space-y-4">
                  {myDueBankLogins.length > 0 && (
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-amber-900 pt-2">
                      <CalendarCheck className="w-4 h-4 text-amber-700" />
                      <span>Telecalling Follow-up Reminders ({myReminders.length})</span>
                    </div>
                  )}
                {myReminders.map(c => {
                  const activeOutcome = selectedOutcomes[c.id];

                  return (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-slate-200 bg-[#FAF6EF]/60 p-4 transition hover:border-gold-300 hover:shadow-md space-y-3"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-burgundy-900">{c.name}</span>
                            <span className="text-[10px] uppercase font-bold bg-burgundy-50 text-burgundy-800 border border-burgundy-200 px-2 py-0.5 rounded-full">
                              {c.databaseType} / {c.customerType}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            <span className="font-semibold text-slate-800 font-mono">{formatMobileNumber(c.mobile)}</span> • {c.business || c.city} {c.state ? `(${c.state})` : ''}
                          </div>
                        </div>

                        {/* Reminder Due Badge */}
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-100/70 border border-amber-300 px-2.5 py-1 rounded-lg self-start sm:self-center">
                          <Clock className="w-3.5 h-3.5 text-amber-700" />
                          <span>Scheduled: {formatDate(c.reminderDate) || 'Immediate'}</span>
                        </div>
                      </div>

                      {/* Previous Reminder Remark */}
                      {c.reminderRemark && (
                        <div className="text-xs text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200 italic">
                          "{c.reminderRemark}"
                        </div>
                      )}

                      {/* 5 Outcome Selection Buttons */}
                      <div className="pt-2 border-t border-slate-200/70 space-y-2">
                        <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider flex items-center justify-between">
                          <span>Select Follow-up Call Outcome (Any One):</span>
                          {activeOutcome && (
                            <span className="text-[10px] text-burgundy-900 font-bold bg-burgundy-50 px-2 py-0.5 rounded border border-burgundy-200">
                              Selected: {activeOutcome}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectOutcome(c.id, 'OK')}
                            className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                              activeOutcome === 'OK'
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-950 font-bold ring-2 ring-emerald-500/20 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-emerald-300 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <CheckCircle2 className={`w-4 h-4 mb-1 ${activeOutcome === 'OK' ? 'text-emerald-600' : 'text-slate-400'}`} />
                            <span className="text-xs font-bold">1. OK</span>
                            <span className="text-[10px] text-slate-500">Interested</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSelectOutcome(c.id, 'Not Attend')}
                            className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                              activeOutcome === 'Not Attend'
                                ? 'border-blue-600 bg-blue-50 text-blue-950 font-bold ring-2 ring-blue-500/20 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <PhoneMissed className={`w-4 h-4 mb-1 ${activeOutcome === 'Not Attend' ? 'text-blue-600' : 'text-slate-400'}`} />
                            <span className="text-xs font-bold">2. Not Attend</span>
                            <span className="text-[10px] text-slate-500">Ringing / Busy</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSelectOutcome(c.id, 'No Need')}
                            className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                              activeOutcome === 'No Need'
                                ? 'border-rose-600 bg-rose-50 text-rose-950 font-bold ring-2 ring-rose-500/20 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-rose-300 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <XCircle className={`w-4 h-4 mb-1 ${activeOutcome === 'No Need' ? 'text-rose-600' : 'text-slate-400'}`} />
                            <span className="text-xs font-bold">3. No Need</span>
                            <span className="text-[10px] text-slate-500">Not Interested</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSelectOutcome(c.id, 'Reminder')}
                            className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                              activeOutcome === 'Reminder'
                                ? 'border-amber-600 bg-amber-50 text-amber-950 font-bold ring-2 ring-amber-500/20 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-amber-300 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <CalendarClock className={`w-4 h-4 mb-1 ${activeOutcome === 'Reminder' ? 'text-amber-600' : 'text-slate-400'}`} />
                            <span className="text-xs font-bold">4. Reminder</span>
                            <span className="text-[10px] text-slate-500">Follow-up</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleSelectOutcome(c.id, 'Field Visit')}
                            className={`p-2.5 rounded-xl border-2 transition flex flex-col items-center text-center ${
                              activeOutcome === 'Field Visit'
                                ? 'border-purple-600 bg-purple-50 text-purple-950 font-bold ring-2 ring-purple-500/20 shadow-sm'
                                : 'border-slate-200 bg-white hover:border-purple-300 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <MapPin className={`w-4 h-4 mb-1 ${activeOutcome === 'Field Visit' ? 'text-purple-600' : 'text-slate-400'}`} />
                            <span className="text-xs font-bold">5. Field Visit</span>
                            <span className="text-[10px] text-slate-500">Meeting</span>
                          </button>
                        </div>

                        {/* Inline Input & Confirmation Bar */}
                        {activeOutcome && (
                          <div className="mt-3 p-3 bg-white rounded-xl border border-slate-200 shadow-sm space-y-2 animate-fade-in">
                            {activeOutcome === 'Reminder' ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    New Follow-up Date <span className="text-rose-500">*</span>
                                  </label>
                                  <input
                                    type="date"
                                    min={todayIsoStr}
                                    value={rescheduleDates[c.id] || ''}
                                    onChange={(e) => setRescheduleDates({ ...rescheduleDates, [c.id]: e.target.value })}
                                    className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    Reminder Reason / Time Note
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="e.g. Call back at 4:30 PM, client reviewing file"
                                    value={remarksMap[c.id] || ''}
                                    onChange={(e) => setRemarksMap({ ...remarksMap, [c.id]: e.target.value })}
                                    className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                              </div>
                            ) : activeOutcome === 'Field Visit' ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    Planned Visit Date (Optional)
                                  </label>
                                  <input
                                    type="date"
                                    min={todayIsoStr}
                                    value={rescheduleDates[c.id] || ''}
                                    onChange={(e) => setRescheduleDates({ ...rescheduleDates, [c.id]: e.target.value })}
                                    className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                    Visit Location / Agenda
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="e.g. In-person visit at client office / factory"
                                    value={remarksMap[c.id] || ''}
                                    onChange={(e) => setRemarksMap({ ...remarksMap, [c.id]: e.target.value })}
                                    className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                              </div>
                            ) : (
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Discussion Notes & Remarks (Optional)
                                </label>
                                <input
                                  type="text"
                                  placeholder={
                                    activeOutcome === 'OK'
                                      ? 'e.g. Customer agreed to terms, proceeding with documentation'
                                      : activeOutcome === 'Not Attend'
                                      ? 'e.g. Ringing no response / busy / switched off'
                                      : 'e.g. Customer not interested, requested DND'
                                  }
                                  value={remarksMap[c.id] || ''}
                                  onChange={(e) => setRemarksMap({ ...remarksMap, [c.id]: e.target.value })}
                                  className="w-full text-xs rounded-lg border border-slate-300 px-2.5 py-1.5 focus:outline-none focus:border-burgundy-800"
                                />
                              </div>
                            )}

                            <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => handleCancelOutcome(c.id)}
                                className="px-3 py-1 text-xs text-slate-500 hover:text-slate-800 font-semibold"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingCallId === c.id}
                                onClick={() => handleSaveDisposition(c.id)}
                                className={`px-4 py-1.5 text-xs font-bold text-white rounded-lg shadow-sm transition disabled:opacity-60 disabled:cursor-not-allowed ${
                                  activeOutcome === 'OK'
                                    ? 'bg-emerald-700 hover:bg-emerald-800'
                                    : activeOutcome === 'Not Attend'
                                    ? 'bg-blue-700 hover:bg-blue-800'
                                    : activeOutcome === 'No Need'
                                    ? 'bg-rose-700 hover:bg-rose-800'
                                    : activeOutcome === 'Field Visit'
                                    ? 'bg-purple-700 hover:bg-purple-800'
                                    : 'bg-amber-700 hover:bg-amber-800'
                                }`}
                              >
                                Confirm {activeOutcome}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              )}
            </div>

            {/* Footer: Only show Proceed/Close if NOT mandatory role */}
            <div className="flex items-center justify-between bg-slate-50 px-6 py-3 border-t border-slate-200">
              <span className="text-xs font-medium text-amber-800">
                {!canClosePopup
                  ? `${totalPendingFollowUps} follow-up(s) remaining before closing${isPunchDueForUser ? ' / Punch In' : ''}.`
                  : 'Open pending follow-ups anytime from the top navigation bar.'}
              </span>
              {canClosePopup && (
                <button
                  onClick={() => setShowFollowUpModal(false)}
                  className="flex items-center gap-2 rounded-xl bg-burgundy-900 px-5 py-2 text-xs font-bold text-white shadow-md hover:bg-burgundy-800 transition"
                >
                  <span>Proceed to Dashboard</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </>
        ) : (
          /* STEP 2: MANDATORY 24-HOUR PUNCH IN (NO CLOSE BUTTON UNTIL PUNCHED) */
          <>
            <div className="p-8 space-y-6 bg-[#FAF8F5]">
              {(respondedIds.length > 0 || respondedLoginIds.length > 0) && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>All pending follow-ups completed! Complete Punch In to enter the CRM.</span>
                </div>
              )}

              <div className="rounded-2xl border-2 border-burgundy-100 bg-white p-6 shadow-sm text-center space-y-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-burgundy-900 to-burgundy-950 text-gold-300 shadow-lg">
                  <ShieldCheck className="w-8 h-8" />
                </div>

                <div>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-950 border border-amber-300">
                    <Clock className="w-3 h-3" />
                    <span>Daily IST Attendance Check</span>
                  </span>
                  <h3 className="text-xl font-extrabold text-slate-900 mt-2 font-corporate">
                    Mandatory Daily Punch In
                  </h3>
                  <p className="text-xs text-slate-600 max-w-md mx-auto mt-1">
                    Hello <strong>{currentUser?.name}</strong>, please register your attendance Punch In for <strong>{todayDisplay} (IST)</strong>. After punching in today, the next prompt will appear automatically once the 24-hour IST day completes at <strong>12:00 AM IST</strong>.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-lg mx-auto text-xs pt-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">IST Date</span>
                    <span className="font-mono font-bold text-slate-900">{todayDisplay}</span>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Current IST Time</span>
                    <span className="font-mono font-bold text-burgundy-900">{liveClockStr} IST</span>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">Last Punch In</span>
                    <span className="font-semibold text-slate-700">
                      {punchStatus.lastPunch
                        ? `${formatDateDDMMYYYY(punchStatus.lastPunch.date)} • ${punchStatus.lastPunch.inTime}`
                        : 'None'}
                    </span>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    disabled={isPunchingIn}
                    onClick={handleMandatoryPunchIn}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 hover:from-burgundy-800 hover:to-burgundy-900 px-8 py-3.5 text-sm font-extrabold text-white shadow-xl transition active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <LogIn className="w-5 h-5 text-gold-300" />
                    <span>{isPunchingIn ? 'Punching In...' : 'Punch In Now'}</span>
                  </button>
                </div>
              </div>
            </div>

           
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
