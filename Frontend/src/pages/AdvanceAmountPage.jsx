import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import {
  CreditCard,
  Plus,
  CheckCircle,
  XCircle,
  Clock,
  Search,
  Filter,
  RotateCcw,
  Calendar,
  Check,
  X,
  AlertTriangle,
  ShieldCheck
} from 'lucide-react';
import { formatCurrency, formatDate, getStatusBadgeClass, hasAlphaChar, hasAlphanumericChar } from '../utils/formatters';
import { Pagination } from '../components/common/Pagination';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const AdvanceAmountPage = () => {
  const { advanceAmounts, submitAdvance, updateAdvanceStatus, recordAdvancePayout, refreshMenuData } = useCRM();
  const { currentUser, showToast } = useAuth();

  useEffect(() => {
    refreshMenuData?.('/advance');
  }, [refreshMenuData]);

  const [showModal, setShowModal] = useState(false);
  const [requestedAmount, setRequestedAmount] = useState('');
  const [reason, setReason] = useState('');

  // Confirmation Modals for Approval, Rejection & Ops Payout
  const [approvingItem, setApprovingItem] = useState(null);
  const [approvalType, setApprovalType] = useState('Full'); // 'Full' | 'Partial'
  const [partialAmount, setPartialAmount] = useState('');
  const [approveRemarks, setApproveRemarks] = useState('');

  const [rejectingItem, setRejectingItem] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const [payingItem, setPayingItem] = useState(null);
  const [paymentMode, setPaymentMode] = useState('UPI');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentRemarks, setPaymentRemarks] = useState('');
  const [isRecordingPayout, setIsRecordingPayout] = useState(false);

  // Filters State
  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'Pending' | 'Approved' | 'Rejected'
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const isAdminRole = String(currentUser?.role || '').toLowerCase().trim() === 'admin';
  const canReview = currentUser?.role === 'Admin' || currentUser?.role === 'Manager';
  const isOps = ['ops', 'operations'].includes(String(currentUser?.role || '').toLowerCase().trim());

  const closeRequestModal = () => {
    setRequestedAmount('');
    setReason('');
    setShowModal(false);
  };

  const hasPendingAdvance = useMemo(
    () => (advanceAmounts || []).some(a => a.employeeId === currentUser?.id && a.status === 'Pending Approval'),
    [advanceAmounts, currentUser?.id]
  );

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (hasPendingAdvance) {
      showToast?.('You already have an advance request pending approval.', 'error');
      return;
    }
    if (!requestedAmount || !reason.trim()) {
      showToast?.('Please fill all fields', 'error');
      return;
    }
    if (!hasAlphaChar(reason) || reason.trim().length < 3) {
      showToast?.('Please enter a meaningful reason (at least 3 characters with letters)', 'error');
      return;
    }
    const parsedAmt = Number(requestedAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || parsedAmt > 10000000) {
      showToast?.('Advance amount must be between ₹1 and ₹1,00,00,000', 'error');
      return;
    }
    const saved = await submitAdvance({
      requestedAmount: parsedAmt,
      reason: reason.trim()
    });
    if (saved) {
      setRequestedAmount('');
      setReason('');
      setShowModal(false);
    }
  };

  // For Admin/Manager: all requests; for Ops: own requests + Approved requests awaiting/completed payout; for others: personal requests
  const displayedAdvances = useMemo(() => {
    if (canReview) return advanceAmounts;
    if (isOps) {
      return advanceAmounts.filter(a => a.employeeId === currentUser?.id || a.status === 'Approved');
    }
    return advanceAmounts.filter(a => a.employeeId === currentUser?.id);
  }, [canReview, isOps, advanceAmounts, currentUser?.id]);

  // Filtered dataset
  const filteredAdvances = useMemo(() => {
    return displayedAdvances.filter(a => {
      // Status filter
      if (statusFilter !== 'All') {
        const isPending = a.status?.toLowerCase().includes('pending');
        const isApproved = a.status?.toLowerCase().includes('approved');
        const isRejected = a.status?.toLowerCase().includes('rejected');
        if (statusFilter === 'Pending' && !isPending) return false;
        if (statusFilter === 'Approved' && !isApproved) return false;
        if (statusFilter === 'Rejected' && !isRejected) return false;
      }

      // Date filter (YYYY-MM-DD)
      if (dateFilter && !a.requestDate?.startsWith(dateFilter)) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = a.employeeName?.toLowerCase().includes(q);
        const matchesId = a.id?.toLowerCase().includes(q);
        const matchesEmpId = a.employeeId?.toLowerCase().includes(q);
        const matchesReason = a.reason?.toLowerCase().includes(q);
        const cleanAmtQ = q.replace(/[₹,\s]/g, '');
        const matchesAmt =
          a.requestedAmount?.toString().includes(q) ||
          a.approvedAmount?.toString().includes(q) ||
          (Boolean(cleanAmtQ) && /^\d+(\.\d+)?$/.test(cleanAmtQ) && (
            String(a.requestedAmount ?? '').includes(cleanAmtQ) ||
            String(a.approvedAmount ?? '').includes(cleanAmtQ)
          ));
        if (!matchesName && !matchesId && !matchesEmpId && !matchesReason && !matchesAmt) return false;
      }

      return true;
    });
  }, [displayedAdvances, statusFilter, dateFilter, searchQuery]);

  // Server-side Pagination (15 items per page, calls API on page change)
  const {
    rows: paginatedAdvances,
    totalItems: serverTotalAdvances,
    currentPage,
    setCurrentPage,
    itemsPerPage
  } = useServerPagination(api.advances.getAll, {
    pageSize: 15,
    params: {
      status: statusFilter !== 'All' ? statusFilter : undefined,
      search: searchQuery.trim() || undefined,
      date: dateFilter || undefined
    },
    syncKey: advanceAmounts.length,
    domains: ['advances']
  });

  const totalAdvanceApproved = useMemo(() => {
    return displayedAdvances
      .filter(a => a.status?.toLowerCase().includes('approved'))
      .reduce((sum, a) => sum + (Number(a.approvedAmount ?? a.requestedAmount) || 0), 0);
  }, [displayedAdvances]);

  const pendingCount = useMemo(() => {
    return displayedAdvances.filter(a => a.status?.toLowerCase().includes('pending')).length;
  }, [displayedAdvances]);

  const approvedCount = useMemo(() => {
    return displayedAdvances.filter(a => a.status?.toLowerCase().includes('approved')).length;
  }, [displayedAdvances]);

  const rejectedCount = useMemo(() => {
    return displayedAdvances.filter(a => a.status?.toLowerCase().includes('rejected')).length;
  }, [displayedAdvances]);

  const hasActiveFilters = statusFilter !== 'All' || Boolean(searchQuery.trim()) || Boolean(dateFilter);

  const resetFilters = () => {
    setStatusFilter('All');
    setSearchQuery('');
    setDateFilter('');
    setCurrentPage(1);
  };

  const openApproveModal = (item) => {
    setApprovingItem(item);
    setApprovalType('Full');
    setPartialAmount(String(item.requestedAmount || ''));
    setApproveRemarks('');
  };

  const confirmApprove = async () => {
    if (!approvingItem) return;
    const reqAmt = Number(approvingItem.requestedAmount || 0);
    const parsedPartial = Number(partialAmount);
    if (approvalType === 'Partial') {
      if (!/^\d+(\.\d{1,2})?$/.test(String(partialAmount || '').trim())) {
        showToast?.('Enter a valid amount with at most 2 decimal places.', 'error');
        return;
      }
      if (!Number.isFinite(parsedPartial) || parsedPartial <= 0) {
        showToast?.('Please enter a valid partial amount greater than 0.', 'error');
        return;
      }
      if (parsedPartial > reqAmt) {
        showToast?.(`Partial approved amount cannot be greater than requested amount (₹${reqAmt.toLocaleString('en-IN')}).`, 'error');
        return;
      }
      if (parsedPartial >= reqAmt) {
        showToast?.(`Partial amount must be less than ₹${reqAmt.toLocaleString('en-IN')}. Select Full for the entire amount.`, 'error');
        return;
      }
    }
    const roundedPartial = Math.round(parsedPartial * 100) / 100;
    const res = await updateAdvanceStatus(approvingItem.id, 'Approved', approveRemarks.trim(), {
      approvalType,
      approvedAmount: approvalType === 'Partial' ? roundedPartial : reqAmt
    });
    if (res) {
      setApprovingItem(null);
      setApproveRemarks('');
      if (showToast) {
        const finalAmt = approvalType === 'Partial' ? roundedPartial : reqAmt;
        showToast(`Advance request ${approvingItem.id} approved (${approvalType}: ${formatCurrency(finalAmt)})! Ops & requester notified.`, 'success');
      }
    }
  };

  const openPayoutModal = (item) => {
    setPayingItem(item);
    setPaymentMode('UPI');
    setPaymentReference('');
    setPaymentRemarks('');
  };

  const confirmPayout = async (e) => {
    e.preventDefault();
    if (!payingItem || isRecordingPayout) return;
    if (payingItem.paymentStatus === 'Paid') {
      showToast?.('Advance payout has already been recorded.', 'error');
      setPayingItem(null);
      return;
    }
    if (!String(paymentMode || '').trim()) {
      showToast?.('Please select a payment mode.', 'error');
      return;
    }
    if (paymentReference.trim() && !hasAlphanumericChar(paymentReference)) {
      showToast?.('UTR / Reference must contain letters or numbers.', 'error');
      return;
    }
    setIsRecordingPayout(true);
    try {
      const res = await recordAdvancePayout(payingItem.id, {
        paymentMode: paymentMode.trim(),
        paymentReference: paymentReference.trim(),
        paymentRemarks: paymentRemarks.trim()
      });
      if (res) {
        setPayingItem(null);
        setPaymentReference('');
        setPaymentRemarks('');
      }
    } finally {
      setIsRecordingPayout(false);
    }
  };

  const confirmReject = async () => {
    if (!rejectingItem) return;
    if (!rejectReason.trim() || !hasAlphaChar(rejectReason)) {
      showToast?.('Please enter a valid rejection reason (must include letters).', 'error');
      return;
    }
    const targetId = rejectingItem.id;
    const res = await updateAdvanceStatus(targetId, 'Rejected', rejectReason.trim());
    if (res) {
      setRejectingItem(null);
      setRejectReason('');
      if (showToast) showToast(`Advance request ${targetId} rejected.`, 'info');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            {canReview ? 'Advance Amount Requests & Approvals' : 'Advance Amount Management'}
          </h2>

        </div>

        {!isAdminRole && (
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowModal(true)}
              className="flex items-center gap-1.5 rounded-xl bg-gold-500 hover:bg-gold-600 px-4 py-2.5 text-xs font-bold text-amber-950 shadow-md transition active:scale-98 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Request Advance</span>
            </button>
          </div>
        )}
      </div>

      {/* Quick KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Applications</span>
          <span className="text-2xl font-black text-slate-900">{displayedAdvances.length}</span>
          <span className="text-[10px] text-slate-500 block mt-1 font-semibold">Total advance requisitions</span>
        </div>

        <div className="rounded-2xl border-2 border-amber-300 bg-gradient-to-br from-white via-amber-50/50 to-amber-100/30 p-4 shadow-sm">
          <span className="text-[10px] uppercase font-bold text-amber-900 block flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Pending Action
          </span>
          <span className="text-2xl font-black text-amber-900">{pendingCount}</span>
          <span className="text-[10px] text-amber-800 font-semibold block mt-1">Awaiting review & sanction</span>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-sm">
          <span className="text-[10px] uppercase font-bold text-emerald-800 block">Total Approved</span>
          <span className="text-2xl font-black text-emerald-900">{approvedCount}</span>
          <span className="text-[10px] text-emerald-700 block mt-1 font-semibold">
            {formatCurrency(totalAdvanceApproved)} sanctioned
          </span>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-sm">
          <span className="text-[10px] uppercase font-bold text-rose-800 block">Rejected Requests</span>
          <span className="text-2xl font-black text-rose-900">{rejectedCount}</span>
          <span className="text-[10px] text-rose-700 block mt-1 font-semibold">Declined applications</span>
        </div>
      </div>

      {/* Advance Requests Table with Filter Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        {/* Header Bar */}
        <div className="px-6 py-3.5 bg-[#FAF6EF] border-b border-slate-200 text-xs font-bold text-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span>{canReview ? 'Employee Advance Requisitions' : isOps ? 'Approved Payouts & Personal Requests' : 'Personal Advance Requests'} ({filteredAdvances.length})</span>
        </div>

        {/* Filter Toolbar */}
        <div className="p-4 bg-slate-50/60 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Status Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 mr-1 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-slate-400" /> Status:
              </span>
              {[
                { label: 'All', count: displayedAdvances.length },
                { label: 'Pending', count: pendingCount },
                { label: 'Approved', count: approvedCount },
                { label: 'Rejected', count: rejectedCount }
              ].map(({ label, count }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setStatusFilter(label);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${statusFilter === label
                      ? label === 'Pending'
                        ? 'bg-amber-500 text-amber-950 font-black shadow-xs ring-2 ring-amber-400/40'
                        : 'bg-burgundy-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                    }`}
                >
                  <span>{label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${statusFilter === label ? 'bg-black/15 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                    {count}
                  </span>
                </button>
              ))}
            </div>

            {/* Clear Filters Button */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="flex items-center gap-1 text-xs text-white font-bold px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 transition border border-rose-700 shadow-sm cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>

          {/* Search and Date Filter Row */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
            {/* Search Input */}
            <div className="sm:col-span-8 relative">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search by Employee Name, ID, Reason, or Amount..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-9 pr-3 focus:outline-none focus:border-burgundy-800 bg-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Date Filter */}
            <div className="sm:col-span-4 relative flex items-center">
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => {
                  setDateFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
                title="Filter by Request Date"
              />
              {dateFilter && (
                <button
                  type="button"
                  onClick={() => setDateFilter('')}
                  className="absolute right-3 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[700px]">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Employee Name</th>
                <th className="px-4 py-3">Requested Amount</th>
                <th className="px-4 py-3">Request Date</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Review Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedAdvances.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                    <CreditCard className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-700">No Advance Requests Found</div>
                    <div className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      {hasActiveFilters
                        ? 'No advance applications match your active filter criteria. Try resetting filters.'
                        : 'No salary advance requisitions have been recorded yet.'}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedAdvances.map(a => {
                  const isPending = a.status?.toLowerCase().includes('pending');
                  return (
                    <tr key={a.id} className={`hover:bg-[#FAF6EF]/60 transition ${isPending ? 'bg-amber-50/20' : ''}`}>
                      <td className="px-4 py-3 font-mono font-bold text-burgundy-900">{a.id}</td>
                      <td className="px-4 py-3">
                        <span className="font-bold text-slate-900">{a.employeeName}</span>
                        <span className="text-[10px] text-slate-400 font-mono block">{a.employeeId}</span>
                      </td>
                      <td className="px-4 py-3 font-extrabold text-slate-900 text-sm">
                        <div>{formatCurrency(a.requestedAmount)}</div>
                        {a.status === 'Approved' && (
                          <div className="text-[10px] font-bold text-emerald-700 mt-0.5">
                            Approved: {formatCurrency(a.approvedAmount ?? a.requestedAmount)} ({a.approvalType || 'Full'})
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">{formatDate(a.requestDate)}</td>
                      <td className="px-4 py-3 text-slate-600 max-w-xs">{a.reason}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(a.status)}`}>
                          {a.status}
                        </span>
                        {a.reviewedBy && (
                          <span className="text-[10px] text-slate-400 block mt-0.5">By {a.reviewedBy}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isPending ? (
                          canReview && a.employeeId !== currentUser?.id ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openApproveModal(a)}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold text-xs rounded-lg shadow-sm transition flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRejectingItem(a);
                                  setRejectReason('');
                                }}
                                className="px-2.5 py-1 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white font-bold text-xs rounded-lg shadow-sm transition flex items-center gap-1"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              <Clock className="w-3 h-3 text-amber-600" /> Pending HR Review
                            </span>
                          )
                        ) : a.status?.toLowerCase().includes('approved') ? (
                          a.paymentStatus === 'Paid' ? (
                            <div className="inline-flex flex-col items-end">
                              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-bold bg-emerald-50 px-2.5 py-0.5 rounded border border-emerald-200">
                                <CheckCircle className="w-3 h-3 text-emerald-600" /> Paid via {a.paymentMode}
                              </span>
                              {(a.paymentReference || a.paidBy) && (
                                <span className="text-[10px] text-slate-500 mt-0.5">
                                  {a.paymentReference ? `Ref: ${a.paymentReference}` : ''}{a.paymentReference && a.paidBy ? ' • ' : ''}{a.paidBy ? `By ${a.paidBy}` : ''}
                                </span>
                              )}
                            </div>
                          ) : isOps && a.employeeId !== currentUser?.id ? (
                            <button
                              type="button"
                              onClick={() => openPayoutModal(a)}
                              className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg shadow-sm transition inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              <span>Record Payout</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              <Clock className="w-3 h-3 text-amber-600" /> Approved • Pending Ops Payout
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 font-semibold bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                            <XCircle className="w-3 h-3 text-rose-600" /> Rejected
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

        {/* Reusable Pagination */}
        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalAdvances}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="advance requests"
        />
      </div>

      {/* Modal 1: Request Advance Form (Staff roles only; hidden for Admin) */}
      {!isAdminRole && showModal && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-800 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-base font-bold">Request Salary Advance</h3>
              <button type="button" onClick={closeRequestModal} className="text-white/70 hover:text-white">✕</button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border">
                Applicant: <span className="font-bold text-slate-900">{currentUser?.name}</span> ({currentUser?.id} - {currentUser?.role})
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Required Advance Amount (₹) *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="e.g. 25000"
                  value={requestedAmount}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^\d*(\.\d{0,2})?$/.test(val)) {
                      setRequestedAmount(val);
                    }
                  }}
                  className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reason / Purpose of Advance *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Annual house lease renewal advance requirement, medical treatment..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeRequestModal}
                  className="px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-burgundy-900 px-5 py-2 text-xs font-bold text-white hover:bg-burgundy-800"
                >
                  Submit Requisition
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Modal 2: Admin Confirmation - Approve Advance */}
      {approvingItem && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-emerald-700 to-teal-800 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-emerald-200" />
                <h3 className="text-base font-bold">Confirm Advance Sanction</h3>
              </div>
              <button onClick={() => setApprovingItem(null)} className="text-white/70 hover:text-white">✕</button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-950">
                <p className="text-sm font-extrabold text-emerald-900">
                  Approve Salary Advance Request
                </p>
                <div className="mt-2 pt-2 border-t border-emerald-200/60 space-y-1 text-slate-800">
                  <p><strong>Employee:</strong> {approvingItem.employeeName} ({approvingItem.employeeId})</p>
                  <p><strong>Requested Amount:</strong> <span className="font-bold text-emerald-800 text-sm">{formatCurrency(approvingItem.requestedAmount)}</span></p>
                  <p><strong>Request Date:</strong> {formatDate(approvingItem.requestDate)}</p>
                  <p className="text-slate-600"><strong>Reason:</strong> "{approvingItem.reason}"</p>
                </div>
              </div>

              {/* Full vs Partial Approval Selection */}
              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-slate-700 uppercase">
                  Approval Type *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setApprovalType('Full');
                      setPartialAmount(String(approvingItem.requestedAmount || ''));
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      approvalType === 'Full'
                        ? 'bg-emerald-700 text-white border-emerald-700 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Full ({formatCurrency(approvingItem.requestedAmount)})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setApprovalType('Partial');
                      setPartialAmount('');
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition cursor-pointer ${
                      approvalType === 'Partial'
                        ? 'bg-amber-500 text-amber-950 border-amber-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    Partial Amount
                  </button>
                </div>
              </div>

              {approvalType === 'Partial' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Partial Approved Amount (₹) <span className="text-rose-500">*</span> (Less than {formatCurrency(approvingItem.requestedAmount)})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder={`Enter amount < ${approvingItem.requestedAmount}`}
                    value={partialAmount}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || /^\d*(?:\.\d{0,2})?$/.test(val)) {
                        setPartialAmount(val);
                      }
                    }}
                    className={`w-full rounded-xl border p-2.5 font-bold text-slate-900 focus:outline-none ${
                      partialAmount !== '' && (Number(partialAmount) <= 0 || Number(partialAmount) >= Number(approvingItem.requestedAmount))
                        ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                        : 'border-slate-300 focus:border-emerald-600'
                    }`}
                  />
                  {partialAmount !== '' && Number(partialAmount) <= 0 && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      Partial amount must be greater than ₹0.
                    </p>
                  )}
                  {partialAmount !== '' && Number(partialAmount) > Number(approvingItem.requestedAmount) && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      Approved amount cannot exceed requested amount ({formatCurrency(approvingItem.requestedAmount)}).
                    </p>
                  )}
                  {partialAmount !== '' && Number(partialAmount) === Number(approvingItem.requestedAmount) && (
                    <p className="text-[11px] font-bold text-rose-600 mt-1">
                      Partial amount must be less than {formatCurrency(approvingItem.requestedAmount)}. Select Full instead.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Admin Remarks (Optional)
                </label>
                <input
                  type="text"
                  placeholder="Optional sanction remarks..."
                  value={approveRemarks}
                  onChange={(e) => setApproveRemarks(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-emerald-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setApprovingItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={approvalType === 'Partial' && (!partialAmount || !/^\d+(\.\d{1,2})?$/.test(String(partialAmount).trim()) || Number(partialAmount) <= 0 || Number(partialAmount) >= Number(approvingItem.requestedAmount))}
                  onClick={confirmApprove}
                  className="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Approve &amp; Notify Ops</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal 3: Admin Confirmation - Reject Advance (Reason required) */}
      {rejectingItem && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-rose-700 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <XCircle className="w-5 h-5 text-rose-200" />
                <h3 className="text-base font-bold">Decline Advance Request</h3>
              </div>
              <button onClick={() => setRejectingItem(null)} className="text-white/70 hover:text-white">✕</button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="p-3 bg-rose-50 rounded-xl border border-rose-200 text-rose-900">
                <p className="font-semibold">
                  Declining advance request <strong>{rejectingItem.id}</strong> of <strong>{formatCurrency(rejectingItem.requestedAmount)}</strong> for <strong>{rejectingItem.employeeName}</strong>.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Reason for Rejection *
                </label>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Enter reason for declining advance requisition (e.g. Existing unsettled advance, probation period)..."
                  className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-rose-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRejectingItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmReject}
                  className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold transition shadow-sm"
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Modal 4: Ops Payout Recording Modal */}
      {payingItem && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-indigo-700 to-indigo-900 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-indigo-200" />
                <h3 className="text-base font-bold">Record Advance Payout (Ops)</h3>
              </div>
              <button onClick={() => setPayingItem(null)} className="text-white/70 hover:text-white">✕</button>
            </div>

            <form onSubmit={confirmPayout} className="p-6 space-y-4 text-xs">
              <div className="p-3.5 bg-indigo-50 rounded-xl border border-indigo-200 text-indigo-950 space-y-1">
                <p><strong>Employee:</strong> {payingItem.employeeName} ({payingItem.employeeId})</p>
                <p>
                  <strong>Approved Amount:</strong>{' '}
                  <span className="font-extrabold text-indigo-900 text-sm">
                    {formatCurrency(payingItem.approvedAmount ?? payingItem.requestedAmount)}
                  </span>{' '}
                  <span className="text-[11px] font-bold text-indigo-700">({payingItem.approvalType || 'Full'})</span>
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Payment Mode *
                </label>
                <select
                  required
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 bg-white font-semibold text-slate-800 focus:outline-none focus:border-indigo-600 cursor-pointer"
                >
                  <option value="UPI">UPI</option>
                  <option value="Online Payment">Online Payment</option>
                  <option value="Bank Transfer">Bank Transfer (NEFT / IMPS / RTGS)</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Transaction / UTR / Reference No. (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. UPI Ref / IMPS / Voucher No."
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Payout Remarks (Optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="Optional payment note..."
                  value={paymentRemarks}
                  onChange={(e) => setPaymentRemarks(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-indigo-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isRecordingPayout}
                  onClick={() => setPayingItem(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed text-slate-700 font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRecordingPayout}
                  className="px-5 py-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold transition shadow-sm cursor-pointer"
                >
                  {isRecordingPayout ? 'Recording...' : 'Confirm Payout'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
