import React, { useState, useMemo, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import {
  CalendarCheck,
  PlusCircle,
  BarChart2,
  Users,
  RotateCcw,
  Filter,
  CheckCircle,
  Tag,
  Building,
  Layers,
  ChevronLeft,
  ChevronRight,
  History,
  RefreshCw,
  Download
} from 'lucide-react';
import { DailyActivityForm } from '../components/dailyActivities/DailyActivityForm';
import { Pagination } from '../components/common/Pagination';
import { FadeArc } from '../components/common/FadeArc';
import { NumberLifecycleModal } from '../components/common/NumberLifecycleModal';
import { formatDate, exportToCSV, formatMobileNumber, getISTDateISO } from '../utils/formatters';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const DailyActivitiesPage = () => {
  const location = useLocation();
  const { activities, customers, employees, refreshMenuData } = useCRM();
  const { currentUser } = useAuth();

  const isSalesManager = currentUser?.role === 'Sales Manager';

  const [activeTab, setActiveTab] = useState('form'); // 'form' | 'excel' | 'reports'
  const [trackingActivity, setTrackingActivity] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Reports Filter state: default to 'all' so users immediately see all contacts they have added!
  const [selectedEmp, setSelectedEmp] = useState(isSalesManager ? (currentUser?.id || 'All') : 'All');
  const [dateFilterMode, setDateFilterMode] = useState('all'); // 'all' | 'today' | 'month' | 'range'
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedSource, setSelectedSource] = useState('All');
  const [selectedType, setSelectedType] = useState('All'); // 'All' | 'known' | 'unknown'

  // Automatically apply incoming filter state from Dashboard navigation
  useEffect(() => {
    if (location.state) {
      if (location.state.activeTab !== undefined) {
        setActiveTab(location.state.activeTab);
      }
      if (location.state.dateFilterMode !== undefined) {
        setDateFilterMode(location.state.dateFilterMode);
      }
      if (location.state.startDate !== undefined) {
        setStartDate(location.state.startDate);
      }
      if (location.state.endDate !== undefined) {
        setEndDate(location.state.endDate);
      }
    }
  }, [location.state]);

  // Unified dataset of new_database activities (matches GET /api/daily-activities)
  const unifiedActivities = useMemo(() => {
    const isPrivileged = currentUser?.role === 'Admin' || currentUser?.role === 'Manager';
    const scopedActs = activities.filter(a =>
      isPrivileged ? true : (a.submittedBy === currentUser?.id || a.submittedByName === currentUser?.name)
    );
    return scopedActs.map(a => {
      const isKnown = a.customerType === 'known' || (!a.customerType && a.name && a.name !== 'Unknown / Lead');
      return {
        ...a,
        customerName: a.customerName || a.name || (isKnown ? 'Customer' : 'Unknown / Lead'),
        classifiedTo: a.classifiedTo || `Master Database - ${a.customerType === 'unknown' ? 'Unknown' : 'Known'}`
      };
    });
  }, [activities, currentUser]);

  // Total contacts added strictly by the current user
  const myTotalContactsCount = useMemo(() => {
    return activities.filter(a => a.submittedBy === currentUser?.id || a.submittedByName === currentUser?.name).length;
  }, [activities, currentUser]);

  // Filtered Activities based on UI filters
  const filteredActivities = useMemo(() => {
    const todayStr = getISTDateISO();
    const currentMonth = todayStr.slice(0, 7); // e.g. "2026-12"

    return unifiedActivities.filter(act => {
      // Employee filter (for non-Sales Manager)
      if (!isSalesManager && selectedEmp !== 'All' && act.submittedBy !== selectedEmp) {
        return false;
      }

      // Source filter
      if (selectedSource !== 'All' && act.source !== selectedSource) {
        return false;
      }

      // Classification (Known / Unknown) filter
      if (selectedType !== 'All') {
        const isUnknown = act.customerType === 'unknown' || String(act.classifiedTo || '').toLowerCase().includes('unknown');
        const normalizedType = isUnknown ? 'unknown' : 'known';
        if (normalizedType !== selectedType) return false;
      }

      // Date filter mode
      if (dateFilterMode === 'today') {
        if (act.submissionDate !== todayStr) return false;
      } else if (dateFilterMode === 'month') {
        if (!act.submissionDate?.startsWith(currentMonth)) return false;
      } else if (dateFilterMode === 'range') {
        if (startDate && act.submissionDate < startDate) return false;
        if (endDate && act.submissionDate > endDate) return false;
      }

      return true;
    });
  }, [unifiedActivities, isSalesManager, selectedEmp, selectedSource, selectedType, dateFilterMode, startDate, endDate]);

  const sourceCounts = {
    Bills: filteredActivities.filter(a => a.source === 'Bills').length,
    OpenSource: filteredActivities.filter(a => a.source === 'Open Source').length,
    Reference: filteredActivities.filter(a => a.source === 'Reference').length,
    Activities: filteredActivities.filter(a => a.source === 'Activities').length
  };

  // Server-side Pagination (15 items per page, calls API on page change)
  const {
    rows: paginatedActivities,
    totalItems: serverTotalActivities,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    loading,
    reload
  } = useServerPagination(api.dailyActivities.getAll, {
    pageSize: 15,
    enabled: activeTab === 'reports',
    params: {
      submittedBy: isSalesManager ? currentUser?.id : (selectedEmp !== 'All' ? selectedEmp : undefined),
      source: selectedSource !== 'All' ? selectedSource : undefined,
      customerType: selectedType !== 'All' ? selectedType : undefined,
      dateFilterMode,
      startDate: dateFilterMode === 'range' && startDate ? startDate : undefined,
      endDate: dateFilterMode === 'range' && endDate ? endDate : undefined
    },
    syncKey: activities.length,
    domains: ['activities', 'customers']
  });

  const handleResetFilters = () => {
    setDateFilterMode('all');
    setSelectedSource('All');
    setSelectedType('All');
    setStartDate('');
    setEndDate('');
    setCurrentPage(1);
  };

  return (
    <div className="space-y-6">
      {/* Tab Switcher */}
      <div className="flex items-center border-b border-slate-200 bg-white rounded-2xl px-2 sm:px-4 text-xs font-bold shadow-sm overflow-x-auto whitespace-nowrap">
        <button
          onClick={() => setActiveTab('form')}
          className={`py-3 px-4 border-b-2 transition flex items-center gap-2 ${
            activeTab === 'form'
              ? 'border-burgundy-800 text-burgundy-900 bg-[#FAF6EF]/50'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <PlusCircle className="w-4 h-4 text-burgundy-800" />
          <span>Single Field Entry Form</span>
        </button>

        <button
          onClick={() => setActiveTab('reports')}
          className={`py-3 px-4 border-b-2 transition flex items-center gap-2 ${
            activeTab === 'reports'
              ? 'border-burgundy-800 text-burgundy-900 bg-[#FAF6EF]/50'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          <BarChart2 className="w-4 h-4 text-blue-600" />
          <span>Activity Reports &amp; Logs ({myTotalContactsCount})</span>
        </button>

        <div className="ml-auto my-1.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const rowsToExport = filteredActivities.map((act, idx) => ({
                'Sl No': idx + 1,
                'Customer Name': act.customerName || '',
                'Mobile': formatMobileNumber(act.mobile),
                'Business': act.business || '',
                'Source': act.source || '',
                'Reference / Location': act.referenceFrom || act.location || '',
                'Submitted By': act.submittedByName || act.submittedBy || '',
                'Date': formatDate(act.submissionDate),
                'Time': act.submissionTime || '',
                'Database Target': act.classifiedTo || ''
              }));
              exportToCSV(rowsToExport, `Daily_Activities_${getISTDateISO()}.csv`);
            }}
            disabled={filteredActivities.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm transition cursor-pointer disabled:opacity-50"
            title="Export filtered activities to CSV"
          >
            <Download className="w-3.5 h-3.5 text-burgundy-800" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              setIsRefreshing(true);
              try {
                await Promise.all([reload(), refreshMenuData?.('/daily-activities')]);
              } finally {
                setIsRefreshing(false);
              }
            }}
            disabled={isRefreshing || loading}
            className="flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm transition cursor-pointer disabled:opacity-60"
            title="Refresh daily activities"
          >
            {(isRefreshing || loading) ? (
              <FadeArc className="w-3.5 h-3.5 text-burgundy-800" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-burgundy-800" />
            )}
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: FORM (kept mounted so switching tabs preserves form inputs & uploaded Excel preview) */}
      <div className={activeTab === 'form' ? '' : 'hidden'} hidden={activeTab !== 'form'}>
        <DailyActivityForm />
      </div>

      {/* TAB 2: REPORTS & AUDIT LOGS */}
      {activeTab === 'reports' && (
        <div className="space-y-6">
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Records (Filtered)</span>
              <span className="text-2xl font-black text-slate-900 mt-1 block">{filteredActivities.length}</span>
            </div>

            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 shadow-sm">
              <span className="text-[10px] uppercase font-bold text-blue-800 block">Source: 1. Bills</span>
              <span className="text-2xl font-black text-blue-900 mt-1 block">{sourceCounts.Bills}</span>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
              <span className="text-[10px] uppercase font-bold text-amber-800 block">Source: 2. Open Source</span>
              <span className="text-2xl font-black text-amber-900 mt-1 block">{sourceCounts.OpenSource}</span>
            </div>

            <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-4 shadow-sm">
              <span className="text-[10px] uppercase font-bold text-purple-800 block">Source: 3. Reference</span>
              <span className="text-2xl font-black text-purple-900 mt-1 block">{sourceCounts.Reference}</span>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 shadow-sm">
              <span className="text-[10px] uppercase font-bold text-emerald-800 block">Source: 4. Activities</span>
              <span className="text-2xl font-black text-emerald-900 mt-1 block">{sourceCounts.Activities}</span>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            {/* Quick Date Preset Pills (Today / This Month / Custom Range / All) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">Date Filter:</span>
                {[
                  { id: 'today', label: 'Today' },
                  { id: 'month', label: 'This Month' },
                  { id: 'all', label: 'All Time' }
                ].map(opt => {
                  const isActive = dateFilterMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        const todayIso = getISTDateISO();
                        setDateFilterMode(opt.id);
                        if (opt.id === 'today') {
                          setStartDate(todayIso);
                          setEndDate(todayIso);
                        } else if (opt.id === 'month') {
                          setStartDate(`${todayIso.slice(0, 7)}-01`);
                          setEndDate(todayIso);
                        } else if (opt.id === 'all') {
                          setStartDate('');
                          setEndDate('');
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        isActive
                          ? 'bg-burgundy-900 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={handleResetFilters}
                className="flex items-center gap-1.5 rounded-lg border border-rose-700 bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-xs font-bold shadow-sm transition cursor-pointer"
                title="Reset all filters to default"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Filters</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Custom Calendar From Date */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">From Date (Calendar)</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setStartDate(val);
                    const nextEnd = val && endDate && endDate < val ? val : endDate;
                    if (nextEnd !== endDate) setEndDate(nextEnd);
                    setDateFilterMode(val || nextEnd ? 'range' : 'all');
                  }}
                  className="w-full h-9 text-xs rounded-xl border border-slate-300 px-3 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-burgundy-800"
                />
              </div>

              {/* Custom Calendar To Date */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">To Date (Calendar)</label>
                <input
                  type="date"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    const clamped = startDate && val && val < startDate ? startDate : val;
                    setEndDate(clamped);
                    setDateFilterMode(startDate || clamped ? 'range' : 'all');
                  }}
                  className="w-full h-9 text-xs rounded-xl border border-slate-300 px-3 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-burgundy-800"
                />
              </div>

              {/* Source Filter */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Source Filter</label>
                <select
                  value={selectedSource}
                  onChange={(e) => setSelectedSource(e.target.value)}
                  className="w-full h-9 text-xs rounded-xl border border-slate-300 px-3 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-burgundy-800"
                >
                  <option value="All">All Sources</option>
                  <option value="Bills">Bills</option>
                  <option value="Open Source">Open Source</option>
                  <option value="Reference">Reference</option>
                  <option value="Activities">Activities</option>
                </select>
              </div>

              {/* Classification Filter (Known / Unknown) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Classification</label>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value)}
                  className="w-full h-9 text-xs rounded-xl border border-slate-300 px-3 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-burgundy-800"
                >
                  <option value="All">All (Known &amp; Unknown)</option>
                  <option value="known">Known Customer</option>
                  <option value="unknown">Unknown / Lead</option>
                </select>
              </div>
            </div>
          </div>

          {/* Activities Table */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
           
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700 min-w-[760px]">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 text-center w-16">Sl.No</th>
                    <th className="px-4 py-3">Customer Name</th>
                    <th className="px-4 py-3">Mobile Contact</th>
                    <th className="px-4 py-3">Business</th>
                    <th className="px-4 py-3">Source & Reference</th>
                    <th className="px-4 py-3">Submitted By</th>
                    <th className="px-4 py-3">Date & Time</th>
                    <th className="px-4 py-3">Database Target</th>
                    <th className="px-4 py-3 text-center">Tracking</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedActivities.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="px-4 py-8 text-center text-xs text-slate-400 italic">
                        No field submission records found matching your filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedActivities.map((act, index) => {
                      const slNo = (currentPage - 1) * itemsPerPage + index + 1;
                      return (
                        <tr key={act.id} className="hover:bg-[#FAF6EF]/60 transition">
                          <td className="px-4 py-3 text-center font-bold text-slate-700">{slNo}</td>
                          <td className="px-4 py-3 font-bold text-slate-900">{act.customerName || act.name || 'Customer'}</td>
                          <td className="px-4 py-3 font-mono font-medium">{formatMobileNumber(act.mobile)}</td>
                          <td className="px-4 py-3">{act.business || 'General Client'}</td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-800">{act.source}</span>
                            {act.referenceFrom && (
                              <span className="text-[10px] text-amber-900 block font-medium">
                                Ref: {act.referenceFrom}
                              </span>
                            )}
                            {(act.city || act.location) && (
                              <span className="text-[10px] text-emerald-800 block font-medium">
                                Loc: {act.city || act.location}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-800">{act.submittedByName}</span>
                            <span className="text-[10px] text-slate-400 font-mono block">{act.submittedBy}</span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-800">{formatDate(act.submissionDate)}</span>
                            <span className="text-[10px] text-slate-500 block">{act.submissionTime}</span>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                act.customerType === 'unknown' || String(act.classifiedTo || '').toLowerCase().includes('unknown')
                                  ? 'text-amber-800 bg-amber-50 border-amber-200'
                                  : 'text-emerald-800 bg-emerald-50 border-emerald-200'
                              }`}
                            >
                              {act.classifiedTo || `Master Database - ${act.customerType === 'unknown' ? 'Unknown' : 'Known'}`}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => setTrackingActivity(act)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:text-amber-900 transition cursor-pointer"
                              title="Track Flow & Audit Trail"
                            >
                              <History className="w-3.5 h-3.5" />
                              <span>Track</span>
                            </button>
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
              totalItems={serverTotalActivities}
              itemsPerPage={itemsPerPage}
              onPageChange={setCurrentPage}
              summaryLabel="records"
            />
          </div>
        </div>
      )}

      {/* Full Number Lifecycle & Audit Trail Modal */}
      <NumberLifecycleModal
        target={trackingActivity}
        onClose={() => setTrackingActivity(null)}
      />
    </div>
  );
};
