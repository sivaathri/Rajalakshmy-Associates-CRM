import React, { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { CheckCircle2, MapPin, Search, Eye, Users, RotateCcw, RefreshCw, PhoneOff, XCircle, Clock } from 'lucide-react';
import { Pagination } from '../components/common/Pagination';
import { FadeArc } from '../components/common/FadeArc';
import { NumberLifecycleModal } from '../components/common/NumberLifecycleModal';
import { formatDate, formatMobileNumber, getStatusBadgeClass } from '../utils/formatters';
import { resolveContactFlowStatus } from '../utils/contactFlow';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';
import { subscribeLiveDomains } from '../utils/liveSync';

export const OkFieldVisitsPage = () => {
  const location = useLocation();
  const { customers, bankLogins = [], leads = [], refreshMenuData } = useCRM();

  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'OK' | 'Field Visit' | 'Not Attend' | 'No Need' | 'Reminder'
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [counts, setCounts] = useState({ ok: 0, fieldVisit: 0, notAttend: 0, noNeed: 0, reminder: 0, total: 0 });
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (location.state?.statusFilter) {
      setStatusFilter(location.state.statusFilter);
    }
  }, [location.state]);

  const loadCounts = useCallback(async () => {
    try {
      const res = await api.customers.getAll({ callingStatus: 'ok_field_visit' });
      if (res?.success && Array.isArray(res.data)) {
        const ok = res.data.filter(c => c.callingStatus === 'OK').length;
        const fieldVisit = res.data.filter(c => c.callingStatus === 'Field Visit').length;
        const notAttend = res.data.filter(c => c.callingStatus === 'Not Attend').length;
        const noNeed = res.data.filter(c => c.callingStatus === 'No Need').length;
        const reminder = res.data.filter(c => c.callingStatus === 'Reminder').length;
        setCounts({ ok, fieldVisit, notAttend, noNeed, reminder, total: ok + fieldVisit + notAttend + noNeed + reminder });
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadCounts();
  }, [loadCounts, customers.length]);

  useEffect(() => {
    let timer = null;
    const unsub = subscribeLiveDomains(['customers'], () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadCounts(), 150);
    });
    return () => {
      if (timer) clearTimeout(timer);
      unsub();
    };
  }, [loadCounts]);

  const okCount = counts.ok || customers.filter(c => c.callingStatus === 'OK').length;
  const fieldVisitCount = counts.fieldVisit || customers.filter(c => c.callingStatus === 'Field Visit').length;
  const notAttendCount = counts.notAttend || customers.filter(c => c.callingStatus === 'Not Attend').length;
  const noNeedCount = counts.noNeed || customers.filter(c => c.callingStatus === 'No Need').length;
  const reminderCount = counts.reminder || customers.filter(c => c.callingStatus === 'Reminder').length;
  const totalPositiveCount = okCount + fieldVisitCount + notAttendCount + noNeedCount + reminderCount;

  const {
    rows: paginatedContacts,
    totalItems: serverTotalContacts,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    loading,
    reload
  } = useServerPagination(api.customers.getAll, {
    pageSize: 15,
    params: {
      callingStatus: statusFilter === 'All' ? 'ok_field_visit' : statusFilter,
      search: searchTerm.trim() || undefined
    },
    syncKey: `${customers.length}:${bankLogins.length}`,
    domains: ['customers', 'bankLogins', 'leads']
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([
        reload(),
        loadCounts(),
        refreshMenuData?.('/bank-logins')
      ]);
    } finally {
      setIsRefreshing(false);
    }
  };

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

        <button
          type="button"
          onClick={handleRefresh}
          disabled={isRefreshing || loading}
          className="inline-flex items-center gap-2 self-start sm:self-center rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2 text-xs font-bold text-white shadow-sm transition cursor-pointer disabled:opacity-60"
          title="Refresh contacts and live statuses"
        >
          {(isRefreshing || loading) ? (
            <FadeArc className="w-4 h-4 text-gold-300" />
          ) : (
            <RefreshCw className="w-4 h-4 text-gold-300" />
          )}
          <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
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
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">All Contacts</span>
            <Users className="w-4 h-4 text-burgundy-900" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2">{totalPositiveCount}</div>
          <p className="text-[10px] text-slate-500 mt-0.5">All actioned contacts</p>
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
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">OK</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-950 mt-2">{okCount}</div>
          <p className="text-[10px] text-emerald-700 mt-0.5">Interested contacts</p>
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
            <span className="text-[11px] font-bold uppercase tracking-wider text-purple-800">Field Visit</span>
            <MapPin className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-2xl font-black text-purple-950 mt-2">{fieldVisitCount}</div>
          <p className="text-[10px] text-purple-700 mt-0.5">Scheduled visits</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Not Attend')}
          className={`rounded-2xl p-4 border text-left transition cursor-pointer ${
            statusFilter === 'Not Attend'
              ? 'bg-blue-50 border-blue-600 ring-2 ring-blue-500/20 shadow-sm'
              : 'bg-white border-slate-200 hover:border-blue-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800">Not Attend</span>
            <PhoneOff className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black text-blue-950 mt-2">{notAttendCount}</div>
          <p className="text-[10px] text-blue-700 mt-0.5">Unanswered calls</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('No Need')}
          className={`rounded-2xl p-4 border text-left transition cursor-pointer ${
            statusFilter === 'No Need'
              ? 'bg-rose-50 border-rose-600 ring-2 ring-rose-500/20 shadow-sm'
              : 'bg-white border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">No Need</span>
            <XCircle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-950 mt-2">{noNeedCount}</div>
          <p className="text-[10px] text-rose-700 mt-0.5">Not interested</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('Reminder')}
          className={`rounded-2xl p-4 border text-left transition cursor-pointer ${
            statusFilter === 'Reminder'
              ? 'bg-amber-50 border-amber-600 ring-2 ring-amber-500/20 shadow-sm'
              : 'bg-white border-slate-200 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Reminder</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-950 mt-2">{reminderCount}</div>
          <p className="text-[10px] text-amber-700 mt-0.5">Follow-up reminders</p>
        </button>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'All', label: `All (${totalPositiveCount})` },
            { id: 'OK', label: `OK (${okCount})` },
            { id: 'Field Visit', label: `Field Visit (${fieldVisitCount})` },
            { id: 'Not Attend', label: `Not Attend (${notAttendCount})` },
            { id: 'No Need', label: `No Need (${noNeedCount})` },
            { id: 'Reminder', label: `Reminder (${reminderCount})` }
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
              className="flex items-center gap-1 rounded-xl border border-rose-700 bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition cursor-pointer"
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
                        <button
                          type="button"
                          onClick={() => setSelectedCustomer(item)}
                          className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition cursor-pointer"
                          title="View Full Lifecycle & Audit Trail"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0 text-burgundy-800" />
                          <span>View</span>
                        </button>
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
          loading={loading}
          summaryLabel="contacts"
        />
      </div>

      <NumberLifecycleModal
        target={selectedCustomer}
        onClose={() => setSelectedCustomer(null)}
      />
    </div>
  );
};
