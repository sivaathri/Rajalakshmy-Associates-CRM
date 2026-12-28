import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { UserX, Plus, CheckCircle, XCircle, Clock, Calendar, AlertCircle } from 'lucide-react';
import { formatDate, getStatusBadgeClass, getISTDateISO, hasAlphaChar, getMaxFutureDateISO } from '../utils/formatters';
import { Pagination } from '../components/common/Pagination';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const ResignationPage = () => {
  const { resignations, submitResignation, updateResignationStatus, refreshMenuData } = useCRM();
  const { currentUser, showToast } = useAuth();

  useEffect(() => {
    refreshMenuData?.('/resignation');
  }, [refreshMenuData]);

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [lastWorkingDate, setLastWorkingDate] = useState('');
  const [reason, setReason] = useState('');
  const [rejectingItem, setRejectingItem] = useState(null);
  const [rejectRemarks, setRejectRemarks] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);

  const canReview = ['Admin', 'Manager'].includes(currentUser?.role);

  const activeResignation = useMemo(
    () => (resignations || []).find(
      r => r.employeeId === currentUser?.id && (r.status === 'Pending Approval' || r.status === 'Approved')
    ),
    [resignations, currentUser?.id]
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // Approvers (Admin, Manager) see all employee resignation notices; staff & Ops see only their own
  const displayedResignations = canReview
    ? resignations
    : resignations.filter(r => r.employeeId === currentUser?.id);

  // Server-side Pagination (15 items per page, calls API on page change)
  const {
    rows: paginatedResignations,
    totalItems: serverTotalResignations,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    reload
  } = useServerPagination(api.resignations.getAll, {
    pageSize: 15,
    params: {
      ...(canReview ? {} : { employeeId: currentUser?.id }),
      search: searchTerm.trim() || undefined,
      status: statusFilter !== 'All' ? statusFilter : undefined
    },
    syncKey: `${resignations.length}:${canReview}:${currentUser?.id || ''}`,
    domains: ['resignations']
  });

  const closeSubmitModal = () => {
    setLastWorkingDate('');
    setReason('');
    setShowSubmitModal(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (activeResignation) {
      showToast(
        activeResignation.status === 'Approved'
          ? 'Your resignation notice has already been approved.'
          : 'You already have a resignation notice pending approval.',
        'error'
      );
      return;
    }
    if (!lastWorkingDate || !reason.trim()) {
      showToast('Please fill all fields', 'error');
      return;
    }
    if (!hasAlphaChar(reason) || reason.trim().length < 3) {
      showToast('Please enter a valid separation reason (at least 3 characters with letters).', 'error');
      return;
    }
    if (lastWorkingDate < getISTDateISO()) {
      showToast('Proposed Last Working Date cannot be in the past.', 'error');
      return;
    }
    if (lastWorkingDate > getMaxFutureDateISO(1)) {
      showToast('Proposed Last Working Date cannot be more than 1 year in the future.', 'error');
      return;
    }
    const saved = await submitResignation({
      lastWorkingDate,
      reason: reason.trim()
    });
    if (saved) {
      setLastWorkingDate('');
      setReason('');
      setShowSubmitModal(false);
      await reload();
    }
  };

  const handleApprove = async (item) => {
    setActionLoadingId(item.id);
    try {
      await updateResignationStatus(item.id, 'Approved', '');
      await reload();
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleConfirmReject = async (e) => {
    e.preventDefault();
    if (!rejectingItem) return;
    setActionLoadingId(rejectingItem.id);
    try {
      await updateResignationStatus(rejectingItem.id, 'Rejected', rejectRemarks.trim());
      setRejectingItem(null);
      setRejectRemarks('');
      await reload();
    } finally {
      setActionLoadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
         
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            Resignation Management
          </h2>
         
        </div>

        {currentUser?.role !== 'Admin' && (
          <button
            type="button"
            disabled={Boolean(activeResignation)}
            onClick={() => setShowSubmitModal(true)}
            title={
              activeResignation
                ? activeResignation.status === 'Approved'
                  ? 'Your resignation has already been approved'
                  : 'You already have a resignation pending approval'
                : 'Submit a new resignation notice'
            }
            className={`flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold shadow-md transition self-start sm:self-center ${
              activeResignation
                ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                : 'bg-gold-500 hover:bg-gold-600 text-amber-950 cursor-pointer'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>
              {activeResignation
                ? activeResignation.status === 'Approved'
                  ? 'Resignation Approved'
                  : 'Resignation Pending'
                : 'Submit Resignation'}
            </span>
          </button>
        )}
      </div>

      {/* Resignation Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-6 py-3.5 bg-[#FAF6EF] border-b border-slate-200 text-xs font-bold text-slate-800 flex flex-wrap items-center justify-between gap-3">
          <span>
            {canReview
              ? `Employee Resignation Notices (${serverTotalResignations || displayedResignations.length})`
              : `Personal Resignation Records (${serverTotalResignations || displayedResignations.length})`}
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              placeholder="Search name, ID, reason..."
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:border-burgundy-800"
            />
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-burgundy-800 cursor-pointer"
            >
              <option value="All">All Statuses</option>
              <option value="Pending Approval">Pending Approval</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[700px]">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Employee Name</th>
                <th className="px-4 py-3">Role / Department</th>
                <th className="px-4 py-3">Resignation Date</th>
                <th className="px-4 py-3">Last Working Date</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Status</th>
                {canReview && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedResignations.length === 0 ? (
                <tr>
                  <td colSpan={canReview ? 8 : 7} className="px-4 py-12 text-center text-slate-500">
                    <AlertCircle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-700">
                      {canReview ? 'No Resignation Records Found' : 'No Personal Resignation Records Found'}
                    </div>
                    <div className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      {canReview
                        ? 'No employee resignation notices have been submitted yet.'
                        : 'Only your personal resignation details are displayed here. You currently have no separation requests submitted.'}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedResignations.map(r => (
                  <tr key={r.id} className="hover:bg-[#FAF6EF]/60 transition">
                    <td className="px-4 py-3 font-mono font-bold text-burgundy-900">{r.id}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900">{r.employeeName}</span>
                      <span className="text-[10px] text-slate-400 font-mono block">{r.employeeId}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-800">{r.employeeRole || r.role || '-'}</span>
                      {r.department && (
                        <span className="text-[10px] text-slate-500 block">{r.department}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-medium">{formatDate(r.resignationDate)}</td>
                    <td className="px-4 py-3 font-medium">{formatDate(r.lastWorkingDate || r.expectedLastWorkingDate)}</td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs">{r.reason}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(r.status)}`}>
                        {r.status}
                      </span>
                      {r.reviewedBy && (
                        <span className="text-[10px] text-slate-400 block mt-0.5">By {r.reviewedBy}</span>
                      )}
                    </td>
                    {canReview && (
                      <td className="px-4 py-3 text-right">
                        {r.status === 'Pending Approval' ? (
                          r.employeeId === currentUser?.id ? (
                            <span className="text-[11px] text-amber-700 font-semibold italic">
                              Own Request (Admin Review)
                            </span>
                          ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={actionLoadingId === r.id}
                              onClick={() => handleApprove(r)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-2.5 py-1 text-[11px] font-bold text-white transition cursor-pointer"
                            >
                              <CheckCircle className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              disabled={actionLoadingId === r.id}
                              onClick={() => {
                                setRejectingItem(r);
                                setRejectRemarks('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-2.5 py-1 text-[11px] font-bold text-white transition cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Reject</span>
                            </button>
                          </div>
                          )
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Reviewed</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Reusable Pagination */}
        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalResignations}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="resignation records"
        />
      </div>

      {/* Modal */}
      {showSubmitModal && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative my-auto w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-800 px-6 py-4 text-white flex items-center justify-between">
              <h3 className="text-base font-bold">Submit Resignation Notice</h3>
              <button type="button" onClick={closeSubmitModal} className="text-white/70 hover:text-white">✕</button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border">
                Submitting for: <span className="font-bold text-slate-900">{currentUser?.name}</span> ({currentUser?.id} - {currentUser?.role})
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Proposed Last Working Date *</label>
                <input
                  type="date"
                  required
                  min={getISTDateISO()}
                  max={getMaxFutureDateISO(1)}
                  value={lastWorkingDate}
                  onChange={(e) => setLastWorkingDate(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reason for Separation *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="State reason for resignation (Relocation, higher education, career growth)..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeSubmitModal}
                  className="px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-burgundy-900 px-5 py-2 text-xs font-bold text-white hover:bg-burgundy-800"
                >
                  Submit Notice
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Reject Resignation Remarks Modal */}
      {rejectingItem && createPortal(
        <div
          className="fixed inset-0 !mt-0 z-[9999] flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in"
          onClick={() => setRejectingItem(null)}
        >
          <div
            className="relative w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-rose-900 to-rose-800 px-5 py-3.5 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Decline Resignation Notice</h3>
              <button type="button" onClick={() => setRejectingItem(null)} className="text-white/75 hover:text-white cursor-pointer">✕</button>
            </div>
            <form onSubmit={handleConfirmReject} className="p-5 space-y-4">
              <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border">
                Employee: <span className="font-bold text-slate-900">{rejectingItem.employeeName}</span> ({rejectingItem.employeeId})
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rejection / Decline Remarks</label>
                <textarea
                  rows={3}
                  placeholder="Enter reason or remarks (optional)..."
                  value={rejectRemarks}
                  onChange={(e) => setRejectRemarks(e.target.value)}
                  className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-rose-700"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRejectingItem(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoadingId === rejectingItem.id}
                  className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 px-5 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Confirm Reject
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
