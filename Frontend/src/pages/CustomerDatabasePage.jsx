import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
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
  Printer,
  RefreshCw,
  Edit3,
  Check,
  Trash2
} from 'lucide-react';
import { formatDate, getStatusBadgeClass, exportToCSV, formatMobileNumber, matchesMobileSearch, formatDateDDMMYYYY, getISTDateDDMMYYYY, getISTDateISO, formatISTTime, sanitizeMobileInput, isValidIndianMobile, findLocalCustomerByMobile, isValidPersonOrEntityName, isValidAlphaPlace } from '../utils/formatters';
import { CustomerDetailModal } from '../components/customers/CustomerDetailModal';
import { AddDatabaseRecordModal } from '../components/database/AddDatabaseRecordModal';
import { Pagination } from '../components/common/Pagination';
import { FadeArc } from '../components/common/FadeArc';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const CustomerDatabasePage = () => {
  const { dbType: routeDb, custType: routeType } = useParams();
  const { customers = [], updateCustomer, deleteCustomer, refreshMenuData } = useCRM();
  const { currentUser, showToast, canEditOrDelete } = useAuth();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [editingRecord, setEditingRecord] = useState(null);
  const [deletingRecord, setDeletingRecord] = useState(null);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);
  const [rowEditForm, setRowEditForm] = useState({
    name: '',
    mobile: '',
    business: '',
    source: '',
    city: '',
    state: '',
    customerType: 'known',
    callingStatus: 'Pending'
  });
  const [initialRowEditForm, setInitialRowEditForm] = useState(null);
  const [isSavingRow, setIsSavingRow] = useState(false);

  const handleStartRowEdit = (cust) => {
    const initial = {
      name: cust.name || '',
      mobile: sanitizeMobileInput(cust.mobile || ''),
      business: cust.business || '',
      source: cust.source || '',
      city: cust.location || cust.city || '',
      state: cust.state || '',
      customerType: cust.customerType || 'known',
      callingStatus: cust.callingStatus || 'Pending'
    };
    setEditingRecord(cust);
    setRowEditForm(initial);
    setInitialRowEditForm(initial);
  };

  const hasRowEditChanges = Boolean(
    editingRecord &&
    initialRowEditForm &&
    (
      rowEditForm.name !== initialRowEditForm.name ||
      rowEditForm.mobile !== initialRowEditForm.mobile ||
      rowEditForm.business !== initialRowEditForm.business ||
      rowEditForm.source !== initialRowEditForm.source ||
      rowEditForm.city !== initialRowEditForm.city ||
      rowEditForm.state !== initialRowEditForm.state ||
      rowEditForm.customerType !== initialRowEditForm.customerType ||
      (editingRecord.databaseType !== 'new' && rowEditForm.callingStatus !== initialRowEditForm.callingStatus)
    )
  );

  const handleSaveRowEdit = async (e) => {
    e?.preventDefault();
    if (!editingRecord || !hasRowEditChanges) return;
    const trimmedName = rowEditForm.name.trim();
    if (!trimmedName) {
      showToast('Customer Name is required', 'error');
      return;
    }
    const digits = sanitizeMobileInput(rowEditForm.mobile);
    if (!isValidIndianMobile(digits)) {
      showToast('Please enter a valid 10-digit Indian mobile number (starting with 6-9)', 'error');
      return;
    }
    const dupCust = findLocalCustomerByMobile(customers, digits, editingRecord);
    if (dupCust) {
      showToast(`Mobile number already exists in database (${dupCust.name || dupCust.customerId || dupCust.id})`, 'error');
      return;
    }
    const trimmedBusiness = rowEditForm.business.trim();
    if (trimmedBusiness && !isValidPersonOrEntityName(trimmedBusiness)) {
      showToast('Please enter a valid Business / Occupation (must start with a letter)', 'error');
      return;
    }
    const trimmedCity = rowEditForm.city.trim();
    if (trimmedCity && !isValidAlphaPlace(trimmedCity)) {
      showToast('Please enter a valid Location / City (letters only)', 'error');
      return;
    }
    const trimmedState = rowEditForm.state.trim();
    if (trimmedState && !isValidAlphaPlace(trimmedState)) {
      showToast('Please enter a valid State (letters only)', 'error');
      return;
    }
    setIsSavingRow(true);
    try {
      const payload = {
        name: trimmedName,
        mobile: formatMobileNumber(digits),
        business: rowEditForm.business.trim(),
        source: rowEditForm.source.trim(),
        city: rowEditForm.city.trim(),
        location: rowEditForm.city.trim(),
        state: rowEditForm.state.trim(),
        customerType: rowEditForm.customerType
      };
      if (editingRecord.databaseType !== 'new') {
        payload.callingStatus = rowEditForm.callingStatus;
      }
      await updateCustomer(editingRecord.id, payload);
      setEditingRecord(null);
      await reload();
    } catch (err) {
      showToast(err?.message || 'Failed to update record', 'error');
    } finally {
      setIsSavingRow(false);
    }
  };

  // 1. Step 1: Database selection (null | 'old' | 'new')
  const [selectedDb, setSelectedDb] = useState(() => {
    if (routeDb && (routeDb.toLowerCase() === 'old' || routeDb.toLowerCase() === 'new')) {
      return routeDb.toLowerCase();
    }
    return null;
  });

  // 2. Step 2: Classification selection (null | 'known' | 'unknown')
  const [selectedType, setSelectedType] = useState(() => {
    if (routeType && (routeType.toLowerCase() === 'known' || routeType.toLowerCase() === 'unknown')) {
      return routeType.toLowerCase();
    }
    return null;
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

  // Handle Preset Date Range Selection (IST-safe, independent of browser timezone)
  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    const nowMs = Date.now();
    const todayStr = getISTDateISO(nowMs);
    const [istY, istM, istD] = todayStr.split('-').map(Number);

    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'yesterday') {
      const yStr = getISTDateISO(nowMs - 86400000);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'week') {
      const utcDow = new Date(Date.UTC(istY, istM - 1, istD)).getUTCDay();
      const daysSinceMonday = utcDow === 0 ? 6 : utcDow - 1;
      setStartDate(getISTDateISO(nowMs - daysSinceMonday * 86400000));
      setEndDate(todayStr);
    } else if (preset === 'month') {
      setStartDate(`${istY}-${String(istM).padStart(2, '0')}-01`);
      setEndDate(todayStr);
    } else if (preset === 'last30') {
      setStartDate(getISTDateISO(nowMs - 30 * 86400000));
      setEndDate(todayStr);
    }
  };

  // Search & Status filters
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedState, setSelectedState] = useState('All');
  const [selectedCallingStatus, setSelectedCallingStatus] = useState('All');
  const [selectedSource, setSelectedSource] = useState('All');

  const fetchDatabasePage = api.customers.getAll;

  const hasSelection = Boolean(selectedDb && selectedType);

  const {
    rows: paginatedData,
    totalItems: serverTotalRecords,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    loading,
    reload
  } = useServerPagination(fetchDatabasePage, {
    pageSize: 15,
    enabled: hasSelection,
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
    syncKey: `${selectedDb || 'all'}:${selectedType || 'all'}:${customers.length}`,
    domains: ['customers']
  });

  // Modals
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);

  // Lock background page scroll whenever any modal is open
  const isAnyModalOpen = Boolean(selectedCustomer || isAddModalOpen || isExportModalOpen);
  useEffect(() => {
    if (!isAnyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isAnyModalOpen]);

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

      // 3. Calendar Date Range filter (aligned with customerController.getAll)
      if (startDate || endDate) {
        const recDate = c.createdAt || c.submissionDate || c.lastCallDate || '';
        const isoMatch = String(recDate).slice(0, 10);
        if (!isoMatch) return false;
        if (startDate && isoMatch < startDate) return false;
        if (endDate && isoMatch > endDate) return false;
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
        !String(c.referenceFrom || '').toLowerCase().includes(String(currentUser.name || currentUser.id || '').toLowerCase()) &&
        c.assignedTo !== currentUser.id
      ) {
        return false;
      }

      // 5. Universal Search (aligned with customerController.getAll)
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const matchesId =
          (c.id && String(c.id).toLowerCase().includes(q)) ||
          (c.customerId && String(c.customerId).toLowerCase().includes(q)) ||
          (c.databaseId && String(c.databaseId).toLowerCase().includes(q));
        const matchesName = c.name && c.name.toLowerCase().includes(q);
        const matchesMobile = matchesMobileSearch(c.mobile, searchTerm) || matchesMobileSearch(c.altMobile, searchTerm);
        const matchesBusiness = c.business && c.business.toLowerCase().includes(q);
        const matchesLocation = (c.location && c.location.toLowerCase().includes(q)) || (c.city && c.city.toLowerCase().includes(q));
        const matchesMeta =
          (c.source && c.source.toLowerCase().includes(q)) ||
          (c.submittedByName && c.submittedByName.toLowerCase().includes(q)) ||
          (c.actionedByName && c.actionedByName.toLowerCase().includes(q)) ||
          (c.assignedName && c.assignedName.toLowerCase().includes(q)) ||
          (c.lastActionedByName && c.lastActionedByName.toLowerCase().includes(q));
        if (!matchesId && !matchesName && !matchesMobile && !matchesBusiness && !matchesLocation && !matchesMeta) return false;
      }

      // 6. Sub-filters
      if (selectedState !== 'All' && c.state !== selectedState) return false;
      if (selectedCallingStatus !== 'All' && c.databaseType !== 'new' && c.callingStatus !== selectedCallingStatus) return false;
      if (selectedSource !== 'All' && c.source !== selectedSource) return false;

      return true;
    });
  }, [customers, selectedDb, selectedType, startDate, endDate, currentUser, searchTerm, selectedState, selectedCallingStatus, selectedSource]);

  // Generate standardized export payload based on Classification (Known vs Unknown)
  const getExportData = () => {
    const isUnknownExport = selectedType === 'unknown';
    return filteredCustomers.map((c, idx) => {
      const row = {
        "Sl No": idx + 1
      };
      if (!isUnknownExport) {
        row["Name"] = c.name || '-';
      }
      row["Phone Number"] = formatMobileNumber(c.mobile);
      row["Business"] = c.business || '-';
      row["Location"] = c.location || c.city || '-';
      row["Database Source"] = c.source || '-';
      row["Reference"] = c.referenceFrom || c.referenceName || '-';
      return row;
    });
  };

  const buildExportFilename = (ext) => {
    const dateTag = startDate && endDate ? `${startDate}_to_${endDate}` : 'all_dates';
    const currentDate = getISTDateDDMMYYYY();
    return `Rajalakshmy_Database_${selectedDb || 'all'}_${selectedType || 'all'}_${dateTag}_${currentDate}.${ext}`;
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

      const filename = buildExportFilename('xlsx');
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

    const filename = buildExportFilename('csv');
    exportToCSV(exportData, filename);
    showToast(`CSV file exported successfully: ${filename}`, 'success');
    setIsExportModalOpen(false);
  };

  // Export 3: Direct PDF Download (.pdf) without popup
  const handleExportPDF = () => {
    const exportData = getExportData();
    if (!exportData.length) {
      showToast('No records matching the filter criteria to export', 'error');
      return;
    }

    try {
      const dbLabel = selectedDb === 'old' ? 'Old Database' : selectedDb === 'new' ? 'New Database (Field Sales & Inquiries)' : 'All Databases';
      const typeLabel = selectedType === 'known' ? 'Known Customers' : selectedType === 'unknown' ? 'Unknown Leads' : 'All Classifications';
      const dateRangeLabel = startDate && endDate
        ? `${formatDateDDMMYYYY(startDate)} to ${formatDateDDMMYYYY(endDate)}`
        : 'All Time';

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const tableHeaders = Object.keys(exportData[0] || {});
      const tableBody = exportData.map(row => tableHeaders.map(h => String(row[h] ?? '-')));

      doc.setFontSize(13);
      doc.setTextColor(128, 0, 32);
      doc.setFont('helvetica', 'bold');
      doc.text('RAJALAKSHMY ASSOCIATES CRM - DATABASE EXPORT', 10, 14);

      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.text(
        `Partition: ${dbLabel}  |  Classification: ${typeLabel}  |  Date: ${dateRangeLabel}  |  Total: ${exportData.length} Records`,
        10,
        20,
        { maxWidth: 190 }
      );
      doc.text(
        `Exported By: ${currentUser?.name || 'Administrator'} (${currentUser?.role || 'Admin'})  |  Generated: ${formatDateDDMMYYYY(new Date())} ${formatISTTime(new Date(), false)}`,
        10,
        25,
        { maxWidth: 190 }
      );

      autoTable(doc, {
        startY: 30,
        head: [tableHeaders],
        body: tableBody,
        theme: 'grid',
        styles: {
          fontSize: 7.5,
          cellPadding: 2,
          overflow: 'linebreak',
          textColor: [30, 41, 59],
          lineColor: [203, 213, 225],
          lineWidth: 0.2
        },
        headStyles: {
          fillColor: [128, 0, 32],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 7.5
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252]
        },
        margin: { top: 15, left: 10, right: 10, bottom: 12 }
      });

      const filename = buildExportFilename('pdf');
      doc.save(filename);
      showToast(`PDF downloaded successfully: ${filename}`, 'success');
      setIsExportModalOpen(false);
    } catch (err) {
      console.error(err);
      showToast('Failed to generate PDF file. Please try Excel or CSV.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* ==================================================== */}
      {/* TOP BANNER & ACTION HEADER                           */}
      {/* ==================================================== */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gold-300 flex-wrap">
            <Database className="w-4 h-4 text-gold-400" />
            <span>Master Database Console</span>
            {hasSelection && (
              <>
                <span className="text-white/50">•</span>
                <span className="text-white/85 font-mono">Total {filteredCustomers.length} Records Matched</span>
              </>
            )}
            {currentUser?.role && (
              <span className="text-[10px] bg-white/15 text-gold-200 border border-white/25 px-2 py-0.5 rounded-full font-bold">
                Logged in as {currentUser.name} ({currentUser.role})
              </span>
            )}
          </div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            Database Partitions, Classification &amp; Export
          </h2>
         
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={async () => {
              setIsRefreshing(true);
              try {
                await Promise.all([reload(), refreshMenuData?.('/database')]);
              } finally {
                setIsRefreshing(false);
              }
            }}
            disabled={isRefreshing || loading}
            className="flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 text-white px-3.5 py-2 text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-60"
            title="Refresh database records"
          >
            {(isRefreshing || loading) ? (
              <FadeArc className="w-3.5 h-3.5 text-gold-300" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-gold-300" />
            )}
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>

          <button
            onClick={() => setIsAddModalOpen(true)}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-bold transition shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4 text-white" />
            <span>Add Record</span>
          </button>

          {hasSelection && (
            <button
              onClick={() => setIsExportModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-gold-400 hover:bg-gold-300 text-burgundy-950 px-4 py-2 text-xs font-bold transition shadow-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Export Database ({filteredCustomers.length})</span>
            </button>
          )}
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
          {(selectedDb || selectedType || startDate || endDate || searchTerm.trim() || selectedState !== 'All' || selectedCallingStatus !== 'All' || selectedSource !== 'All') && (
            <button
              onClick={() => {
                setSelectedDb(null);
                setSelectedType(null);
                applyDatePreset('all');
                setSearchTerm('');
                setSelectedState('All');
                setSelectedCallingStatus('All');
                setSelectedSource('All');
              }}
              className="flex items-center gap-1 rounded-xl bg-rose-600 hover:bg-rose-700 border border-rose-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm transition cursor-pointer"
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
                { id: 'today', label: 'Today' }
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
                      const val = e.target.value;
                      setStartDate(val);
                      if (val && endDate && endDate < val) {
                        setEndDate(val);
                      }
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
                    min={startDate || undefined}
                    value={endDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEndDate(startDate && val && val < startDate ? startDate : val);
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
      {/* FILTER & SEARCH BAR + TABLE (ONLY WHEN SELECTED)     */}
      {/* ==================================================== */}
      {!hasSelection ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-sm">
          <Database className="w-10 h-10 mx-auto text-slate-300 mb-2.5" />
          <p className="font-bold text-slate-800 text-sm">
            Select Database Partition &amp; Classification
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Choose <span className="font-semibold text-burgundy-900">1. Select Database</span> (Old / New) and <span className="font-semibold text-amber-800">2. Select Classification</span> (Known / Unknown) above to view and export records.
          </p>
        </div>
      ) : (
      <>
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
              <option value="Open Source">Open Source</option>
              <option value="Activities">Activities</option>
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

          <div className="flex items-center gap-2">
            {(searchTerm.trim() || selectedState !== 'All' || selectedCallingStatus !== 'All' || selectedSource !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedState('All');
                  setSelectedCallingStatus('All');
                  setSelectedSource('All');
                }}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            )}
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
                    <tr key={cust.id} className="transition hover:bg-[#FAF6EF]/40">
                      <td className="px-4 py-3 font-bold text-slate-400 text-[11px]">
                        {globalIdx}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{cust.name || 'Unnamed Prospect'}</div>
                        {cust.customerId && (
                          <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-mono mt-0.5">
                            <span className="px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                              {cust.customerId}
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 font-mono font-bold text-slate-800">
                        {formatMobileNumber(cust.mobile)}
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">{cust.business || 'Individual Contact'}</div>
                        <div className="text-[10px] text-slate-400">{cust.source || 'Direct Base'}</div>
                        {cust.referenceFrom && (
                          <div className="text-[10px] text-amber-800 font-medium">Ref: {cust.referenceFrom}</div>
                        )}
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
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canEditOrDelete ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleStartRowEdit(cust)}
                                className="inline-flex items-center gap-1 rounded-lg border border-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 px-2.5 py-1 text-[11px] font-semibold text-burgundy-900 transition cursor-pointer"
                                title="Edit record"
                              >
                                <Edit3 className="w-3 h-3 text-burgundy-800" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingRecord(cust)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition cursor-pointer"
                                title="Delete record"
                              >
                                <Trash2 className="w-3 h-3 text-rose-700" />
                                <span>Delete</span>
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </div>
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
      </>
      )}

      {/* ==================================================== */}
      {/* EXPORT OPTIONS MODAL (Excel / PDF / CSV)             */}
      {/* ==================================================== */}
      {isExportModalOpen && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-center justify-center overflow-hidden overscroll-contain bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative my-auto w-full max-w-lg max-h-[90vh] overflow-y-auto overscroll-contain rounded-2xl bg-white shadow-2xl border border-slate-200">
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
                      <div className="font-bold text-rose-950 text-xs">Download as PDF (.pdf)</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">Direct PDF file download with formatted corporate table</div>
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
        </div>,
        document.body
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

      {/* Edit Database Record Popup Modal */}
      {editingRecord && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in"
          onClick={() => !isSavingRow && setEditingRecord(null)}
        >
          <div
            className="relative w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-gradient-to-r from-burgundy-950 via-burgundy-900 to-burgundy-800 px-5 py-3.5 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold-400 text-burgundy-950 font-bold">
                  <Edit3 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold">Edit Database Record</h3>
                  <p className="text-[11px] text-gold-200">
                    {editingRecord.databaseType === 'new' ? 'New Database' : 'Old Database'}
                    {editingRecord.customerId ? ` • ${editingRecord.customerId}` : ''}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingRow}
                onClick={() => setEditingRecord(null)}
                className="rounded-lg p-1.5 text-white/75 hover:bg-white/10 hover:text-white transition cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRowEdit} className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Contact Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={rowEditForm.name}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, name: e.target.value }))}
                    placeholder="Contact Name"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Mobile Number <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    value={rowEditForm.mobile}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, mobile: sanitizeMobileInput(e.target.value) }))}
                    placeholder="10-digit mobile"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Business / Occupation</label>
                  <input
                    type="text"
                    value={rowEditForm.business}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, business: e.target.value }))}
                    placeholder="Business / Occupation"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Source</label>
                  <select
                    value={rowEditForm.source}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, source: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 bg-white focus:outline-none focus:border-burgundy-800"
                  >
                    <option value="">Select Source...</option>
                    <option value="Bills">Bills</option>
                    <option value="Open Source">Open Source</option>
                    <option value="Reference">Reference</option>
                    <option value="Activities">Activities</option>
                    {rowEditForm.source && !['Bills', 'Open Source', 'Reference', 'Activities'].includes(rowEditForm.source) && (
                      <option value={rowEditForm.source}>{rowEditForm.source}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Location / City</label>
                  <input
                    type="text"
                    value={rowEditForm.city}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, city: e.target.value }))}
                    placeholder="City / Location"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State</label>
                  <input
                    type="text"
                    value={rowEditForm.state}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, state: e.target.value }))}
                    placeholder="State"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Classification</label>
                  <select
                    value={rowEditForm.customerType}
                    onChange={(e) => setRowEditForm(prev => ({ ...prev, customerType: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-burgundy-800"
                  >
                    <option value="known">Known</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>

                {editingRecord.databaseType !== 'new' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Calling Status</label>
                    <select
                      value={rowEditForm.callingStatus}
                      onChange={(e) => setRowEditForm(prev => ({ ...prev, callingStatus: e.target.value }))}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:border-burgundy-800"
                    >
                      <option value="Pending">Pending</option>
                      <option value="OK">OK</option>
                      <option value="Field Visit">Field Visit</option>
                      <option value="Not Attend">Not Attend</option>
                      <option value="No Need">No Need</option>
                      <option value="Reminder">Reminder</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSavingRow}
                  onClick={() => setEditingRecord(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingRow || !hasRowEditChanges}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 disabled:opacity-50 disabled:cursor-not-allowed px-5 py-2 text-xs font-bold text-white shadow-sm transition cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5 text-gold-400" />
                  <span>{isSavingRow ? 'Saving...' : 'Save Changes'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
      {deletingRecord && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-900 to-rose-800 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Trash2 className="w-5 h-5 text-rose-200" />
                <h3 className="text-sm font-bold">Confirm Delete Database Record</h3>
              </div>
              <button
                type="button"
                disabled={isDeletingRecord}
                onClick={() => setDeletingRecord(null)}
                className="p-1 rounded-lg hover:bg-white/15 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-3">
              <p>
                Are you sure you want to delete database record for{' '}
                <span className="font-bold text-slate-900">{deletingRecord.name}</span>{' '}
                (<span className="font-mono">{deletingRecord.id}</span>)?
              </p>
              <p className="text-rose-700 font-medium">This action cannot be undone.</p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingRecord}
                onClick={() => setDeletingRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeletingRecord}
                onClick={async () => {
                  setIsDeletingRecord(true);
                  try {
                    await deleteCustomer(deletingRecord.id);
                    setDeletingRecord(null);
                    reload();
                  } finally {
                    setIsDeletingRecord(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white font-bold text-xs shadow-sm transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingRecord ? 'Deleting...' : 'Delete Record'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
