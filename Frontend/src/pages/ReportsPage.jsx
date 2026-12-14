import React, { useState, useMemo, useEffect } from 'react';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { Pagination } from '../components/common/Pagination';
import { NumberLifecycleModal } from '../components/common/NumberLifecycleModal';
import {
  BarChart3,
  Calendar,
  Download,
  Filter,
  Users,
  PhoneCall,
  CalendarCheck,
  Award,
  TrendingUp,
  PieChart as PieIcon,
  Layers,
  ArrowUpRight,
  Search,
  History
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';
import { formatCurrency, formatDate, exportToCSV, formatMobileNumber, matchesMobileSearch, getISTDateISO } from '../utils/formatters';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const ReportsPage = () => {
  const { customers, calls, activities, performanceCases, leads = [], bankLogins = [], employees } = useCRM();
  const { currentUser } = useAuth();

  const isSalesManager = currentUser?.role === 'Sales Manager';

  // Number Lifecycle Lookup State
  const [numberTrackQuery, setNumberTrackQuery] = useState('');
  const [trackingTarget, setTrackingTarget] = useState(null);

  // Filters
  const [datePreset, setDatePreset] = useState('this-month'); // 'today' | 'this-week' | 'this-month' | 'custom' | 'all'
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const activeDateRange = useMemo(() => {
    const todayIso = getISTDateISO();
    if (datePreset === 'today') {
      return { start: todayIso, end: todayIso };
    }
    if (datePreset === 'this-week') {
      const d = new Date(`${todayIso}T00:00:00`);
      const day = d.getDay();
      const diffToMonday = day === 0 ? 6 : day - 1;
      d.setDate(d.getDate() - diffToMonday);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayNum = String(d.getDate()).padStart(2, '0');
      return { start: `${y}-${m}-${dayNum}`, end: todayIso };
    }
    if (datePreset === 'this-month') {
      const [y, m] = todayIso.split('-');
      const lastDay = new Date(Number(y), Number(m), 0).getDate();
      return { start: `${y}-${m}-01`, end: `${y}-${m}-${String(lastDay).padStart(2, '0')}` };
    }
    if (datePreset === 'custom') {
      return { start: customStart || '', end: customEnd || '' };
    }
    return { start: '', end: '' };
  }, [datePreset, customStart, customEnd]);

  const matchesActiveDate = React.useCallback((rawDate) => {
    const { start, end } = activeDateRange;
    if (!start && !end) return true;
    if (!rawDate) return false;
    const s = String(rawDate).trim();
    let iso = '';
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      iso = s.slice(0, 10);
    } else if (/^\d{2}-\d{2}-\d{4}$/.test(s)) {
      const [dd, mm, yyyy] = s.split('-');
      iso = `${yyyy}-${mm}-${dd}`;
    } else {
      const parsed = new Date(s);
      if (!Number.isNaN(parsed.getTime())) {
        iso = parsed.toISOString().slice(0, 10);
      }
    }
    if (!iso) return false;
    if (start && iso < start) return false;
    if (end && iso > end) return false;
    return true;
  }, [activeDateRange]);

  // Scoped datasets for Sales Manager + active Date Filter
  const scopedActivities = useMemo(() => {
    const base = isSalesManager
      ? activities.filter(a => a.submittedBy === currentUser?.id || a.submittedByName === currentUser?.name)
      : activities;
    return base.filter(a => matchesActiveDate(a.submissionDate || a.createdAt || a.date));
  }, [activities, isSalesManager, currentUser, matchesActiveDate]);

  const scopedCases = useMemo(() => {
    const base = isSalesManager
      ? performanceCases.filter(c => c.submittedBy === currentUser?.id || c.submittedByName === currentUser?.name)
      : performanceCases;
    return base.filter(c => matchesActiveDate(c.caseDate || c.approvalDate || c.createdAt));
  }, [performanceCases, isSalesManager, currentUser, matchesActiveDate]);

  const scopedCustomers = useMemo(() => {
    const base = isSalesManager
      ? customers.filter(c =>
          c.submittedBy === currentUser?.id ||
          c.referenceFrom?.includes(currentUser?.name) ||
          c.assignedTo === currentUser?.id
        )
      : customers;
    return base.filter(c => matchesActiveDate(c.createdAt || c.lastCallDate));
  }, [customers, isSalesManager, currentUser, matchesActiveDate]);

  const scopedCalls = useMemo(() => {
    let base = calls;
    if (isSalesManager) {
      const custIds = new Set();
      scopedCustomers.forEach(c => {
        if (c.id) custIds.add(c.id);
        if (c.databaseId) custIds.add(c.databaseId);
        if (c.customerId) custIds.add(c.customerId);
      });
      base = calls.filter(c => (c.callerId || c.employeeId) === currentUser?.id || custIds.has(c.customerId) || custIds.has(c.databaseId));
    }
    return base.filter(c => matchesActiveDate(c.callDate || c.createdAt));
  }, [calls, scopedCustomers, isSalesManager, currentUser, matchesActiveDate]);

  const scopedEmployees = useMemo(() => {
    if (isSalesManager) {
      return employees.filter(e => e.id === currentUser?.id || e.name === currentUser?.name);
    }
    return employees;
  }, [employees, isSalesManager, currentUser]);

  // 1. Database breakdown (scoped)
  const oldKnown = scopedCustomers.filter(c => c.databaseType === 'old' && c.customerType === 'known').length;
  const oldUnknown = scopedCustomers.filter(c => c.databaseType === 'old' && c.customerType === 'unknown').length;
  const newKnown = scopedCustomers.filter(c => c.databaseType === 'new' && c.customerType === 'known').length;
  const newUnknown = scopedCustomers.filter(c => c.databaseType === 'new' && c.customerType === 'unknown').length;

  // 2. Source-wise submissions (scoped & date-filtered)
  const billsCount = isSalesManager
    ? scopedActivities.filter(a => a.source === 'Bills').length
    : scopedCustomers.filter(c => c.source === 'Bills').length;
  const openSourceCount = isSalesManager
    ? scopedActivities.filter(a => a.source === 'Open Source').length
    : scopedCustomers.filter(c => c.source === 'Open Source').length;
  const referenceCount = isSalesManager
    ? scopedActivities.filter(a => a.source === 'Reference').length
    : scopedCustomers.filter(c => c.source === 'Reference').length;

  const sourceChartData = [
    { name: '1. Bills', count: billsCount, fill: '#79091D' },
    { name: '2. Open Source', count: openSourceCount, fill: '#D9A52E' },
    { name: '3. Reference', count: referenceCount, fill: '#3B82F6' }
  ];

  // 3. Employee-wise breakdown
  const employeePerformanceReport = useMemo(() => {
    return scopedEmployees.map(emp => {
      const empCalls = scopedCalls.filter(c => c.employeeId === emp.id);
      const empActivities = scopedActivities.filter(a => a.submittedBy === emp.id);
      const empCases = scopedCases.filter(c => c.submittedBy === emp.id);
      const approvedCases = empCases.filter(c => c.status === 'Approved');
      const approvedAmount = approvedCases.reduce((sum, c) => sum + (c.caseAmount || 0), 0);

      return {
        id: emp.id,
        name: emp.name,
        role: emp.role,
        department: emp.department,
        totalCalls: empCalls.length,
        okCalls: empCalls.filter(c => c.outcome === 'OK').length,
        activitiesCount: empActivities.length,
        casesSubmitted: empCases.length,
        casesApproved: approvedCases.length,
        approvedAmount
      };
    }).sort((a, b) => b.approvedAmount - a.approvedAmount);
  }, [scopedEmployees, scopedCalls, scopedActivities, scopedCases]);

  const buildEmployeeMetricsRow = (emp) => {
    const empCalls = scopedCalls.filter(c => c.employeeId === emp.id || c.employeeName === emp.name);
    const empActivities = scopedActivities.filter(a => a.submittedBy === emp.id || a.submittedByName === emp.name);
    const empCases = scopedCases.filter(p => p.submittedBy === emp.id || p.submittedByName === emp.name);
    const approvedCases = empCases.filter(p => p.status === 'Approved');
    const approvedAmount = approvedCases.reduce((sum, p) => sum + (p.caseAmount || 0), 0);

    return {
      id: emp.id,
      name: emp.name,
      role: emp.role,
      department: emp.department,
      totalCalls: empCalls.length,
      okCalls: empCalls.filter(c => c.outcome === 'OK').length,
      activitiesCount: empActivities.length,
      casesSubmitted: empCases.length,
      casesApproved: approvedCases.length,
      approvedAmount
    };
  };

  // Server-side Pagination (15 employees per page, calls API on page change)
  const {
    rows: paginatedEmployeeReport,
    totalItems: serverTotalEmployeeReport,
    currentPage,
    setCurrentPage,
    itemsPerPage
  } = useServerPagination(api.users.getAll, {
    pageSize: 15,
    params: {
      search: isSalesManager ? currentUser?.id : undefined
    },
    syncKey: `${datePreset}:${customStart}:${customEnd}:${employees.length}:${calls.length}:${activities.length}:${performanceCases.length}`,
    domains: ['users', 'calls', 'activities', 'performance'],
    transform: (emps) => emps.map(buildEmployeeMetricsRow).sort((a, b) => b.approvedAmount - a.approvedAmount)
  });

  // Top 6 performers for Chart
  const topPerformersChart = employeePerformanceReport
    .filter(e => e.approvedAmount > 0 || e.totalCalls > 0)
    .slice(0, 6)
    .map(e => ({
      name: e.name.split(' ')[0],
      amountLakhs: Math.round(e.approvedAmount / 100000),
      calls: e.totalCalls
    }));

  const handleExportFullReport = () => {
    const data = employeePerformanceReport.map(e => ({
      "Employee ID": e.id,
      "Name": e.name,
      "Role": e.role,
      "Department": e.department,
      "Total Calls": e.totalCalls,
      "OK Outcomes": e.okCalls,
      "Daily Activities Sourced": e.activitiesCount,
      "Cases Filed": e.casesSubmitted,
      "Cases Approved": e.casesApproved,
      "Sanctioned Volume (₹)": e.approvedAmount
    }));
    exportToCSV(data, 'rajalakshmy_comprehensive_crm_report.csv');
  };

  const trackableMatches = useMemo(() => {
    const q = numberTrackQuery.trim().toLowerCase();
    if (!q) return [];
    const byMobile = new Map();
    const upsert = (item, stageLabel) => {
      const mob = String(item.mobile || '').replace(/\D/g, '').slice(-10);
      const key = mob || item.customerId || item.id;
      if (!key) return;
      const matches =
        (item.customerName || item.name || '').toLowerCase().includes(q) ||
        (item.customerId || item.id || '').toLowerCase().includes(q) ||
        (item.mobile && matchesMobileSearch(item.mobile, numberTrackQuery));
      if (!matches) return;
      const existing = byMobile.get(key);
      byMobile.set(key, {
        key,
        name: item.customerName || item.name || existing?.name || 'Unknown',
        mobile: item.mobile || existing?.mobile || '',
        customerId: item.isCustomer || stageLabel === 'Bank Login'
          ? (item.customerId || (item.id?.startsWith('RA-CUST') ? item.id : existing?.customerId))
          : existing?.customerId,
        latestStage: stageLabel,
        record: existing?.record || item
      });
    };

    (scopedCustomers || []).forEach(c => upsert(c, c.isCustomer ? 'Customer' : 'Database'));
    (scopedActivities || []).forEach(a => upsert(a, 'Field Activity'));
    if (!isSalesManager) {
      (leads || []).forEach(l => upsert(l, `Lead (${l.status || 'New'})`));
      (bankLogins || []).forEach(b => upsert(b, `Bank Login (${b.status || 'In Progress'})`));
    }

    return Array.from(byMobile.values()).slice(0, 8);
  }, [numberTrackQuery, scopedCustomers, scopedActivities, leads, bankLogins, isSalesManager]);

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-gold-300 text-xs font-bold uppercase tracking-wider flex-wrap">
            <BarChart3 className="w-4 h-4" />
            <span>Corporate Executive Intelligence</span>
            {isSalesManager && (
              <span className="bg-gold-500/20 text-gold-300 border border-gold-400/40 text-[10px] px-2 py-0.5 rounded-full font-extrabold">
                Personal Analytics Only
              </span>
            )}
          </div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            CRM Reports & Performance Analytics
          </h2>
          <p className="text-xs text-white/80 max-w-xl">
            {isSalesManager
              ? `Displaying field lead source attribution, customer database counts, and performance conversions generated exclusively by ${currentUser?.name}.`
              : 'Detailed employee calling productivity, field lead source attribution, database composition, and case sanction leaderboards.'}
          </p>
        </div>

        <button
          onClick={handleExportFullReport}
          className="flex items-center gap-2 rounded-xl bg-gold-500 hover:bg-gold-600 px-5 py-2.5 text-xs font-bold text-amber-950 shadow-md transition self-start md:self-center"
        >
          <Download className="w-4 h-4" />
          <span>Export Master CSV Report</span>
        </button>
      </div>

      {/* End-to-End Number Lifecycle Lookup */}
      <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50/70 via-white to-[#FAF6EF] p-4 shadow-sm space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-900 border border-amber-200">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Track Any Number Lifecycle & Audit Trail</h3>
              <p className="text-[11px] text-slate-500">
                Search by 10-digit mobile number, Customer Name, or Customer ID to view who created, called, changed statuses, assigned, logged into bank, disbursed, or rejected (with dates & reasons).
              </p>
            </div>
          </div>

          <div className="relative w-full md:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              placeholder="Search mobile number, name, or ID..."
              value={numberTrackQuery}
              onChange={(e) => setNumberTrackQuery(e.target.value)}
              className="w-full h-9 rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-800 focus:outline-none focus:border-burgundy-800 focus:ring-1 focus:ring-burgundy-800"
            />
          </div>
        </div>

        {numberTrackQuery.trim() && (
          <div className="border-t border-amber-200/60 pt-3">
            {trackableMatches.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No matching contact or number found.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {trackableMatches.map(m => (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setTrackingTarget(m.record)}
                    className="text-left rounded-xl border border-slate-200 bg-white hover:border-burgundy-400 hover:bg-burgundy-50/40 px-3 py-2 transition shadow-2xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{m.name}</div>
                      <div className="text-[11px] font-mono text-slate-600">{formatMobileNumber(m.mobile)}</div>
                      <div className="text-[10px] font-semibold text-burgundy-800 truncate">
                        {m.customerId ? `${m.customerId} • ` : ''}{m.latestStage}
                      </div>
                    </div>
                    <History className="w-4 h-4 text-amber-700 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Date Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mr-1">Timeframe:</span>
          {[
            { id: 'today', label: 'Today' },
            { id: 'this-week', label: 'This Week' },
            { id: 'this-month', label: 'This Month' },
            { id: 'custom', label: 'Custom Date Range' },
            { id: 'all', label: 'All Time' }
          ].map(p => (
            <button
              key={p.id}
              onClick={() => setDatePreset(p.id)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition ${
                datePreset === p.id
                  ? 'bg-burgundy-900 text-white border-burgundy-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={customStart}
              onChange={(e) => {
                const val = e.target.value;
                setCustomStart(val);
                if (val && customEnd && customEnd < val) {
                  setCustomEnd(val);
                }
              }}
              className="rounded-lg border border-slate-300 py-1 px-2"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              min={customStart || undefined}
              value={customEnd}
              onChange={(e) => {
                const val = e.target.value;
                setCustomEnd(customStart && val && val < customStart ? customStart : val);
              }}
              className="rounded-lg border border-slate-300 py-1 px-2"
            />
          </div>
        )}
      </div>

      {/* Grid: Database Split & Source Attribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Database Split Matrix (6 cols) */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
          <div className="pb-3 border-b border-slate-100">
            <h4 className="text-sm font-bold text-slate-900 font-corporate">
              Database Composition (Old vs New & Known vs Unknown)
            </h4>
            <p className="text-xs text-slate-500">Live counts across all 4 customer database partitions</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl border border-burgundy-200 bg-burgundy-50/40">
              <span className="text-[10px] font-bold uppercase text-burgundy-900 block">Old Known Customers</span>
              <span className="text-2xl font-black text-burgundy-950">{oldKnown}</span>
              <span className="text-[10px] text-slate-500 block mt-0.5">Established KYC accounts</span>
            </div>

            <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40">
              <span className="text-[10px] font-bold uppercase text-amber-900 block">Old Unknown Customers</span>
              <span className="text-2xl font-black text-amber-950">{oldUnknown}</span>
              <span className="text-[10px] text-slate-500 block mt-0.5">Unverified legacy contacts</span>
            </div>

            <div className="p-4 rounded-xl border border-gold-300 bg-gold-50/40">
              <span className="text-[10px] font-bold uppercase text-amber-950 block">New Known Customers</span>
              <span className="text-2xl font-black text-amber-950">{newKnown}</span>
              <span className="text-[10px] text-slate-500 block mt-0.5">Fresh field verified leads</span>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <span className="text-[10px] font-bold uppercase text-slate-600 block">New Unknown Customers</span>
              <span className="text-2xl font-black text-slate-900">{newUnknown}</span>
              <span className="text-[10px] text-slate-500 block mt-0.5">Bulk Excel & open intake</span>
            </div>
          </div>

          <div className="flex items-center justify-between p-3 rounded-xl bg-[#FAF6EF] border border-[#E8E1D5] text-xs">
            <span className="font-bold text-slate-700">Total System Customers:</span>
            <span className="font-black text-burgundy-900 text-base">{scopedCustomers.length} Contacts</span>
          </div>
        </div>

        {/* Source-wise Submissions Bar Chart (6 cols) */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm flex flex-col justify-between">
          <div className="pb-3 border-b border-slate-100">
            <h4 className="text-sm font-bold text-slate-900 font-corporate">
              Source-wise Lead Distribution
            </h4>
            <p className="text-xs text-slate-500">Intake volume by Bills, Open Source, and Reference</p>
          </div>

          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sourceChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1ECE1" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val) => [`${val} Contacts`, 'Total']}
                  contentStyle={{ backgroundColor: '#fff', borderRadius: '12px', fontSize: '12px' }}
                />
                <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={36}>
                  {sourceChartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center text-xs pt-2 border-t border-slate-100">
            <span className="text-burgundy-900 font-bold">Bills: {billsCount}</span>
            <span className="text-amber-800 font-bold">Open Source: {openSourceCount}</span>
            <span className="text-blue-800 font-bold">Reference: {referenceCount}</span>
          </div>
        </div>
      </div>

      {/* Employee Productivity & Case Approval Leaderboard */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 sm:px-6 py-4 bg-[#FAF6EF] border-b border-slate-200">
          <div>
            <h4 className="text-sm font-bold text-burgundy-900 font-corporate">
              Employee Performance & Case Approval Leaderboard ({serverTotalEmployeeReport || employeePerformanceReport.length} Personnel)
            </h4>
            <p className="text-xs text-slate-500">
              Comprehensive report detailing telecalls made, field activities sourced, and sanctioned case portfolio.
            </p>
          </div>
          <span className="text-xs font-semibold text-slate-400">Ranked by Sanctioned Volume</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[800px]">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Rank / ID</th>
                <th className="px-4 py-3">Employee Name</th>
                <th className="px-4 py-3">Role & Department</th>
                <th className="px-4 py-3 text-center">Total Calls</th>
                <th className="px-4 py-3 text-center">OK Outcomes</th>
                <th className="px-4 py-3 text-center">Field Activities</th>
                <th className="px-4 py-3 text-center">Cases Approved / Filed</th>
                <th className="px-4 py-3 text-right">Approved Amount (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedEmployeeReport.map((emp, idx) => {
                const rank = (currentPage - 1) * itemsPerPage + idx + 1;
                return (
                  <tr key={emp.id} className="hover:bg-[#FAF6EF]/60 transition">
                    <td className="px-4 py-3 font-mono font-bold text-burgundy-900">
                      #{rank} <span className="text-slate-400 font-normal">({emp.id})</span>
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900">{emp.name}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-800">{emp.role}</span>
                      <span className="text-[10px] text-slate-400 block">{emp.department}</span>
                    </td>
                    <td className="px-4 py-3 text-center font-bold text-slate-900">{emp.totalCalls}</td>
                    <td className="px-4 py-3 text-center">
                      <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {emp.okCalls}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center font-semibold text-slate-700">{emp.activitiesCount}</td>
                    <td className="px-4 py-3 text-center">
                      <span className="font-bold text-emerald-800">{emp.casesApproved}</span>
                      <span className="text-slate-400"> / {emp.casesSubmitted}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-extrabold text-sm text-slate-900">
                      {formatCurrency(emp.approvedAmount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Reusable Pagination */}
        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalEmployeeReport}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="staff performance rankings"
        />
      </div>

      {/* Full Number Lifecycle & Audit Trail Modal */}
      <NumberLifecycleModal
        target={trackingTarget}
        onClose={() => setTrackingTarget(null)}
      />
    </div>
  );
};
