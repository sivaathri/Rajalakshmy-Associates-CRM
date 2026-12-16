import React, { useState, useMemo } from 'react';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { Pagination } from '../components/common/Pagination';
import {
  Award,
  CheckCircle,
  XCircle,
  Clock,
  Download,
  Search,
  AlertCircle,
  RotateCcw
} from 'lucide-react';
import { formatCurrency, formatDate, getStatusBadgeClass, exportToCSV, formatMobileNumber, matchesMobileSearch } from '../utils/formatters';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

const toNumericAmount = (val) => {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  return Number(String(val || '').replace(/[^\d.-]/g, '')) || 0;
};

export const PerformancePage = () => {
  const { bankLogins = [] } = useCRM();
  const { currentUser } = useAuth();

  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'In Progress' | 'Disbursed' | 'Rejected'
  const [searchTerm, setSearchTerm] = useState('');

  const {
    rows: paginatedLogins,
    totalItems: serverTotalLogins,
    currentPage,
    setCurrentPage,
    itemsPerPage
  } = useServerPagination(api.bankLogins.getAll, {
    pageSize: 15,
    params: {
      status: statusFilter !== 'All' ? statusFilter : undefined,
      search: searchTerm.trim() || undefined
    },
    syncKey: bankLogins.length,
    domains: ['bankLogins']
  });

  const roleLower = String(currentUser?.role || '').toLowerCase().trim();
  const isGlobalViewer = ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(roleLower);

  // Scope KPIs to logged-in user for RM/Sales Manager; global for Admin/Ops/Manager
  const baseLogins = useMemo(() => {
    if (isGlobalViewer) return bankLogins;
    return bankLogins.filter(
      l =>
        l.assignedRMId === currentUser?.id ||
        l.createdBy === currentUser?.id ||
        l.submittedBy === currentUser?.id
    );
  }, [bankLogins, currentUser, isGlobalViewer]);

  const filteredLogins = useMemo(() => {
    return baseLogins.filter(l => {
      if (statusFilter !== 'All' && l.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const fields = [l.id, l.loginId, l.customerId, l.customerName, l.bankName, l.bankId, l.loanType, l.business];
        const matchesField = fields.some(f => String(f || '').toLowerCase().includes(q));
        const matchesMob = matchesMobileSearch(l.mobile, searchTerm);
        if (!matchesField && !matchesMob) return false;
      }
      return true;
    });
  }, [baseLogins, statusFilter, searchTerm]);

  const getLoginAmount = (l) => {
    if (l.status === 'Disbursed') {
      return toNumericAmount(l.disbursementDetails?.loanAmount || l.disbursedAmount || l.loanAmount);
    }
    return toNumericAmount(l.loanAmount);
  };

  const totalVolume = baseLogins.reduce((sum, l) => sum + getLoginAmount(l), 0);
  const disbursedLogins = baseLogins.filter(l => l.status === 'Disbursed');
  const disbursedVolume = disbursedLogins.reduce((sum, l) => sum + getLoginAmount(l), 0);
  const pendingLogins = baseLogins.filter(l => l.status === 'In Progress');
  const pendingVolume = pendingLogins.reduce((sum, l) => sum + getLoginAmount(l), 0);
  const rejectedLogins = baseLogins.filter(l => l.status === 'Rejected');
  const rejectedVolume = rejectedLogins.reduce((sum, l) => sum + getLoginAmount(l), 0);

  const handleExport = () => {
    const data = filteredLogins.map(l => ({
      'Login ID': l.id || l.loginId,
      'Customer ID': l.customerId || '-',
      'Customer Name': l.customerName,
      'Mobile': formatMobileNumber(l.mobile),
      'Bank Name': l.bankName || '-',
      'Loan Type': l.loanType || '-',
      'Amount (INR)': getLoginAmount(l),
      'Login Date': formatDate(l.loginDate || l.createdAt),
      'Submitted / RM': l.submittedByName || l.createdByName || l.assignedRMName || '-',
      'Status': l.status === 'In Progress' ? 'Pending (In Progress)' : l.status
    }));
    exportToCSV(data, 'rajalakshmy_performance_case_dispositions.csv');
  };

  const statusTabs = [
    { value: 'All', label: 'All', count: baseLogins.length },
    { value: 'In Progress', label: 'Pending', count: pendingLogins.length },
    { value: 'Disbursed', label: 'Disbursed', count: disbursedLogins.length },
    { value: 'Rejected', label: 'Rejected', count: rejectedLogins.length }
  ];

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            Performance &amp; Case Disposition Console
          </h2>
          <p className="text-xs text-gold-200/90 mt-1">
            Overview of all bank logins, pending files, disbursements, and rejections
          </p>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-semibold text-slate-500">Total Logins</span>
            <Award className="w-4 h-4 text-purple-700" />
          </div>
          <div className="text-2xl font-black text-slate-900">{baseLogins.length}</div>
          <span className="text-[10px] text-slate-500 block mt-0.5">Value: {formatCurrency(totalVolume)}</span>
        </div>

        <div className="rounded-2xl border border-emerald-300 bg-emerald-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-emerald-800">Disbursed</span>
            <CheckCircle className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-950">{disbursedLogins.length}</div>
          <span className="text-[10px] text-emerald-700 font-semibold block mt-0.5">
            {formatCurrency(disbursedVolume)} disbursed
          </span>
        </div>

        <div className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-amber-800">Pending (In Progress)</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-950">{pendingLogins.length}</div>
          <span className="text-[10px] text-amber-700 block mt-0.5">
            Pipeline: {formatCurrency(pendingVolume)}
          </span>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs font-bold text-rose-800">Rejected</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-950">{rejectedLogins.length}</div>
          <span className="text-[10px] text-rose-700 block mt-0.5">
            Value: {formatCurrency(rejectedVolume)}
          </span>
        </div>
      </div>

      {/* Filter and Control Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {statusTabs.map(tab => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                statusFilter === tab.value
                  ? 'bg-burgundy-900 text-white border-burgundy-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search customer, mobile, bank..."
              className="w-56 sm:w-64 rounded-xl border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-burgundy-800"
            />
          </div>
          {(statusFilter !== 'All' || searchTerm.trim()) && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('All');
                setSearchTerm('');
              }}
              className="flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Cases / Logins Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-6 py-3.5 bg-[#FAF6EF] border-b border-slate-200 text-xs font-bold text-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span>
            {isGlobalViewer
              ? `All Bank Login & Case Statuses (${serverTotalLogins})`
              : `My Bank Login & Case Statuses (${serverTotalLogins})`}
          </span>
          <span className="text-[11px] text-burgundy-900 font-semibold bg-burgundy-50 px-2.5 py-0.5 rounded-full border border-burgundy-200">
            {isGlobalViewer
              ? `Viewing All Staff Cases (${currentUser?.name} • ${currentUser?.role})`
              : `Staff: ${currentUser?.name} (${currentUser?.id} • ${currentUser?.role})`}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[760px]">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Login ID</th>
                <th className="px-4 py-3">Customer / Enterprise</th>
                <th className="px-4 py-3">Mobile Contact</th>
                <th className="px-4 py-3">Bank &amp; Loan Type</th>
                <th className="px-4 py-3">Loan Amount (₹)</th>
                <th className="px-4 py-3">Login Date</th>
                <th className="px-4 py-3">Submitted By</th>
                <th className="px-4 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedLogins.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-500">
                    <AlertCircle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-slate-700">No Records Found</div>
                    <div className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                      No bank login or case records match the selected status or search filter.
                    </div>
                  </td>
                </tr>
              ) : (
                paginatedLogins.map(item => (
                  <tr key={item.id || item.loginId} className="hover:bg-[#FAF6EF]/60 transition">
                    <td className="px-4 py-3 font-mono font-bold text-burgundy-900">
                      {item.id || item.loginId}
                      {item.customerId && (
                        <span className="block text-[10px] text-slate-400 font-normal">{item.customerId}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{item.customerName}</div>
                      {item.business && (
                        <div className="text-[11px] text-slate-500 truncate max-w-xs">{item.business}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-medium">{formatMobileNumber(item.mobile)}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{item.bankName || '-'}</div>
                      <div className="text-[11px] text-slate-500">{item.loanType || '-'}</div>
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900 text-sm">
                      {formatCurrency(getLoginAmount(item))}
                    </td>
                    <td className="px-4 py-3">{formatDate(item.loginDate || item.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-800">
                        {item.submittedByName || item.createdByName || item.assignedRMName || '-'}
                      </span>
                      {(item.submittedBy || item.createdBy || item.assignedRMId) && (
                        <span className="text-[10px] text-slate-400 font-mono block">
                          {item.submittedBy || item.createdBy || item.assignedRMId}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(item.status)}`}>
                        {item.status === 'In Progress' ? 'Pending' : item.status}
                      </span>
                      {item.status === 'Disbursed' && item.disbursementDetails?.disbursementDate && (
                        <div className="text-[10px] text-emerald-800 font-semibold mt-1">
                          On {formatDate(item.disbursementDetails.disbursementDate)}
                        </div>
                      )}
                      {item.status === 'Rejected' && item.rejectionRemarks && (
                        <div className="text-[10px] text-rose-700 italic mt-1 max-w-xs ml-auto">
                          "{item.rejectionRemarks}"
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalLogins}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="records"
        />
      </div>
    </div>
  );
};
