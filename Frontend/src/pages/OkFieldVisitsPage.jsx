import React, { useState, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { CheckCircle2, MapPin, Search, Eye, Users, RotateCcw, FileCheck2 } from 'lucide-react';
import { Pagination } from '../components/common/Pagination';
import { CustomerDetailModal } from '../components/customers/CustomerDetailModal';
import { DocsCollectedConfirmModal } from '../components/common/DocsCollectedConfirmModal';
import { formatDate, formatMobileNumber, getStatusBadgeClass } from '../utils/formatters';
import { resolveContactFlowStatus } from '../utils/contactFlow';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const OkFieldVisitsPage = () => {
  const location = useLocation();
  const { customers, bankLogins = [], leads = [], updateCustomer } = useCRM();
  const { showToast } = useAuth();

  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'OK' | 'Field Visit'
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [confirmDocsTarget, setConfirmDocsTarget] = useState(null);
  const [docUpdateCounter, setDocUpdateCounter] = useState(0);

  const handleMarkDocsCollected = async (item) => {
    await updateCustomer(item.id, { docCollectionStatus: 'Documents Collected' });
    setDocUpdateCounter(c => c + 1);
    setConfirmDocsTarget(null);
    showToast(`Marked documents collected for ${item.name || item.mobile}`, 'success');
  };

  useEffect(() => {
    if (location.state?.statusFilter) {
      setStatusFilter(location.state.statusFilter);
    }
  }, [location.state]);

  const okCount = useMemo(
    () => customers.filter(c => c.callingStatus === 'OK').length,
    [customers]
  );
  const fieldVisitCount = useMemo(
    () => customers.filter(c => c.callingStatus === 'Field Visit').length,
    [customers]
  );
  const totalPositiveCount = okCount + fieldVisitCount;

  const {
    rows: paginatedContacts,
    totalItems: serverTotalContacts,
    currentPage,
    setCurrentPage,
    itemsPerPage
  } = useServerPagination(api.customers.getAll, {
    pageSize: 15,
    params: {
      callingStatus: statusFilter === 'All' ? 'ok_field_visit' : statusFilter,
      search: searchTerm.trim() || undefined
    },
    syncKey: `${customers.length}:${bankLogins.length}:${docUpdateCounter}`
  });

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-gold-300">
            Admin &amp; Ops Overview
          </span>
          <h2 className="text-xl md:text-2xl font-extrabold text-white font-corporate mt-0.5">
            OK &amp; Field Visit Contacts
          </h2>
          <p className="text-xs text-rose-100/90 mt-1">
            Complete details of all contacts marked as OK or Field Visit, including who created and who actioned each contact.
          </p>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter('All')}
          className={`rounded-2xl p-4 border text-left transition cursor-pointer ${
            statusFilter === 'All'
              ? 'bg-burgundy-50 border-burgundy-900 ring-2 ring-burgundy-900/20 shadow-sm'
              : 'bg-white border-slate-200 hover:border-burgundy-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">Total OK &amp; Field Visit</span>
            <Users className="w-5 h-5 text-burgundy-900" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">{totalPositiveCount}</div>
          <p className="text-[11px] text-slate-500 mt-0.5">All positive &amp; visit contacts</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('OK')}
          className={`rounded-2xl p-4 border text-left transition cursor-pointer ${
            statusFilter === 'OK'
              ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-500/20 shadow-sm'
              : 'bg-white border-slate-200 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">OK Contacts</span>
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-950 mt-2">{okCount}</div>
          <p className="text-[11px] text-emerald-700 mt-0.5">Interested / positive contacts</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Field Visit')}
          className={`rounded-2xl p-4 border text-left transition cursor-pointer ${
            statusFilter === 'Field Visit'
              ? 'bg-purple-50 border-purple-600 ring-2 ring-purple-500/20 shadow-sm'
              : 'bg-white border-slate-200 hover:border-purple-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-purple-800">Field Visit Contacts</span>
            <MapPin className="w-5 h-5 text-purple-600" />
          </div>
          <div className="text-2xl font-black text-purple-950 mt-2">{fieldVisitCount}</div>
          <p className="text-[11px] text-purple-700 mt-0.5">Contacts scheduled for field visit</p>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'All', label: `All (${totalPositiveCount})` },
            { id: 'OK', label: `OK (${okCount})` },
            { id: 'Field Visit', label: `Field Visit (${fieldVisitCount})` }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-burgundy-900 text-white border-burgundy-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search name, mobile, created by, actioned by..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-1.5 pl-8 pr-3 focus:outline-none focus:border-burgundy-800"
            />
          </div>
          {(statusFilter !== 'All' || searchTerm) && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter('All');
                setSearchTerm('');
              }}
              className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Contacts Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[980px]">
            <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-slate-700 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Sl.No</th>
                <th className="px-4 py-3">Contact Name</th>
                <th className="px-4 py-3">Mobile Number</th>
                <th className="px-4 py-3">Business &amp; Source</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Created By</th>
                <th className="px-4 py-3">Actioned By</th>
                <th className="px-4 py-3">Call Status</th>
                <th className="px-4 py-3">Docs &amp; Bank Flow</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedContacts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-xs text-slate-400 italic">
                    No OK or Field Visit contacts found matching your filters.
                  </td>
                </tr>
              ) : (
                paginatedContacts.map((item, idx) => {
                  const slNo = (currentPage - 1) * itemsPerPage + idx + 1;
                  const createdByLabel = item.submittedByName || item.createdByName || 'Database Import';
                  const createdDateLabel = item.submissionDate || item.createdAt;
                  const actionedByLabel = item.actionedByName || item.assignedName || item.lastActionedByName || '-';
                  const flow = resolveContactFlowStatus(item, bankLogins, leads);

                  return (
                    <tr key={item.id} className="hover:bg-[#FAF6EF]/60 transition">
                      <td className="px-4 py-3 font-semibold text-slate-700">{slNo}</td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{item.name || 'Unnamed Contact'}</div>
                        <div className="flex items-center gap-1.5 text-[10px] font-mono mt-0.5">
                          <span className="text-slate-400">{item.databaseId || item.id}</span>
                          {item.customerId && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                              {item.customerId}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">
                        {formatMobileNumber(item.mobile)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{item.business || 'General Client'}</div>
                        <div className="text-[10px] text-slate-400">
                          {item.source || 'Direct Base'}
                          {item.referenceFrom ? ` • Ref: ${item.referenceFrom}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{item.location || item.city || '-'}</div>
                        {item.state && <div className="text-[10px] text-slate-400">{item.state}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{createdByLabel}</div>
                        <div className="text-[10px] text-slate-400">
                          {item.submittedBy ? `${item.submittedBy}` : ''}
                          {createdDateLabel ? ` • ${formatDate(createdDateLabel)}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{actionedByLabel}</div>
                        <div className="text-[10px] text-slate-400">
                          {item.actionedBy ? `${item.actionedBy}` : ''}
                          {item.lastCallDate ? ` • ${formatDate(item.lastCallDate)}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(item.callingStatus)}`}>
                          {item.callingStatus}
                        </span>
                        {(item.reminderRemark || item.remarks) && (
                          <div className="text-[10px] text-slate-600 mt-1 max-w-[200px] truncate" title={item.reminderRemark || item.remarks}>
                            {item.reminderRemark || item.remarks}
                          </div>
                        )}
                        {item.reminderDate && (
                          <div className="text-[10px] text-purple-700 font-semibold mt-0.5">
                            Visit Date: {formatDate(item.reminderDate)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold border ${flow.tone}`}>
                          {flow.label}
                        </span>
                        {flow.subtext && (
                          <div className="text-[10px] text-slate-500 mt-1 max-w-[180px] truncate" title={flow.subtext}>
                            {flow.subtext}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          {flow.canMarkCollected && (
                            <button
                              type="button"
                              onClick={() => setConfirmDocsTarget(item)}
                              className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 px-2.5 py-1 text-[11px] font-bold text-teal-800 transition cursor-pointer"
                              title="Mark Documents as Collected"
                            >
                              <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Docs Collected</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedCustomer(item)}
                            className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition cursor-pointer"
                            title="View Complete Contact Details"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0 text-burgundy-800" />
                            <span>View</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalContacts}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="contacts"
        />
      </div>

      {selectedCustomer && (
        <CustomerDetailModal
          customer={selectedCustomer}
          onClose={() => setSelectedCustomer(null)}
        />
      )}

      <DocsCollectedConfirmModal
        target={confirmDocsTarget}
        onCancel={() => setConfirmDocsTarget(null)}
        onConfirm={handleMarkDocsCollected}
      />
    </div>
  );
};
