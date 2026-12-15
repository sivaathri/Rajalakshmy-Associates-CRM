import React, { useState, useMemo, useEffect } from 'react';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { Pagination } from '../components/common/Pagination';
import {
  Award,
  CheckCircle,
  XCircle,
  Clock,
  PlusCircle,
  Filter,
  Download,
  IndianRupee,
  ShieldCheck,
  User,
  Calendar,
  AlertCircle
} from 'lucide-react';
import { formatCurrency, formatDate, getStatusBadgeClass, exportToCSV, formatMobileNumber } from '../utils/formatters';
import { CaseSubmissionModal } from '../components/performance/CaseSubmissionModal';
import { RejectCaseModal } from '../components/performance/RejectCaseModal';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const PerformancePage = () => {
  const { performanceCases, approvePerformanceCase } = useCRM();
  const { currentUser } = useAuth();

  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'Pending Approval' | 'Approved' | 'Rejected'

  const {
    rows: paginatedCases,
    totalItems: serverTotalCases,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    reload
  } = useServerPagination(api.performance.getAll, {
    pageSize: 15,
    params: {
      status: statusFilter !== 'All' ? statusFilter : undefined
    },
    syncKey: performanceCases.length,
    domains: ['performance']
  });
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [rejectingCase, setRejectingCase] = useState(null);

  const roleLower = String(currentUser?.role || '').toLowerCase().trim();
  const isGlobalViewer = ['admin', 'ops', 'operations', 'manager'].includes(roleLower);

  // Check if current user has permission to approve/reject
  const canApprove = roleLower === 'admin' || roleLower === 'manager';

  // Base cases: Admin/Ops/Manager see all company cases; RM/Sales Manager see their own submissions
  const baseCases = useMemo(() => {
    if (isGlobalViewer) return performanceCases;
    return performanceCases.filter(
      c => c.submittedBy === currentUser?.id || c.submittedByName === currentUser?.name
    );
  }, [performanceCases, currentUser, isGlobalViewer]);

  // Filter dataset by status
  const filteredCases = useMemo(() => {
    return baseCases.filter(c => {
      if (statusFilter !== 'All' && c.status !== statusFilter) {
        return false;
      }
      return true;
    });
  }, [baseCases, statusFilter]);

  // Aggregate Metrics (Scoped to logged-in user)
  const totalVolume = baseCases.reduce((sum, c) => sum + (c.caseAmount || 0), 0);
  const approvedCases = baseCases.filter(c => c.status === 'Approved');
  const approvedVolume = approvedCases.reduce((sum, c) => sum + (c.caseAmount || 0), 0);
  const pendingCases = baseCases.filter(c => c.status === 'Pending Approval');
  const pendingVolume = pendingCases.reduce((sum, c) => sum + (c.caseAmount || 0), 0);
  const rejectedCases = baseCases.filter(c => c.status === 'Rejected');

  const handleExport = () => {
    const data = filteredCases.map(c => ({
      "Case ID": c.id,
      "Customer Name": c.customerName,
      "Mobile": formatMobileNumber(c.mobile),
      "Sanction Amount": c.caseAmount,
      "Case Date": formatDate(c.caseDate),
      "Details": c.details,
      "Submitted By": `${c.submittedByName} (${c.submittedBy})`,
      "Status": c.status,
      "Approved By": c.approvedBy || '-',
      "Approval Date": c.approvalDate ? formatDate(c.approvalDate) : '-',
      "Rejection Remarks": c.rejectionRemarks || '-'
    }));
    exportToCSV(data, 'rajalakshmy_performance_case_dispositions.csv');
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
         
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            {isGlobalViewer
              ? 'Performance & Case Disposition Console'
              : 'Personal Case Disposition & Approval Console'}
          </h2>
         
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setIsSubmitModalOpen(true)}
            className="flex items-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-600 px-5 py-2.5 text-xs font-bold text-amber-950 shadow-md transition"
          >
            <PlusCircle className="w-4 h-4" />
            <span>+ Submit Case Disposition</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500">Total Cases Sourced</span>
            <Award className="w-4 h-4 text-purple-700" />
          </div>
          <div className="text-2xl font-black text-slate-900">{baseCases.length}</div>
          <span className="text-[10px] text-slate-500 block mt-0.5">Value: {formatCurrency(totalVolume)}</span>
        </div>

        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-emerald-800">Approved Volume</span>
            <CheckCircle className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-950">{formatCurrency(approvedVolume)}</div>
          <span className="text-[10px] text-emerald-700 font-semibold block mt-0.5">
            {approvedCases.length} cases officially sanctioned
          </span>
        </div>

        <div className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-amber-800">Pending Approvals</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-950">{pendingCases.length}</div>
          <span className="text-[10px] text-amber-700 block mt-0.5">
            Pipeline: {formatCurrency(pendingVolume)}
          </span>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-rose-800">Rejected Cases</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-950">{rejectedCases.length}</div>
          <span className="text-[10px] text-rose-700 block mt-0.5">Below credit criteria</span>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {['All', 'Pending Approval', 'Approved', 'Rejected'].map(st => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition ${
                statusFilter === st
                  ? 'bg-burgundy-900 text-white border-burgundy-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {st} ({baseCases.filter(c => st === 'All' ? true : c.status === st).length})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExport}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Cases Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-6 py-3.5 bg-[#FAF6EF] border-b border-slate-200 text-xs font-bold text-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span>
            {isGlobalViewer
              ? `All Case Dispositions (${filteredCases.length})`
              : `Personal Case Dispositions (${filteredCases.length})`}
          </span>
          <span className="text-[11px] text-burgundy-900 font-semibold bg-burgundy-50 px-2.5 py-0.5 rounded-full border border-burgundy-200">
            {isGlobalViewer
              ? `Viewing All Staff Cases (${currentUser?.name} • ${currentUser?.role})`
              : `Filed By: ${currentUser?.name} (${currentUser?.id} • ${currentUser?.role})`}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[760px]">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Case ID</th>
                <th className="px-4 py-3">Customer / Enterprise</th>
                <th className="px-4 py-3">Mobile Contact</th>
                <th className="px-4 py-3">Sanction Amount (₹)</th>
                <th className="px-4 py-3">Case Date</th>
                <th className="px-4 py-3">Submitted By</th>
                <th className="px-4 py-3">Approval Status</th>
                <th className="px-4 py-3 text-right">Review Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedCases.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-500">
                    <AlertCircle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-700">
                      {isGlobalViewer ? 'No Performance Cases Found' : 'No Personal Performance Cases Found'}
                    </div>
                    <div className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      {isGlobalViewer
                        ? 'No case dispositions match the current filter. Use "+ Submit Case Disposition" to record a new case.'
                        : `Only cases submitted by you (${currentUser?.name}) are displayed here. Use "+ Submit Case Disposition" to record a new case.`}
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedCases.map(item => (
                  <tr key={item.id} className="hover:bg-[#FAF6EF]/60 transition">
                    <td className="px-4 py-3 font-mono font-bold text-burgundy-900">{item.id}</td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{item.customerName}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-xs">{item.details}</div>
                    </td>
                    <td className="px-4 py-3 font-mono font-medium">{formatMobileNumber(item.mobile)}</td>
                    <td className="px-4 py-3 font-bold text-slate-900 text-sm">
                      {formatCurrency(item.caseAmount)}
                    </td>
                    <td className="px-4 py-3">{formatDate(item.caseDate)}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-800">{item.submittedByName}</span>
                      <span className="text-[10px] text-slate-400 font-mono block">{item.submittedBy}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(item.status)}`}>
                        {item.status}
                      </span>
                      {item.status === 'Approved' && item.approvedBy && (
                        <div className="text-[10px] text-emerald-800 font-semibold mt-1">
                          By: {item.approvedBy} on {formatDate(item.approvalDate)}
                        </div>
                      )}
                      {item.status === 'Rejected' && item.rejectionRemarks && (
                        <div className="text-[10px] text-rose-700 italic mt-1 max-w-xs">
                          "{item.rejectionRemarks}"
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {item.status === 'Pending Approval' ? (
                        canApprove ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await approvePerformanceCase(item.id);
                                reload();
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition cursor-pointer"
                            >
                              <CheckCircle className="w-3 h-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectingCase(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 transition cursor-pointer"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>Reject</span>
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            <Clock className="w-3 h-3 text-amber-600" /> Pending HR Review
                          </span>
                        )
                      ) : item.status === 'Approved' ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          <CheckCircle className="w-3 h-3 text-emerald-600" /> Approved
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 font-semibold bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                          <XCircle className="w-3 h-3 text-rose-600" /> Rejected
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
          totalItems={serverTotalCases}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="performance cases"
        />
      </div>

      {/* Modals */}
      <CaseSubmissionModal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
      />

      {rejectingCase && (
        <RejectCaseModal
          caseItem={rejectingCase}
          onClose={() => {
            setRejectingCase(null);
            reload();
          }}
        />
      )}
    </div>
  );
};
