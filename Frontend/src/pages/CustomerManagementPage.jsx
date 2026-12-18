import React, { useState, useMemo, useEffect } from 'react';
import { useSearchParams, useLocation } from 'react-router-dom';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import {
  Users,
  Search,
  Filter,
  Download,
  Plus,
  PhoneCall,
  Eye,
  FileText,
  Briefcase,
  Layers,
  CheckCircle,
  Building2,
  CalendarCheck,
  Edit3,
  Trash2,
  X,
  Upload,
  FileCheck,
  Paperclip,
  Lock,
  RefreshCw,
  RotateCcw
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { formatDate, exportToCSV, getStatusBadgeClass, formatMobileNumber, matchesMobileSearch, sanitizeMobileInput, sanitizePanInput, isValidPanNumber, isValidIndianMobile, findLocalCustomerByMobile, isValidPersonOrEntityName, isValidAlphaPlace, hasAlphanumericChar, getISTDateISO } from '../utils/formatters';
import { resolveContactFlowStatus } from '../utils/contactFlow';
import { MAX_KYC_FILE_BYTES, openOrDownloadDocument } from '../utils/documentUtils';
import { AddCustomerModal, DOCUMENT_NAME_OPTIONS } from '../components/customers/AddCustomerModal';
import { CustomerDetailModal } from '../components/customers/CustomerDetailModal';
import { DocumentPreviewModal } from '../components/common/DocumentPreviewModal';
import { Pagination } from '../components/common/Pagination';
import { FadeArc } from '../components/common/FadeArc';
import { api } from '../services/api';
import { useServerPagination } from '../hooks/useServerPagination';

export const CustomerManagementPage = () => {
  const { customers, bankLogins = [], leads = [], updateCustomer, deleteCustomer, addCustomerDocument, deleteCustomerDocument, refreshMenuData } = useCRM();
  const { currentUser, canEditOrDelete, showToast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const isSalesManager = currentUser?.role === 'Sales Manager';

  // State
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState(() => location.state?.statusFilter || 'All');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [deletingCustomer, setDeletingCustomer] = useState(null);

  const handleClosePreview = () => {
    if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    setPreviewDoc(null);
  };

  const handlePreviewDoc = async (targetCustomerId, doc) => {
    setPreviewLoading(true);
    await openOrDownloadDocument({
      customerId: targetCustomerId,
      doc,
      download: false,
      showToast,
      onPreview: (data) => setPreviewDoc({ ...data, customerId: targetCustomerId })
    });
    setPreviewLoading(false);
  };

  const {
    rows: paginatedData,
    totalItems: serverTotalCustomers,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    loading,
    reload
  } = useServerPagination(api.customers.getAll, {
    pageSize: 15,
    params: {
      isCustomer: '1',
      search: searchTerm.trim() || undefined,
      flowStatus: statusFilter !== 'All' ? statusFilter : undefined
    },
    syncKey: `${customers.length}:${bankLogins.length}:${leads.length}`,
    domains: ['customers', 'bankLogins', 'leads']
  });

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([reload(), refreshMenuData?.('/customers')]);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    const incomingStatus = location.state?.statusFilter;
    if (incomingStatus) {
      setStatusFilter(incomingStatus);
      setCurrentPage(1);
    }
  }, [location.state?.statusFilter, setCurrentPage]);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [editModalTab, setEditModalTab] = useState('profile'); // 'profile' | 'documents'
  const [editDocCategory, setEditDocCategory] = useState('KYC 1');
  const [editDocName, setEditDocName] = useState('Aadhaar Card');
  const [editDocCustomName, setEditDocCustomName] = useState('');
  const [editDocFile, setEditDocFile] = useState(null);

  const liveEditingCustomer = useMemo(() => {
    if (!editingCustomer) return null;
    return customers.find(c => c.id === editingCustomer.id) || editingCustomer;
  }, [editingCustomer, customers]);

  const [editForm, setEditForm] = useState({
    name: '',
    mobile: '',
    dob: '',
    panNumber: '',
    business: '',
    city: '',
    state: '',
    address: '',
    source: '',
    referenceFrom: '',
    remarks: ''
  });

  const handleOpenEditModal = (c) => {
    if (!canEditOrDelete) {
      showToast('Permission denied: Only Admin and Ops roles can edit customers.', 'error');
      return;
    }
    if (!c) return;
    setEditModalTab('profile');
    setEditDocCategory('KYC 1');
    setEditDocName('Aadhaar Card');
    setEditDocCustomName('');
    setEditDocFile(null);
    let normalizedDob = c.dob || c.dateOfBirth || '';
    if (normalizedDob && /^\d{2}[/-]\d{2}[/-]\d{4}$/.test(normalizedDob)) {
      const [dd, mm, yyyy] = normalizedDob.split(/[/-]/);
      normalizedDob = `${yyyy}-${mm}-${dd}`;
    }
    setEditForm({
      name: c.name || '',
      mobile: c.mobile ? sanitizeMobileInput(c.mobile) : '',
      dob: normalizedDob,
      panNumber: (c.panNumber || c.pan || '').toUpperCase(),
      business: c.business || '',
      city: c.city || '',
      state: c.state || '',
      address: c.address || '',
      source: c.source || '',
      referenceFrom: c.referenceFrom || '',
      remarks: c.remarks || ''
    });
    setEditingCustomer(c);
  };

  const handleUploadDocInEditModal = async (e) => {
    e.preventDefault();
    if (!liveEditingCustomer) return;
    const resolvedDocName = editDocName === 'Others'
      ? editDocCustomName.trim()
      : editDocName;

    if (!resolvedDocName || !hasAlphanumericChar(resolvedDocName)) {
      showToast('Please specify a valid document name', 'error');
      return;
    }

    if (!editDocFile) {
      showToast('Please choose a file to upload', 'error');
      return;
    }

    if (editDocFile.size > MAX_KYC_FILE_BYTES) {
      showToast(`"${editDocFile.name}" exceeds the 50 MB upload limit.`, 'error');
      return;
    }

    const fileName = editDocFile.name;

    const existingDocs = liveEditingCustomer.documents || [];
    const isDuplicateDoc = existingDocs.some(d => {
      if (!d) return false;
      const sameFileName = String(d.name || '').trim().toLowerCase() === fileName.trim().toLowerCase();
      const sameCat = String(d.category || '').trim().toLowerCase() === String(editDocCategory || '').trim().toLowerCase();
      const sameTitle = String(d.docTitle || '').trim().toLowerCase() === resolvedDocName.toLowerCase();
      return sameFileName || (sameCat && sameTitle);
    });
    if (isDuplicateDoc) {
      showToast(`"${fileName}" (or a document with the same category & label) is already uploaded.`, 'error');
      return;
    }

    const sizeStr = editDocFile
      ? (editDocFile.size > 1024 * 1024
          ? `${(editDocFile.size / (1024 * 1024)).toFixed(1)} MB`
          : `${(editDocFile.size / 1024).toFixed(1)} KB`)
      : '—';

    await addCustomerDocument(liveEditingCustomer.id, {
      category: editDocCategory,
      name: fileName,
      docTitle: resolvedDocName,
      size: sizeStr,
      file: editDocFile || null,
      uploadDate: new Date().toISOString().split('T')[0]
    });

    setEditDocName('Aadhaar Card');
    setEditDocCustomName('');
    setEditDocFile(null);
  };

  const handleDeleteDocInEditModal = (docId, docTitle) => {
    if (!liveEditingCustomer) return;
    if (window.confirm(`Delete document "${docTitle || 'Document'}" from customer profile?`)) {
      deleteCustomerDocument(liveEditingCustomer.id, docId);
    }
  };

  const handleDeleteCustomer = (c) => {
    if (!canEditOrDelete) {
      showToast('Permission denied: Only Admin and Ops roles can delete customers.', 'error');
      return;
    }
    setDeletingCustomer(c);
  };

  const confirmDeleteCustomer = async () => {
    if (!deletingCustomer) return;
    await deleteCustomer(deletingCustomer.id);
    setDeletingCustomer(null);
    reload();
  };

  const handleSaveCustomerEdit = async (e) => {
    e.preventDefault();
    if (!editingCustomer) return;
    const trimmedName = editForm.name.trim();
    if (!trimmedName || !isValidPersonOrEntityName(trimmedName)) {
      showToast('Please enter a valid Customer / Enterprise Name (must start with a letter)', 'error');
      return;
    }
    const digits = sanitizeMobileInput(editForm.mobile);
    if (!isValidIndianMobile(digits)) {
      showToast('Please enter a valid 10-digit Indian mobile number (starting with 6-9)', 'error');
      return;
    }
    const dupCust = findLocalCustomerByMobile(customers, digits, editingCustomer);
    if (dupCust) {
      showToast(`Mobile number already exists in database (${dupCust.name || dupCust.customerId || dupCust.id})`, 'error');
      return;
    }
    if (editForm.dob && editForm.dob > getISTDateISO()) {
      showToast('Date of Birth cannot be in the future', 'error');
      return;
    }
    const trimmedBusiness = editForm.business.trim();
    if (trimmedBusiness && !isValidPersonOrEntityName(trimmedBusiness)) {
      showToast('Please enter a valid Business / Occupation (must start with a letter)', 'error');
      return;
    }
    const trimmedCity = editForm.city.trim();
    if (trimmedCity && !isValidAlphaPlace(trimmedCity)) {
      showToast('Please enter a valid City / District (letters only)', 'error');
      return;
    }
    const trimmedState = editForm.state.trim();
    if (trimmedState && !isValidAlphaPlace(trimmedState)) {
      showToast('Please enter a valid State (letters only)', 'error');
      return;
    }
    const trimmedAddress = editForm.address.trim();
    if (trimmedAddress && !hasAlphanumericChar(trimmedAddress)) {
      showToast('Please enter a valid Registered Street Address', 'error');
      return;
    }
    const cleanedPan = editForm.panNumber.trim().toUpperCase();
    if (cleanedPan && !isValidPanNumber(cleanedPan)) {
      showToast('Invalid PAN format. Expected 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).', 'error');
      return;
    }
    const formattedMobile = `+91 ${digits}`;

    try {
      await updateCustomer(editingCustomer.id, {
        name: trimmedName,
        mobile: formattedMobile,
        dob: editForm.dob || '',
        panNumber: cleanedPan,
        business: trimmedBusiness,
        city: trimmedCity,
        state: trimmedState,
        address: trimmedAddress,
        source: editForm.source.trim(),
        referenceFrom: editForm.referenceFrom.trim(),
        remarks: editForm.remarks.trim()
      });
      setEditingCustomer(null);
    } catch {
      // Keep edit modal open; updateCustomer already rolls back & shows error toast
    }
  };

  // Scoped customers for Customer Directory
  // Only actual verified/converted customers (converted from Lead -> Bank Login or added directly as Customers) appear here.
  const scopedCustomers = useMemo(() => {
    const verifiedCustomersOnly = customers.filter(
      c => c.isCustomer || (c.services && c.services.length > 0)
    );

    if (isSalesManager) {
      return verifiedCustomersOnly.filter(
        c =>
          c.submittedBy === currentUser?.id ||
          c.referenceFrom?.includes(currentUser?.name) ||
          c.assignedTo === currentUser?.id
      );
    }
    if (currentUser?.role === 'RM') {
      return verifiedCustomersOnly.filter(c => c.assignedTo === currentUser?.id);
    }
    return verifiedCustomersOnly;
  }, [customers, isSalesManager, currentUser]);

  // Deep-link support from notifications (/customers?customerId=...&mobile=...)
  const queryCustomerId = searchParams.get('customerId') || '';
  const queryMobile = (searchParams.get('mobile') || '').replace(/\D/g, '').slice(-10);

  useEffect(() => {
    if (!queryCustomerId && !queryMobile) return;
    const matched = scopedCustomers.find(c => {
      if (queryCustomerId && (c.customerId === queryCustomerId || c.id === queryCustomerId)) {
        return true;
      }
      if (queryMobile) {
        const custMob = String(c.mobile || '').replace(/\D/g, '').slice(-10);
        if (custMob && custMob === queryMobile) return true;
      }
      return false;
    });

    if (matched) {
      setSearchTerm(matched.customerId || matched.id || matched.name || '');
      setSelectedCustomer(matched);
      // Clear deep-link query params once opened so closing the modal stays cleanly on /customers
      setSearchParams({}, { replace: true });
    } else if (queryMobile || queryCustomerId) {
      setSearchTerm(queryCustomerId || queryMobile);
    }
  }, [queryCustomerId, queryMobile, scopedCustomers, setSearchParams]);

  // Filtered dataset for export & deep-link lookup
  const filteredCustomers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return scopedCustomers.filter(c => {
      if (statusFilter !== 'All') {
        const flowLabel = resolveContactFlowStatus(c, bankLogins, leads).label;
        const matchesStatus =
          statusFilter === 'Bank Login (In Progress)'
            ? (flowLabel === statusFilter || flowLabel.startsWith('Bank Login'))
            : flowLabel === statusFilter;
        if (!matchesStatus) return false;
      }
      if (!q) return true;
      const matchesId = (c.customerId && c.customerId.toLowerCase().includes(q)) || (c.id && c.id.toLowerCase().includes(q));
      const matchesName = c.name && c.name.toLowerCase().includes(q);
      const matchesMobile = matchesMobileSearch(c.mobile, searchTerm) || matchesMobileSearch(c.altMobile, searchTerm);
      const matchesBusiness = c.business && c.business.toLowerCase().includes(q);
      const matchesCity = c.city && c.city.toLowerCase().includes(q);
      return matchesId || matchesName || matchesMobile || matchesBusiness || matchesCity;
    });
  }, [scopedCustomers, searchTerm, statusFilter, bankLogins, leads]);

  const handleExport = () => {
    const data = filteredCustomers.map(c => ({
      "Customer ID": c.customerId || c.id,
      "Name": c.name,
      "Mobile Contact": formatMobileNumber(c.mobile),
      "Alt Mobile": c.altMobile ? formatMobileNumber(c.altMobile) : '-',
      "Business": c.business || '-',
      "City": c.city || '-',
      "State": c.state,
      "Customer Type": c.customerType,
      "Database": c.databaseType,
      "Source": c.source,
      "Assigned RM": `${c.assignedName} (${c.assignedTo})`,
      "KYC Docs Count": c.documents?.length || 0,
      "Service Requests Count": c.services?.length || 0,
      "Created Date": c.createdAt
    }));
    exportToCSV(data, 'rajalakshmy_customers_master.csv');
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-6 text-white shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            Customer Directory & Profiles
          </h2>
          
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing || loading}
            className="flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/15 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/25 transition shadow-sm cursor-pointer disabled:opacity-60"
            title="Refresh customer directory"
          >
            {(isRefreshing || loading) ? (
              <FadeArc className="w-3.5 h-3.5 text-gold-300" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 text-gold-300" />
            )}
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>



          {/* Add Customer Button: Disabled/Hidden for RM role (Req: RM not able to add customer, able to add only in database menu) */}
          {currentUser?.role !== 'RM' && (
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-gold-500 hover:bg-gold-600 px-4 py-2 text-xs font-bold text-amber-950 shadow-md transition"
            >
              <Plus className="w-4 h-4" />
              <span>Add Customer</span>
            </button>
          )}
        </div>
      </div>

      {/* Total Customers Metric & Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
        {/* Total Customers Count Stat */}
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-burgundy-50 border border-burgundy-200 text-burgundy-900 shadow-sm">
            <Users className="w-6 h-6 text-burgundy-800" />
          </div>
          <div>
            <span className="text-[11px] uppercase font-bold text-slate-400 block tracking-wider">
              Total Customers
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">
                {serverTotalCustomers}
              </span>
              <span className="text-xs font-semibold text-slate-500">
                Active Profiles
              </span>
            </div>
          </div>
        </div>

        {/* Search & Status Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full md:max-w-2xl">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search customer name, mobile, business, city..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-4 text-xs bg-[#FAF6EF]/30 focus:bg-white focus:outline-none focus:border-burgundy-800 transition"
            />
          </div>
          <div className="relative sm:w-52 shrink-0">
            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
            <select
              aria-label="Filter by customer status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full rounded-xl border border-slate-300 py-2.5 pl-8 pr-3 text-xs font-semibold text-slate-700 bg-[#FAF6EF]/30 focus:bg-white focus:outline-none focus:border-burgundy-800 transition cursor-pointer"
            >
              <option value="All">All Statuses</option>
              <option value="Disbursed">Disbursed</option>
              <option value="Bank Login (In Progress)">Bank Login (In Progress)</option>
              <option value="Rejected">Rejected</option>
              <option value="Documents Collected">Documents Collected</option>
              <option value="Pending Docs">Pending Docs</option>
            </select>
          </div>
          {(searchTerm || statusFilter !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('All');
                setCurrentPage(1);
              }}
              className="flex items-center justify-center gap-1 rounded-xl border border-rose-700 bg-rose-600 hover:bg-rose-700 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Customer Master Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 bg-[#FAF6EF] border-b border-slate-200 text-xs font-bold text-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-burgundy-800" />
            <span>Customer Master Records</span>
            <span className="ml-1 px-2 py-0.5 rounded-full bg-burgundy-100 text-burgundy-900 text-[11px] font-bold">
              Total: {serverTotalCustomers}
            </span>
            {(searchTerm || statusFilter !== 'All') && (
              <span className="text-[11px] font-normal text-slate-500">
                ({serverTotalCustomers} matching)
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500">
            Page {currentPage} of {Math.max(1, Math.ceil(serverTotalCustomers / itemsPerPage))}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-700 min-w-[850px]">
            <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-center w-16">Sl No</th>
                <th className="px-4 py-3">Customer ID</th>
                <th className="px-4 py-3">Customer / Enterprise</th>
                <th className="px-4 py-3">Mobile Contact</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedData.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-400 italic">
                    No customers found matching your filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedData.map((c, idx) => {
                  const slNo = (currentPage - 1) * itemsPerPage + idx + 1;
                  const flow = resolveContactFlowStatus(c, bankLogins, leads);
                  return (
                    <tr key={c.id} className="hover:bg-[#FAF6EF]/60 transition">
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center justify-center h-6 w-6 rounded-md bg-burgundy-50 border border-burgundy-200 text-burgundy-900 font-bold text-xs">
                          {slNo}
                        </span>
                      </td>

                      <td className="px-4 py-3 font-mono font-bold text-burgundy-900">{c.customerId || c.id}</td>

                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{c.name}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-xs">{c.business || 'General Business'}</div>
                      </td>

                      <td className="px-4 py-3">
                        <span className="font-semibold text-slate-800">{formatMobileNumber(c.mobile)}</span>
                        {c.altMobile && (
                          <span className="text-[10px] text-slate-400 block">Alt: {formatMobileNumber(c.altMobile)}</span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <span className="font-medium text-slate-700">{c.city || '—'}</span>
                        <span className="text-[10px] text-slate-400 block">{c.state || ''}</span>
                      </td>

                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${flow.tone || flow.badgeClass || getStatusBadgeClass(flow.label || c.callingStatus || c.status)}`}>
                          {flow.label || c.callingStatus || c.status || 'Active'}
                        </span>
                        {flow.subtext && (
                          <span className="text-[10px] text-slate-500 block mt-0.5 truncate max-w-[160px]" title={flow.subtext}>
                            {flow.subtext}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => setSelectedCustomer(c)}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-burgundy-900 text-white hover:bg-burgundy-800 transition"
                            title="View Full Profile, Documents & Service History"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View</span>
                          </button>
                          {canEditOrDelete && (
                            <>
                             
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomer(c)}
                                className="flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition"
                                title="Delete Customer Record (Admin & Ops)"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </>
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

        {/* Pagination Footer */}
        <Pagination
          currentPage={currentPage}
          totalItems={serverTotalCustomers}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
          summaryLabel="customers"
        />
      </div>

      {/* Add Customer Modal */}
      <AddCustomerModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        defaultDatabase="old"
      />

      {/* Customer Detail & Service History Modal */}
      {selectedCustomer && (
        <CustomerDetailModal
          customer={selectedCustomer}
          onClose={() => setSelectedCustomer(null)}
        />
      )}

      {/* Edit Customer Profile & Documents Modal (Admin & Ops Roles) */}
      {editingCustomer && canEditOrDelete && liveEditingCustomer && createPortal(
        <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
          <div className="relative my-auto w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 px-6 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <span className="text-[10px] uppercase tracking-wider font-bold text-gold-300 block">
                  {liveEditingCustomer.customerId || liveEditingCustomer.id} • Admin &amp; Ops Edit
                </span>
                <h3 className="text-base font-bold text-white">Edit Customer Profile &amp; Documents</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tab Switcher: Profile Information vs KYC Documents */}
            <div className="flex border-b border-slate-200 bg-slate-50 px-6 pt-3 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditModalTab('profile')}
                className={`flex items-center gap-2 pb-2.5 px-3 text-xs font-bold border-b-2 transition ${
                  editModalTab === 'profile'
                    ? 'border-burgundy-900 text-burgundy-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Profile Details</span>
              </button>
              <button
                type="button"
                onClick={() => setEditModalTab('documents')}
                className={`flex items-center gap-2 pb-2.5 px-3 text-xs font-bold border-b-2 transition ${
                  editModalTab === 'documents'
                    ? 'border-burgundy-900 text-burgundy-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>KYC Documents &amp; Uploads</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  (liveEditingCustomer.documents || []).length > 0
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'
                }`}>
                  {(liveEditingCustomer.documents || []).length}
                </span>
              </button>
            </div>

            {/* TAB 1: Profile Details Form */}
            {editModalTab === 'profile' && (
              <form onSubmit={handleSaveCustomerEdit} className="p-6 space-y-4 overflow-y-auto flex-1">
                {/* Customer ID Notice (Read-only) */}
                <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                  <div className="flex items-center gap-2">
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                    <span className="font-semibold text-slate-600">Customer Unique ID:</span>
                    <span className="font-mono font-bold text-burgundy-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                      {liveEditingCustomer.customerId || liveEditingCustomer.id}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditModalTab('documents')}
                    className="flex items-center gap-1 text-[11px] font-bold text-burgundy-800 hover:underline"
                  >
                    <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{(liveEditingCustomer.documents || []).length} Documents Attached &rarr;</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Customer Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={editForm.name}
                      onChange={(e) => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Mobile Number <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      value={editForm.mobile}
                      onChange={(e) => setEditForm(prev => ({ ...prev, mobile: sanitizeMobileInput(e.target.value) }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 font-mono focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Date of Birth
                    </label>
                    <input
                      type="date"
                      max={getISTDateISO()}
                      value={editForm.dob}
                      onChange={(e) => setEditForm(prev => ({ ...prev, dob: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      PAN Card Number
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      placeholder="e.g. ABCDE1234F"
                      value={editForm.panNumber}
                      onChange={(e) =>
                        setEditForm(prev => ({
                          ...prev,
                          panNumber: sanitizePanInput(e.target.value)
                        }))
                      }
                      className="w-full text-xs font-mono font-bold uppercase rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Business / Enterprise
                    </label>
                    <input
                      type="text"
                      value={editForm.business}
                      onChange={(e) => setEditForm(prev => ({ ...prev, business: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Location / City
                    </label>
                    <input
                      type="text"
                      value={editForm.city}
                      onChange={(e) => setEditForm(prev => ({ ...prev, city: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      State
                    </label>
                    <input
                      type="text"
                      value={editForm.state}
                      onChange={(e) => setEditForm(prev => ({ ...prev, state: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Lead Source
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Bills, Reference, Activities"
                      value={editForm.source}
                      onChange={(e) => setEditForm(prev => ({ ...prev, source: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Reference From
                    </label>
                    <input
                      type="text"
                      placeholder="Optional reference name"
                      value={editForm.referenceFrom}
                      onChange={(e) => setEditForm(prev => ({ ...prev, referenceFrom: e.target.value }))}
                      className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Registered Address
                  </label>
                  <textarea
                    rows={2}
                    value={editForm.address}
                    onChange={(e) => setEditForm(prev => ({ ...prev, address: e.target.value }))}
                    className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Remarks / Notes
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Additional notes about this customer..."
                    value={editForm.remarks}
                    onChange={(e) => setEditForm(prev => ({ ...prev, remarks: e.target.value }))}
                    className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
                  />
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditModalTab('documents')}
                    className="flex items-center gap-1 text-xs font-bold text-burgundy-900 hover:text-burgundy-700"
                  >
                    <Upload className="w-3.5 h-3.5 text-gold-500" />
                    <span>Upload Documents &rarr;</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingCustomer(null)}
                      className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 text-xs font-bold text-white bg-burgundy-900 hover:bg-burgundy-800 rounded-xl shadow-md transition flex items-center gap-1.5"
                    >
                      <CheckCircle className="w-4 h-4 text-gold-300" />
                      <span>Save Profile Changes</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* TAB 2: Documents & Uploads */}
            {editModalTab === 'documents' && (
              <div className="p-6 space-y-5 overflow-y-auto flex-1">
                {/* Upload New Document Section */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-burgundy-900" />
                      <span>Upload New KYC / Supporting Document</span>
                    </h4>
                    <span className="text-[10px] font-bold text-slate-500">All file types • Auto-compressed (Max 50MB)</span>
                  </div>

                  <form onSubmit={handleUploadDocInEditModal} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Category <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={editDocCategory}
                          onChange={(e) => setEditDocCategory(e.target.value)}
                          className="w-full text-xs rounded-xl border border-slate-300 bg-white py-2 px-3 focus:outline-none focus:border-burgundy-800"
                        >
                          <option value="KYC 1">KYC 1 (Identity Proof)</option>
                          <option value="KYC 2">KYC 2 (PAN / Tax ID)</option>
                          <option value="KYC 3">KYC 3 (Business Proof)</option>
                          <option value="Other">Other / Additional</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Document Type <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={editDocName}
                          onChange={(e) => setEditDocName(e.target.value)}
                          className="w-full text-xs rounded-xl border border-slate-300 bg-white py-2 px-3 focus:outline-none focus:border-burgundy-800"
                        >
                          {DOCUMENT_NAME_OPTIONS.map((nameOpt) => (
                            <option key={nameOpt} value={nameOpt}>
                              {nameOpt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {editDocName === 'Others' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          Custom Document Title <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Memorandum of Understanding, Rental Receipt"
                          value={editDocCustomName}
                          onChange={(e) => setEditDocCustomName(e.target.value)}
                          className="w-full text-xs rounded-xl border border-slate-300 bg-white py-2 px-3 focus:outline-none focus:border-burgundy-800"
                        />
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2">
                        <label className="cursor-pointer flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition shadow-sm">
                          <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                          <span>{editDocFile ? editDocFile.name : 'Choose File...'}</span>
                          <input
                            type="file"
                            onChange={(e) => {
                              if (e.target.files && e.target.files[0]) {
                                setEditDocFile(e.target.files[0]);
                              }
                            }}
                            className="hidden"
                          />
                        </label>
                        {editDocFile && (
                          <span className="text-[10px] text-slate-500 font-mono">
                            {(editDocFile.size / (1024 * 1024)).toFixed(1)} MB
                          </span>
                        )}
                      </div>

                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-bold text-white bg-burgundy-900 hover:bg-burgundy-800 rounded-xl shadow transition flex items-center justify-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5 text-gold-300" />
                        <span>Upload Document</span>
                      </button>
                    </div>
                  </form>
                </div>

                {/* Existing Customer Documents List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                      <FileCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Attached Customer Documents</span>
                    </h4>
                    <span className="text-[11px] font-bold text-slate-500">
                      {(liveEditingCustomer.documents || []).length} Document{(liveEditingCustomer.documents || []).length !== 1 ? 's' : ''}
                    </span>
                  </div>

                  {(liveEditingCustomer.documents || []).length === 0 ? (
                    <div className="py-8 text-center rounded-xl border border-dashed border-slate-300 bg-slate-50">
                      <FileText className="w-8 h-8 text-slate-300 mx-auto mb-1.5" />
                      <p className="text-xs font-bold text-slate-600">No Documents Uploaded Yet</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">Use the upload box above to attach Aadhaar, PAN, GST, or Bank statements.</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
                      {(liveEditingCustomer.documents || []).map((doc, idx) => (
                        <div
                          key={doc.id || idx}
                          className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 transition"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-burgundy-50 border border-burgundy-100 text-burgundy-900">
                              <FileText className="w-4 h-4 text-burgundy-800" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h5 className="text-xs font-bold text-slate-900 truncate">
                                  {doc.docTitle || doc.name}
                                </h5>
                                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                                  {doc.category || 'KYC'}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                                {doc.name} • {doc.size || '1.2 MB'} • {doc.uploadDate || 'Uploaded'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePreviewDoc(liveEditingCustomer.id, doc)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 transition cursor-pointer"
                              title="Preview stored document"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openOrDownloadDocument({ customerId: liveEditingCustomer.id, doc, download: true, showToast })}
                              className="p-1.5 text-burgundy-800 hover:bg-burgundy-50 rounded-lg border border-burgundy-200 transition"
                              title="Download stored document"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteDocInEditModal(doc.id, doc.docTitle || doc.name)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 transition"
                              title="Delete this document"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bottom navigation */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditModalTab('profile')}
                    className="flex items-center gap-1 text-xs font-bold text-burgundy-900 hover:text-burgundy-700"
                  >
                    &larr; Back to Profile Details
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCustomer(null)}
                    className="px-5 py-2 text-xs font-bold text-white bg-burgundy-900 hover:bg-burgundy-800 rounded-xl shadow-md transition"
                  >
                    Done &amp; Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {deletingCustomer && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-900 to-rose-800 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Trash2 className="w-5 h-5 text-rose-200" />
                <h3 className="text-sm font-bold">Confirm Delete Customer</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                className="p-1 rounded-lg hover:bg-white/15 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-3">
              <p>
                Are you sure you want to delete customer record for{' '}
                <span className="font-bold text-slate-900">{deletingCustomer.name}</span>{' '}
                (<span className="font-mono">{deletingCustomer.customerId || deletingCustomer.id}</span>)?
              </p>
              <p className="text-rose-700 font-medium">This action cannot be undone.</p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingCustomer(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-xs transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteCustomer}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs shadow-sm transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Customer</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <DocumentPreviewModal
        previewDoc={previewDoc}
        loading={previewLoading}
        onClose={handleClosePreview}
        onDownload={() => previewDoc && openOrDownloadDocument({ customerId: previewDoc.customerId, doc: previewDoc.doc, download: true, showToast })}
      />
    </div>
  );
};
