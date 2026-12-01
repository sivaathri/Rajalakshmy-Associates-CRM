import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import * as XLSX from 'xlsx';
import {
  Search,
  Filter,
  Download,
  Plus,
  PhoneCall,
  Eye,
  Database,
  Calendar,
  MapPin,
  Tag,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Layers,
  User,
  UserCheck,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  X,
  Printer
} from 'lucide-react';
import { formatDate, getStatusBadgeClass, exportToCSV, formatMobileNumber, matchesMobileSearch, formatDateDDMMYYYY } from '../utils/formatters';
import { CustomerDetailModal } from '../components/customers/CustomerDetailModal';
import { AddDatabaseRecordModal } from '../components/database/AddDatabaseRecordModal';
import { Pagination } from '../components/common/Pagination';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const CustomerDatabasePage = () => {
  const { dbType: routeDb, custType: routeType } = useParams();
  const { customers = [] } = useCRM();
  const { currentUser, showToast } = useAuth();

  // 1. Step 1: Database selection (null | 'old' | 'new')
  const [selectedDb, setSelectedDb] = useState(() => {
    if (routeDb && (routeDb.toLowerCase() === 'old' || routeDb.toLowerCase() === 'new')) {
      return routeDb.toLowerCase();
    }
    return 'old';
  });

  // 2. Step 2: Classification selection (null | 'known' | 'unknown')
  const [selectedType, setSelectedType] = useState(() => {
    if (routeType && (routeType.toLowerCase() === 'known' || routeType.toLowerCase() === 'unknown')) {
      return routeType.toLowerCase();
    }
    return 'known';
  });

  // Enforce rule: Classification cannot be selected without selecting Database first
  useEffect(() => {
    if (!selectedDb && selectedType) {
      setSelectedType(null);
    }
  }, [selectedDb, selectedType]);

  // 3. Step 3: Date Range Filter
  const [datePreset, setDatePreset] = useState('all'); // 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'last30' | 'custom'
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Handle Preset Date Range Selection
  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'yesterday') {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      const yStr = y.toISOString().split('T')[0];
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'week') {
      const startOfWeek = new Date();
      const day = startOfWeek.getDay() || 7;
      startOfWeek.setDate(startOfWeek.getDate() - day + 1);
      setStartDate(startOfWeek.toISOString().split('T')[0]);
      setEndDate(todayStr);
    } else if (preset === 'month') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(startOfMonth.toISOString().split('T')[0]);
      setEndDate(todayStr);
    } else if (preset === 'last30') {
      const past30 = new Date();
      past30.setDate(past30.getDate() - 30);
      setStartDate(past30.toISOString().split('T')[0]);
      setEndDate(todayStr);
    }
  };

  // Search & Status filters
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedState, setSelectedState] = useState('All');
  const [selectedCallingStatus, setSelectedCallingStatus] = useState('All');
  const [selectedSource, setSelectedSource] = useState('All');

  const fetchDatabasePage = useMemo(() => {
    if (selectedDb === 'new') return api.database.getNew;
    if (selectedDb === 'old') return api.database.getOld;
    return api.customers.getAll;
  }, [selectedDb]);

  const {
    rows: paginatedData,
    totalItems: serverTotalRecords,
    currentPage,
    setCurrentPage,
    itemsPerPage
  } = useServerPagination(fetchDatabasePage, {
    pageSize: 15,
    params: {
      databaseType: selectedDb || 'all',
      customerType: selectedType || 'all',
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      search: searchTerm.trim() || undefined,
      state: selectedState !== 'All' ? selectedState : undefined,
      callingStatus: selectedCallingStatus !== 'All' && selectedDb !== 'new' ? selectedCallingStatus : undefined,
      source: selectedSource !== 'All' ? selectedSource : undefined
    },
    syncKey: `${selectedDb || 'all'}:${customers.length}`
  });

  // Modals
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Partition Counts
  const oldKnownCount = useMemo(() => customers.filter(c => c.databaseType === 'old' && c.customerType === 'known').length, [customers]);
  const oldUnknownCount = useMemo(() => customers.filter(c => c.databaseType === 'old' && c.customerType === 'unknown').length, [customers]);
  const newKnownCount = useMemo(() => customers.filter(c => c.databaseType === 'new' && c.customerType === 'known').length, [customers]);
  const newUnknownCount = useMemo(() => customers.filter(c => c.databaseType === 'new' && c.customerType === 'unknown').length, [customers]);

  const oldTotalCount = oldKnownCount + oldUnknownCount;
  const newTotalCount = newKnownCount + newUnknownCount;

  // Filtered dataset
  const filteredCustomers = useMemo(() => {
    return customers.filter(c => {
      // 1. Database Partition filter
      if (selectedDb && c.databaseType !== selectedDb) {
        return false;
      }

      // 2. Classification filter
      if (selectedType && c.customerType !== selectedType) {
        return false;
      }

      // 3. Calendar Date Range filter
      if (startDate || endDate) {
        // Resolve date signal from customer record (createdAt, createdDate, date, or lastCallDate)
        const recDate = c.createdAt || c.createdDate || c.date || c.lastCallDate || '';
        const isoMatch = String(recDate).slice(0, 10);
        if (isoMatch) {
          if (startDate && isoMatch < startDate) return false;
          if (endDate && isoMatch > endDate) return false;
        }
      }

      // 4. Role restrictions (standard CRM policy)
      if (currentUser?.role === 'RM') {
        const isOpenShared = c.callingStatus === 'Not Attend' || c.callingStatus === 'No Need';
        const isFresh = (c.callingStatus === 'Pending' || !c.callingStatus) && (!c.assignedTo || c.assignedTo === currentUser.id);
        const isMine = c.assignedTo === currentUser.id || c.actionedBy === currentUser.id;
        if (!isFresh && !isMine && !isOpenShared) {
          return false;
        }
      }

      if (
        currentUser?.role === 'Sales Manager' &&
        c.submittedBy !== currentUser.id &&
        !c.referenceFrom?.includes(currentUser.name) &&
        c.assignedTo !== currentUser.id
      ) {
        return false;
      }

      // 5. Universal Search
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchesName = c.name && c.name.toLowerCase().includes(q);
        const matchesMobile = matchesMobileSearch(c.mobile, searchTerm);
        const matchesBusiness = c.business && c.business.toLowerCase().includes(q);
        const matchesLocation = (c.location && c.location.toLowerCase().includes(q)) || (c.city && c.city.toLowerCase().includes(q));
        if (!matchesName && !matchesMobile && !matchesBusiness && !matchesLocation) return false;
      }

      // 6. Sub-filters
      if (selectedState !== 'All' && c.state !== selectedState) return false;
      if (selectedCallingStatus !== 'All' && c.databaseType !== 'new' && c.callingStatus !== selectedCallingStatus) return false;
      if (selectedSource !== 'All' && c.source !== selectedSource) return false;

      return true;
    });
  }, [customers, selectedDb, selectedType, startDate, endDate, currentUser, searchTerm, selectedState, selectedCallingStatus, selectedSource]);

  // Generate standardized export payload
  const getExportData = () => {
    return filteredCustomers.map((c, idx) => ({
      "Sl No": idx + 1,
      "Customer ID": c.customerId || c.id || '-',
      "Contact Name": c.name || '-',
      "Mobile Number": formatMobileNumber(c.mobile),
      "Alt Mobile": c.altMobile ? formatMobileNumber(c.altMobile) : '-',
      "Business / Enterprise": c.business || '-',
      "Location": c.location || c.city || '-',
      "State": c.state || '-',
      "Database Type": c.databaseType === 'old' ? 'Old Database' : 'New Database',
      "Classification": c.customerType === 'known' ? 'Known' : 'Unknown',
      "Calling Status": c.databaseType === 'new' ? '-' : (c.callingStatus || 'Pending'),
      "Lead Source": c.source || '-',
      "Created Date": c.createdAt ? formatDateDDMMYYYY(c.createdAt) : '-',
      "Last Call Date": c.lastCallDate ? formatDateDDMMYYYY(c.lastCallDate) : '-',
      "Assigned RM": c.assignedName || '-'
    }));
  };

  // Export 1: Native Excel (.xlsx)
  const handleExportExcel = () => {
    const exportData = getExportData();
    if (!exportData.length) {
      showToast('No records matching the filter criteria to export', 'error');
      return;
    }

    try {
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const colWidths = Object.keys(exportData[0] || {}).map(key => {
        const maxLen = Math.max(
          key.length,
          ...exportData.map(row => String(row[key] || '').length)
        );
        return { wch: Math.min(Math.max(maxLen + 2, 12), 40) };
      });
      worksheet['!cols'] = colWidths;

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Master Database');

      const dateTag = startDate && endDate ? `${startDate}_to_${endDate}` : 'all_dates';
      const filename = `Rajalakshmy_Database_${selectedDb || 'all'}_${selectedType || 'all'}_${dateTag}.xlsx`;
      XLSX.writeFile(workbook, filename);
      showToast(`Excel workbook exported successfully: ${filename}`, 'success');
      setIsExportModalOpen(false);
    } catch (err) {
      console.error(err);
      showToast('Failed to export Excel file. Please try CSV instead.', 'error');
    }
  };

  // Export 2: CSV (.csv)
  const handleExportCSV = () => {
    const exportData = getExportData();
    if (!exportData.length) {
      showToast('No records matching the filter criteria to export', 'error');
      return;
    }

    const dateTag = startDate && endDate ? `${startDate}_to_${endDate}` : 'all_dates';
    const filename = `Rajalakshmy_Database_${selectedDb || 'all'}_${selectedType || 'all'}_${dateTag}.csv`;
    exportToCSV(exportData, filename);
    showToast(`CSV file exported successfully: ${filename}`, 'success');
    setIsExportModalOpen(false);
  };

  // Export 3: Formatted Printable PDF (.pdf)
  const handleExportPDF = () => {
    const exportData = getExportData();
    if (!exportData.length) {
      showToast('No records matching the filter criteria to export', 'error');
      return;
    }

    const printWindow = window.open('', '_blank', 'width=1100,height=850');
    if (!printWindow) {
      showToast('Please enable popups in your browser to download the PDF.', 'error');
      return;
    }

    const dbLabel = selectedDb === 'old' ? 'Old Database' : selectedDb === 'new' ? 'New Database (Field Sales & Inquiries)' : 'All Databases';
    const typeLabel = selectedType === 'known' ? 'Known Customers' : selectedType === 'unknown' ? 'Unknown Leads (Direct Field Mobile Contacts)' : 'All Classifications';
    const dateRangeLabel = startDate && endDate
      ? `${formatDateDDMMYYYY(startDate)} to ${formatDateDDMMYYYY(endDate)}`
      : 'All Time (No Date Filter)';

    const tableHeaders = ["Sl", "Customer ID", "Contact Name", "Mobile Number", "Business", "City", "Partition", "Type", "Status", "Date"];

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Rajalakshmy Associates CRM - Database Export</title>
          <style>
            @page { size: landscape; margin: 10mm; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 10px; color: #1e293b; margin: 0; padding: 15px; }
            .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #800020; padding-bottom: 12px; margin-bottom: 15px; }
            .logo-title { display: flex; align-items: center; gap: 12px; }
            .company-name { font-size: 18px; font-weight: 800; color: #800020; text-transform: uppercase; letter-spacing: 0.5px; }
            .sub-title { font-size: 11px; color: #64748b; font-weight: 600; margin-top: 2px; }
            .meta-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; margin-bottom: 15px; display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; font-size: 11px; }
            .meta-item { display: flex; flex-direction: column; }
            .meta-label { color: #64748b; font-size: 9px; font-weight: 700; text-transform: uppercase; }
            .meta-val { font-weight: 700; color: #0f172a; margin-top: 2px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 9.5px; }
            th { background: #800020; color: #ffffff; text-align: left; padding: 6px 7px; font-weight: 700; border: 1px solid #800020; text-transform: uppercase; font-size: 9px; letter-spacing: 0.5px; }
            td { padding: 5px 7px; border: 1px solid #cbd5e1; }
            tr:nth-child(even) { background-color: #f8fafc; }
            .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 9px; background: #f1f5f9; color: #334155; }
            .footer { margin-top: 20px; font-size: 9px; color: #94a3b8; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 8px; }
            @media print {
              body { padding: 0; }
              .no-print { display: none; }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="logo-title">
              <div>
                <div class="company-name">Rajalakshmy Associates CRM</div>
              </div>
            </div>
            <div style="text-align: right; font-size: 10px; color: #64748b;">
              <div><strong>Generated On:</strong> ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
              <div><strong>Exported By:</strong> ${currentUser?.name || 'Administrator'} (${currentUser?.role || 'Admin'})</div>
            </div>
          </div>

          <div class="meta-box">
            <div class="meta-item">
              <span class="meta-label">Database Partition</span>
              <span class="meta-val">${dbLabel}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Classification</span>
              <span class="meta-val">${typeLabel}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Date Range</span>
              <span class="meta-val">${dateRangeLabel}</span>
            </div>
            <div class="meta-item">
              <span class="meta-label">Total Exported</span>
              <span class="meta-val" style="color: #800020; font-size: 13px;">${exportData.length} Records</span>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                ${tableHeaders.map(h => `<th>${h}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${exportData.map(row => `
                <tr>
                  <td>${row["Sl No"]}</td>
                  <td style="font-family: monospace; font-weight: bold;">${row["Customer ID"]}</td>
                  <td style="font-weight: bold;">${row["Contact Name"]}</td>
                  <td style="font-family: monospace;">${row["Mobile Number"]}</td>
                  <td>${row["Business / Enterprise"]}</td>
                  <td>${row["City"]}</td>
                  <td><span class="badge">${row["Database Type"]}</span></td>
                  <td><span class="badge">${row["Classification"]}</span></td>
                  <td>${row["Calling Status"]}</td>
                  <td>${row["Created Date"]}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="footer">
            Confidential • Rajalakshmy Associates Financial Services • Master Database System
          </div>

          <script>
            window.onload = function() {
              setTimeout(function() {
                window.print();
              }, 400);
            };
          </script>
        </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
    setIsExportModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* ==================================================== */}
      {/* TOP BANNER & ACTION HEADER                           */}
      {/* ==================================================== */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-burgundy-900 flex-wrap">
            <Database className="w-4 h-4 text-gold-600" />
            <span>Master Database Console</span>
            <span>•</span>
            <span className="text-slate-500 font-mono">Total {filteredCustomers.length} Records Matched</span>
            {currentUser?.role && (
              <span className="text-[10px] bg-gold-100 text-amber-900 border border-gold-300 px-2 py-0.5 rounded-full font-bold">
                Logged in as {currentUser.name} ({currentUser.role})
              </span>
            )}
          </div>
          <h2 className="text-xl md:text-2xl font-extrabold text-slate-900 mt-1 font-corporate">
            Database Partitions, Classification &amp; Export
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Filter Old or New Database by Classification and Calendar Date Range to preview and download.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 text-white px-3.5 py-2 text-xs font-bold transition shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4 text-gold-400" />
            <span>Add Record</span>
          </button>

          <button
            onClick={() => setIsExportModalOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 text-xs font-bold transition shadow-sm cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export Database ({filteredCustomers.length})</span>
          </button>
        </div>
      </div>

      {/* ==================================================== */}
      {/* 3-STEP FILTER CARD: DB -> TYPE -> CALENDAR RANGE     */}
      {/* ==================================================== */}
      <div className="rounded-2xl border-2 border-burgundy-100 bg-white p-4 sm:p-5 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <span className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
            <Filter className="w-4 h-4 text-burgundy-900" />
            <span>Database Selection &amp; Calendar Date Range Filters</span>
          </span>
          {(selectedDb || selectedType || startDate || endDate) && (
            <button
              onClick={() => {
                setSelectedDb('old');
                setSelectedType('known');
                applyDatePreset('all');
                setSearchTerm('');
              }}
              className="text-xs font-semibold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* STEP 1: Select Database Partition (4 cols) */}
          <div className="lg:col-span-4 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  selectedDb ? 'bg-burgundy-900 text-white' : 'bg-slate-300 text-slate-600'
                }`}>1</span>
                <span>Select Database *</span>
              </label>
              {selectedDb ? (
                <span className="text-[11px] font-bold text-emerald-700">
                  {selectedDb === 'old' ? 'Old Database' : 'New Database'}
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 font-semibold">(Pick Partition)</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const nextDb = selectedDb === 'old' ? null : 'old';
                  setSelectedDb(nextDb);
                  if (!nextDb) setSelectedType(null);
                }}
                className={`p-3 rounded-xl border-2 transition text-left flex flex-col justify-between cursor-pointer ${
                  selectedDb === 'old'
                    ? 'border-burgundy-900 bg-burgundy-50/90 text-burgundy-950 ring-2 ring-burgundy-900/20 shadow-sm'
                    : 'border-slate-200 hover:border-burgundy-300 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Database className={`w-4 h-4 shrink-0 ${selectedDb === 'old' ? 'text-burgundy-900' : 'text-slate-400'}`} />
                  <span className="text-xs font-extrabold">Old Database</span>
                </div>
                <span className="mt-2 text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 inline-block self-start">
                  {oldTotalCount} Numbers
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nextDb = selectedDb === 'new' ? null : 'new';
                  setSelectedDb(nextDb);
                  if (!nextDb) setSelectedType(null);
                }}
                className={`p-3 rounded-xl border-2 transition text-left flex flex-col justify-between cursor-pointer ${
                  selectedDb === 'new'
                    ? 'border-burgundy-900 bg-burgundy-50/90 text-burgundy-950 ring-2 ring-burgundy-900/20 shadow-sm'
                    : 'border-slate-200 hover:border-burgundy-300 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Layers className={`w-4 h-4 shrink-0 ${selectedDb === 'new' ? 'text-burgundy-900' : 'text-slate-400'}`} />
                  <span className="text-xs font-extrabold">New Database</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-1">Field Sales &amp; Inquiries</div>
                <span className="mt-2 text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-700 inline-block self-start">
                  {newTotalCount} Numbers
                </span>
              </button>
            </div>
          </div>

          {/* STEP 2: Select Classification (4 cols) */}
          <div className="lg:col-span-4 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  selectedType
                    ? 'bg-gold-500 text-amber-950'
                    : selectedDb
                    ? 'bg-slate-300 text-slate-600'
                    : 'bg-slate-200 text-slate-400'
                }`}>2</span>
                <span className={!selectedDb ? 'text-slate-400' : 'text-slate-800'}>Select Classification *</span>
              </label>
              {selectedType ? (
                <span className="text-[11px] font-bold text-emerald-700">
                  {selectedType === 'known' ? 'Known Customers' : 'Unknown Leads'}
                </span>
              ) : !selectedDb ? (
                <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded font-semibold">
                  Select Database First
                </span>
              ) : (
                <span className="text-[10px] text-slate-500 font-semibold">(Pick Classification)</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!selectedDb}
                onClick={() => {
                  if (!selectedDb) {
                    showToast('Please select a Database partition first.', 'info');
                    return;
                  }
                  setSelectedType(selectedType === 'known' ? null : 'known');
                }}
                className={`p-3 rounded-xl border-2 transition text-left flex flex-col justify-between ${
                  !selectedDb
                    ? 'border-slate-200 bg-slate-50/70 text-slate-400 opacity-60 cursor-not-allowed select-none'
                    : selectedType === 'known'
                    ? 'border-gold-600 bg-gold-50/90 text-amber-950 ring-2 ring-gold-600/20 shadow-sm cursor-pointer'
                    : 'border-slate-200 hover:border-gold-400 hover:bg-slate-50 text-slate-700 cursor-pointer'
                }`}
                title={!selectedDb ? 'Please select a Database partition first' : ''}
              >
                <div className="flex items-center gap-2">
                  <User className={`w-4 h-4 shrink-0 ${!selectedDb ? 'text-slate-300' : selectedType === 'known' ? 'text-amber-800' : 'text-slate-400'}`} />
                  <span className="text-xs font-extrabold">Known</span>
                </div>
                <span className={`mt-2 text-[10px] font-bold px-2 py-0.5 rounded border inline-block self-start ${
                  !selectedDb
                    ? 'bg-slate-100 border-slate-200 text-slate-400'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}>
                  {selectedDb ? (selectedDb === 'old' ? `${oldKnownCount} Records` : `${newKnownCount} Records`) : 'Select DB First'}
                </span>
              </button>

              <button
                type="button"
                disabled={!selectedDb}
                onClick={() => {
                  if (!selectedDb) {
                    showToast('Please select a Database partition first.', 'info');
                    return;
                  }
                  setSelectedType(selectedType === 'unknown' ? null : 'unknown');
                }}
                className={`p-3 rounded-xl border-2 transition text-left flex flex-col justify-between ${
                  !selectedDb
                    ? 'border-slate-200 bg-slate-50/70 text-slate-400 opacity-60 cursor-not-allowed select-none'
                    : selectedType === 'unknown'
                    ? 'border-gold-600 bg-gold-50/90 text-amber-950 ring-2 ring-gold-600/20 shadow-sm cursor-pointer'
                    : 'border-slate-200 hover:border-gold-400 hover:bg-slate-50 text-slate-700 cursor-pointer'
                }`}
                title={!selectedDb ? 'Please select a Database partition first' : ''}
              >
                <div className="flex items-center gap-2">
                  <UserCheck className={`w-4 h-4 shrink-0 ${!selectedDb ? 'text-slate-300' : selectedType === 'unknown' ? 'text-amber-800' : 'text-slate-400'}`} />
                  <span className="text-xs font-extrabold">Unknown</span>
                </div>
                <div className="text-[10px] text-slate-500 mt-1">Direct Field Contacts</div>
                <span className={`mt-2 text-[10px] font-bold px-2 py-0.5 rounded border inline-block self-start ${
                  !selectedDb
                    ? 'bg-slate-100 border-slate-200 text-slate-400'
                    : 'bg-white border-slate-200 text-slate-700'
                }`}>
                  {selectedDb ? (selectedDb === 'old' ? `${oldUnknownCount} Records` : `${newUnknownCount} Records`) : 'Select DB First'}
                </span>
              </button>
            </div>
          </div>

          {/* STEP 3: Select Date Range in Calendar (4 cols) */}
          <div className="lg:col-span-4 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                  startDate || endDate ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-600'
                }`}>3</span>
                <span>Calendar Date Range</span>
              </label>
              {startDate && endDate ? (
                <span className="text-[10px] font-bold text-emerald-700">
                  {formatDateDDMMYYYY(startDate)} to {formatDateDDMMYYYY(endDate)}
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 font-semibold">(Optional)</span>
              )}
            </div>

            {/* Quick Preset Pills */}
            <div className="flex items-center gap-1 flex-wrap">
              {[
                { id: 'all', label: 'All' },
                { id: 'today', label: 'Today' },
                { id: 'week', label: 'This Week' },
                { id: 'month', label: 'This Month' },
                { id: 'last30', label: '30 Days' }
              ].map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyDatePreset(p.id)}
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                    datePreset === p.id && !startDate && !endDate && p.id === 'all'
                      ? 'bg-burgundy-900 text-white'
                      : datePreset === p.id && (startDate || endDate)
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Calendar Start & End Date Inputs */}
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">Start Date</label>
                <div className="relative">
                  <Calendar className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => {
                      setStartDate(e.target.value);
                      setDatePreset('custom');
                    }}
                    className="w-full text-xs rounded-xl border border-slate-300 pl-8 pr-2 py-1.5 focus:outline-none focus:border-burgundy-800 bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-0.5">End Date</label>
                <div className="relative">
                  <Calendar className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => {
                      setEndDate(e.target.value);
                      setDatePreset('custom');
                    }}
                    className="w-full text-xs rounded-xl border border-slate-300 pl-8 pr-2 py-1.5 focus:outline-none focus:border-burgundy-800 bg-white"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ==================================================== */}
      {/* FILTER & SEARCH BAR                                  */}
      {/* ==================================================== */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Universal Search */}
          <div className="lg:col-span-2 relative">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by contact name, phone, business, location..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 pl-9 pr-3 focus:outline-none focus:border-burgundy-800"
            />
          </div>

          {/* Calling Status Filter (Only applicable for Old DB / Master view) */}
          {selectedDb !== 'new' && (
            <div>
              <select
                value={selectedCallingStatus}
                onChange={(e) => setSelectedCallingStatus(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
              >
                <option value="All">All Calling Statuses</option>
                <option value="Pending">Pending (Fresh)</option>
                <option value="OK">OK (Positive Lead)</option>
                <option value="Reminder">Reminder</option>
                <option value="Field Visit">Field Visit</option>
                <option value="Not Attend">Not Attend</option>
                <option value="No Need">No Need</option>
              </select>
            </div>
          )}

          {/* Source Filter */}
          <div>
            <select
              value={selectedSource}
              onChange={(e) => setSelectedSource(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
            >
              <option value="All">All Lead Sources</option>
              <option value="Bills">Bills</option>
              <option value="Field Sales">Field Sales</option>
              <option value="Reference">Reference</option>
              <option value="Website">Website</option>
              <option value="Direct Inquiry">Direct Inquiry</option>
            </select>
          </div>

          {/* State Filter */}
          <div>
            <select
              value={selectedState}
              onChange={(e) => setSelectedState(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 bg-white"
            >
              <option value="All">All States</option>
              <option value="Tamil Nadu">Tamil Nadu</option>
              <option value="Puducherry">Puducherry</option>
              <option value="Kerala">Kerala</option>
              <option value="Karnataka">Karnataka</option>
              <option value="Andhra Pradesh">Andhra Pradesh</option>
            </select>
          </div>
        </div>

        {/* Active Filter Pills Bar */}
        <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 flex-wrap gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-slate-500">Active Criteria:</span>
            <span className="px-2 py-0.5 rounded-lg bg-burgundy-50 text-burgundy-900 border border-burgundy-200 font-bold text-[11px]">
              Partition: {selectedDb ? (selectedDb === 'old' ? 'Old Database' : 'New Database') : 'All'}
            </span>
            <span className="px-2 py-0.5 rounded-lg bg-gold-50 text-amber-900 border border-gold-300 font-bold text-[11px]">
              Classification: {selectedType ? (selectedType === 'known' ? 'Known' : 'Unknown') : 'All'}
            </span>
            {(startDate || endDate) && (
              <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-300 font-bold text-[11px]">
                Date: {startDate ? formatDateDDMMYYYY(startDate) : 'Start'} to {endDate ? formatDateDDMMYYYY(endDate) : 'End'}
              </span>
            )}
            <span className="text-[11px] text-slate-500 font-medium">
              ({filteredCustomers.length} record{filteredCustomers.length !== 1 ? 's' : ''} matched)
            </span>
          </div>

          <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" />
            <span>Download Filtered ({filteredCustomers.length})</span>
          </button>
        </div>
      </div>

      {/* ==================================================== */}
      {/* DATA PREVIEW TABLE                                   */}
      {/* ==================================================== */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700">
            <thead className="bg-[#FAF6EF] text-[11px] font-bold uppercase tracking-wider text-burgundy-900 border-b border-burgundy-100">
              <tr>
                <th className="px-4 py-3.5">Sl</th>
                <th className="px-4 py-3.5">Contact Profile</th>
                <th className="px-4 py-3.5">Phone Number</th>
                <th className="px-4 py-3.5">Business / Enterprise</th>
                <th className="px-4 py-3.5">Location</th>
                <th className="px-4 py-3.5">Partition &amp; Type</th>
                {selectedDb !== 'new' && <th className="px-4 py-3.5">Calling Status</th>}
                <th className="px-4 py-3.5">Date</th>
                <th className="px-4 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedData.length === 0 ? (
                <tr>
                  <td colSpan={selectedDb === 'new' ? 8 : 9} className="py-16 text-center text-slate-400">
                    <Database className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    <p className="font-bold text-slate-700 text-sm">No Matching Database Records Found</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Try selecting different database partitions, classifications, or calendar date range presets.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedData.map((cust, idx) => {
                  const globalIdx = (currentPage - 1) * itemsPerPage + idx + 1;
                  return (
                    <tr key={cust.id} className="hover:bg-[#FAF6EF]/40 transition">
                      <td className="px-4 py-3 font-bold text-slate-400 text-[11px]">
                        {globalIdx}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{cust.name || 'Unnamed Prospect'}</div>
                        <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-mono mt-0.5">
                          <span className="text-slate-500">{cust.databaseId || cust.id}</span>
                          {cust.customerId && (
                            <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                              {cust.customerId}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 font-mono font-bold text-slate-800">
                        {formatMobileNumber(cust.mobile)}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{cust.business || 'Individual Contact'}</div>
                        <div className="text-[10px] text-slate-400">{cust.source || 'Direct Base'}</div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="text-slate-800 font-medium">{cust.location || cust.city || '-'}</div>
                        {cust.state && <div className="text-[10px] text-slate-400">{cust.state}</div>}
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1 flex-wrap">
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                            cust.databaseType === 'new'
                              ? 'bg-purple-50 text-purple-800 border border-purple-200'
                              : 'bg-burgundy-50 text-burgundy-900 border border-burgundy-200'
                          }`}>
                            {cust.databaseType === 'new' ? 'New DB' : 'Old DB'}
                          </span>
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                            cust.customerType === 'unknown'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          }`}>
                            {cust.customerType === 'unknown' ? 'Unknown' : 'Known'}
                          </span>
                        </div>
                      </td>

                      {selectedDb !== 'new' && (
                        <td className="px-4 py-3">
                          {cust.databaseType === 'new' ? (
                            <span className="text-[10px] text-slate-400 font-mono italic">-</span>
                          ) : (
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(cust.callingStatus)}`}>
                              {cust.callingStatus || 'Pending'}
                            </span>
                          )}
                        </td>
                      )}

                      <td className="px-4 py-3 text-[11px] text-slate-600 font-mono">
                        {cust.createdAt ? formatDateDDMMYYYY(cust.createdAt) : (cust.lastCallDate ? formatDateDDMMYYYY(cust.lastCallDate) : '-')}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedCustomer(cust)}
                          className="flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition cursor-pointer"
                          title="View Full Profile, Documents & Details"
                        >
                          <Eye className="w-3 h-3 text-slate-500" />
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

        {/* Pagination Bar */}
        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalRecords}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="database records"
        />
      </div>

      {/* ==================================================== */}
      {/* EXPORT OPTIONS MODAL (Excel / PDF / CSV)             */}
      {/* ==================================================== */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative my-auto w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            {/* Header */}
            <div className="bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Download className="w-5 h-5 text-gold-300" />
                <h3 className="text-base font-bold text-white font-corporate">Export Database Records</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4 text-xs">
              {/* Summary Pill */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">Selected Partition:</span>
                  <span className="font-bold text-burgundy-900">{selectedDb === 'old' ? 'Old Database' : selectedDb === 'new' ? 'New Database' : 'All Databases'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">Classification:</span>
                  <span className="font-bold text-amber-900">{selectedType === 'known' ? 'Known Customers' : selectedType === 'unknown' ? 'Unknown Leads' : 'All Classifications'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">Date Range:</span>
                  <span className="font-bold text-emerald-800">
                    {startDate && endDate ? `${formatDateDDMMYYYY(startDate)} to ${formatDateDDMMYYYY(endDate)}` : 'All Time'}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-slate-200">
                  <span className="font-bold text-slate-800">Total Filtered Records:</span>
                  <span className="font-extrabold text-burgundy-900 text-sm font-mono">{filteredCustomers.length} Records</span>
                </div>
              </div>

              <p className="font-bold text-slate-700 text-xs">
                Select your preferred download format:
              </p>

              {/* Format Cards */}
              <div className="space-y-2.5">
                {/* 1. Excel (.xlsx) */}
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="w-full p-3.5 rounded-xl border-2 border-emerald-200 hover:border-emerald-600 bg-emerald-50/50 hover:bg-emerald-50 transition text-left flex items-center justify-between group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
                      <FileSpreadsheet className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-emerald-950 text-xs">Download as Excel (.xlsx)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">Formatted native spreadsheet with auto-width columns</div>
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-emerald-700 group-hover:translate-x-0.5 transition" />
                </button>

                {/* 2. PDF Document (.pdf) */}
                <button
                  type="button"
                  onClick={handleExportPDF}
                  className="w-full p-3.5 rounded-xl border-2 border-rose-200 hover:border-rose-600 bg-rose-50/50 hover:bg-rose-50 transition text-left flex items-center justify-between group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-700 text-white shadow-sm">
                      <Printer className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-rose-950 text-xs">Export as PDF Document (.pdf)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">Formal corporate letterhead PDF ready to save or print</div>
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-rose-700 group-hover:translate-x-0.5 transition" />
                </button>

                {/* 3. CSV File (.csv) */}
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="w-full p-3.5 rounded-xl border-2 border-slate-200 hover:border-slate-400 bg-slate-50/50 hover:bg-slate-50 transition text-left flex items-center justify-between group cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-700 text-white shadow-sm">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-slate-900 text-xs">Download as CSV (.csv)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">Lightweight comma-separated values data file</div>
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-slate-700 group-hover:translate-x-0.5 transition" />
                </button>
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Customer Detail & Document Modal */}
      {selectedCustomer && (
        <CustomerDetailModal
          customer={selectedCustomer}
          onClose={() => setSelectedCustomer(null)}
        />
      )}

      {/* Add Database Record Modal */}
      <AddDatabaseRecordModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        defaultDatabase={selectedDb || 'old'}
        defaultType={selectedType || 'known'}
      />
    </div>
  );
};
