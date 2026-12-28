import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useCRM } from '../../context/CRMContext';
import { useAuth } from '../../context/AuthContext';
import {
  X,
  User,
  Phone,
  Building,
  MapPin,
  Calendar,
  FileText,
  FileCheck,
  Plus,
  Trash2,
  Clock,
  CheckCircle,
  Briefcase,
  Upload,
  History,
  Download,
  Edit3,
  Eye,
  FileDown
} from 'lucide-react';
import { formatDate, getStatusBadgeClass, formatMobileNumber, sanitizeMobileInput, sanitizePanInput, isValidPanNumber, isValidIndianMobile, findLocalCustomerByMobile, isValidPersonOrEntityName, isValidAlphaPlace, isValidInterestRate, hasAlphanumericChar, getISTDateISO } from '../../utils/formatters';
import { MAX_KYC_FILE_BYTES, openOrDownloadDocument, fetchAppLogoForPdf, fetchDocumentPagesForPdf } from '../../utils/documentUtils';
import { NumberLifecycleModal } from '../common/NumberLifecycleModal';
import { DocumentPreviewModal } from '../common/DocumentPreviewModal';
import { DOCUMENT_NAME_OPTIONS } from './AddCustomerModal';

const getDefaultDocLabelForKycNumber = (kycNumber = 1) => {
  const defaults = [
    'Aadhaar Card',
    'PAN Card',
    'GST Registration Certificate',
    'Bank Statement (Last 6 Months)',
    'ITR / Form 16 (Last 2 Years)'
  ];
  return defaults[kycNumber - 1] || 'Others';
};

const getNextKycNumber = (existingDocs = [], currentRows = []) => {
  const used = new Set();
  const collect = (cat) => {
    const m = String(cat || '').trim().match(/^KYC\s*(\d+)$/i);
    if (m) used.add(parseInt(m[1], 10));
  };
  (existingDocs || []).forEach(d => collect(d?.category));
  (currentRows || []).forEach(r => collect(r?.category));
  let n = 1;
  while (used.has(n)) n += 1;
  return n;
};

const createDocUploadRow = (kycNumber = 1) => {
  const category = `KYC ${kycNumber}`;
  return {
    id: `doc-row-${Date.now()}-${kycNumber}-${Math.random().toString(36).slice(2, 6)}`,
    category,
    label: getDefaultDocLabelForKycNumber(kycNumber),
    customLabel: '',
    file: null,
    errors: {}
  };
};

export const CustomerDetailModal = ({ customer: initialCustomer, onClose }) => {
  const {
    customers = [],
    bankLogins = [],
    updateCustomer,
    updateBankLogin,
    addCustomerDocument,
    deleteCustomerDocument,
    addCustomerService,
    updateCustomerService,
    deleteCustomerService,
    startCallingCustomer,
    calls
  } = useCRM();
  const { currentUser, canEditOrDelete, showToast } = useAuth();

  const customer = initialCustomer ? (customers.find(c => c.id === initialCustomer.id) || initialCustomer) : null;

  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'documents' | 'services' | 'calls'
  const [panInput, setPanInput] = useState(() => customer?.panNumber || customer?.pan || '');
  const [panError, setPanError] = useState('');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [profileEditForm, setProfileEditForm] = useState({
    name: '',
    dob: '',
    mobile: '',
    business: '',
    city: '',
    state: '',
    address: '',
    panNumber: '',
    source: '',
    referenceFrom: ''
  });
  const [editingBankLoginId, setEditingBankLoginId] = useState(null);
  const [bankEditForm, setBankEditForm] = useState({
    bankName: '',
    bankId: '',
    loanType: '',
    loanAmount: '',
    interestRate: '',
    loginDate: '',
    status: 'In Progress',
    remarks: ''
  });

  useEffect(() => {
    setPanInput(customer?.panNumber || customer?.pan || '');
    setPanError('');
    setIsEditingProfile(false);
    setEditingBankLoginId(null);
    setEditingServiceId(null);
    setShowAddService(false);
    setConfirmDeleteDoc(null);
    setConfirmDeleteService(null);
    setDocUploadRows([createDocUploadRow(getNextKycNumber(customer?.documents, []))]);
    setPreviewDoc(prev => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  }, [customer?.id, customer?.panNumber, customer?.pan]);

  // Multi-row Document upload state
  const [docUploadRows, setDocUploadRows] = useState(() => [
    createDocUploadRow(getNextKycNumber(initialCustomer?.documents, []))
  ]);
  const [isUploadingDocs, setIsUploadingDocs] = useState(false);
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null);

  // New Service request state
  const [showAddService, setShowAddService] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [serviceDetails, setServiceDetails] = useState('');
  const [serviceRemarks, setServiceRemarks] = useState('');
  const [editingServiceId, setEditingServiceId] = useState(null);
  const [confirmDeleteService, setConfirmDeleteService] = useState(null);
  const [serviceEditForm, setServiceEditForm] = useState({
    serviceName: '',
    status: 'In Review',
    requestDate: '',
    details: '',
    remarks: ''
  });
  const [showLifecycleModal, setShowLifecycleModal] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    };
  }, [previewDoc?.objectUrl]);

  const handleClosePreview = () => {
    if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    setPreviewDoc(null);
  };

  const handlePreviewDoc = async (doc) => {
    setPreviewLoading(true);
    await openOrDownloadDocument({
      customerId: customer.id,
      doc,
      download: false,
      showToast,
      onPreview: (data) => setPreviewDoc(data)
    });
    setPreviewLoading(false);
  };

  if (!customer) return null;

  const handleSavePan = (e) => {
    e.preventDefault();
    if (!canEditOrDelete) {
      showToast('Permission denied: Only Admin and Ops can update PAN details.', 'error');
      return;
    }
    const cleanedPan = panInput.trim().toUpperCase();
    if (cleanedPan && !isValidPanNumber(cleanedPan)) {
      const msg = 'Invalid PAN format. Expected 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).';
      setPanError(msg);
      showToast(msg, 'error');
      return;
    }
    setPanError('');
    updateCustomer(customer.id, { panNumber: cleanedPan });
  };

  const handleAddUploadRow = () => {
    setDocUploadRows(prev => {
      const nextNum = getNextKycNumber(customer?.documents, prev);
      return [...prev, createDocUploadRow(nextNum)];
    });
  };

  const handleRemoveUploadRow = (rowId) => {
    setDocUploadRows(prev => {
      if (prev.length <= 1) return prev;
      const remaining = prev.filter(r => r.id !== rowId);
      const assigned = [];
      return remaining.map(row => {
        const nextNum = getNextKycNumber(customer?.documents, assigned);
        const nextCat = `KYC ${nextNum}`;
        const prevNumMatch = String(row.category || '').match(/^KYC\s*(\d+)$/i);
        const prevDefault = prevNumMatch ? getDefaultDocLabelForKycNumber(parseInt(prevNumMatch[1], 10)) : '';
        const nextDefault = getDefaultDocLabelForKycNumber(nextNum);
        const shouldUpdateLabel = !row.label || row.label === prevDefault;
        const updated = {
          ...row,
          category: nextCat,
          label: shouldUpdateLabel ? nextDefault : row.label
        };
        assigned.push(updated);
        return updated;
      });
    });
  };

  const updateUploadRow = (rowId, patch) => {
    setDocUploadRows(prev => prev.map(r => (r.id === rowId ? { ...r, ...patch } : r)));
  };

  const handleDocUpload = async (e) => {
    e.preventDefault();
    if (isUploadingDocs) return;

    let hasErrors = false;
    const validatedRows = docUploadRows.map(row => {
      const nextErrors = {};
      if (!row.category) {
        nextErrors.category = 'Please select a Document Category';
      }
      const resolvedLabel = row.label === 'Others' ? String(row.customLabel || '').trim() : String(row.label || '').trim();
      if (!resolvedLabel || (row.label === 'Others' && !hasAlphanumericChar(resolvedLabel))) {
        nextErrors.label = row.label === 'Others' ? 'Please enter a valid custom document name' : 'Please select a Document Label';
      }
      if (!row.file) {
        nextErrors.file = 'Please choose a file to upload';
      }
      if (Object.keys(nextErrors).length > 0) hasErrors = true;
      return { ...row, errors: nextErrors };
    });

    if (hasErrors) {
      setDocUploadRows(validatedRows);
      showToast('Please fill all mandatory document fields.', 'error');
      return;
    }

    for (const row of docUploadRows) {
      if (row.file && row.file.size > MAX_KYC_FILE_BYTES) {
        showToast(`"${row.file.name}" exceeds the 50 MB upload limit.`, 'error');
        return;
      }
    }

    const existingDocs = customer.documents || [];
    const seenBatchKeys = new Set();

    const preparedPayloads = [];
    for (const row of docUploadRows) {
      const trimmedLabel = row.label === 'Others'
        ? String(row.customLabel || '').trim()
        : String(row.label || '').trim();
      const categoryLabel = row.category;

      const origName = row.file.name || '';
      const dotIdx = origName.lastIndexOf('.');
      const ext = dotIdx > 0 ? origName.slice(dotIdx) : '';
      const safeLabelBase = trimmedLabel.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');
      const labeledFileName = `${safeLabelBase || 'document'}${ext}`;

      const isDupExisting = existingDocs.some(d => {
        if (!d) return false;
        const sameName = String(d.name || '').trim().toLowerCase() === labeledFileName.toLowerCase();
        const sameCat = String(d.category || '').trim().toLowerCase() === categoryLabel.toLowerCase();
        const sameTitle = String(d.docTitle || '').trim().toLowerCase() === trimmedLabel.toLowerCase();
        return sameName || (sameCat && sameTitle);
      });

      const batchKey = `${categoryLabel.toLowerCase()}::${trimmedLabel.toLowerCase()}`;
      if (isDupExisting || seenBatchKeys.has(batchKey)) {
        showToast(`"${trimmedLabel}" under ${row.category} is already uploaded or duplicated.`, 'error');
        return;
      }
      seenBatchKeys.add(batchKey);

      const size = row.file.size > 1024 * 1024
        ? `${(row.file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${(row.file.size / 1024).toFixed(1)} KB`;

      preparedPayloads.push({
        category: categoryLabel,
        name: labeledFileName,
        docTitle: trimmedLabel,
        size,
        file: row.file,
        silent: docUploadRows.length > 1
      });
    }

    setIsUploadingDocs(true);
    let uploadedCount = 0;
    const failedRows = [];
    try {
      for (let i = 0; i < preparedPayloads.length; i += 1) {
        const res = await addCustomerDocument(customer.id, preparedPayloads[i]);
        if (res) {
          uploadedCount += 1;
        } else {
          failedRows.push(docUploadRows[i]);
        }
      }
      if (failedRows.length > 0) {
        showToast(
          uploadedCount > 0
            ? `${uploadedCount} uploaded, ${failedRows.length} failed. Please review remaining row(s).`
            : 'Document upload failed. Please try again.',
          'error'
        );
        setDocUploadRows(failedRows);
      } else {
        if (preparedPayloads.length > 1 && uploadedCount > 0) {
          showToast(`${uploadedCount} KYC document${uploadedCount > 1 ? 's' : ''} uploaded successfully.`, 'success');
        }
        const nextAfterUpload = getNextKycNumber(
          [...(customer?.documents || []), ...preparedPayloads],
          []
        );
        setDocUploadRows([createDocUploadRow(nextAfterUpload)]);
        e.target.reset();
      }
    } finally {
      setIsUploadingDocs(false);
    }
  };

  const normalizeServiceDate = (val) => (
    val
      ? String(val).slice(0, 10)
      : new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );

  const hasDuplicateService = (targetName, targetDate, excludeId = null) => {
    const normName = String(targetName || '').trim().toLowerCase();
    const normDate = normalizeServiceDate(targetDate);
    if (!normName) return false;
    return (customer.services || []).some(s =>
      s &&
      s.id !== excludeId &&
      String(s.serviceName || '').trim().toLowerCase() === normName &&
      normalizeServiceDate(s.requestDate) === normDate
    );
  };

  const SERVICE_OPTIONS = [
    'MSME Udyam Registration & Subsidy',
    'Working Capital / CC Loan Advisory',
    'Project Loan & Machinery Finance',
    'GST & Financial Audit Compliance',
    'Export Credit Insurance & LC Advisory'
  ];

  const handleServiceSubmit = (e) => {
    e.preventDefault();
    if (!serviceName.trim()) {
      showToast('Please select a Service Name / Type', 'error');
      return;
    }

    if (hasDuplicateService(serviceName, null)) {
      showToast(`"${serviceName.trim()}" is already recorded for today.`, 'error');
      return;
    }

    addCustomerService(customer.id, {
      serviceName,
      details: serviceDetails,
      status: 'In Review',
      remarks: serviceRemarks
    });

    setServiceName('');
    setServiceDetails('');
    setServiceRemarks('');
    setShowAddService(false);
  };

  const handleStartEditService = (srv) => {
    setEditingServiceId(srv.id);
    setServiceEditForm({
      serviceName: srv.serviceName || '',
      status: srv.status || 'In Review',
      requestDate: srv.requestDate ? String(srv.requestDate).slice(0, 10) : '',
      details: srv.details || '',
      remarks: srv.remarks || ''
    });
  };

  const handleSaveEditService = async (e) => {
    e.preventDefault();
    if (!editingServiceId) return;
    if (!serviceEditForm.serviceName.trim()) {
      showToast('Please select a Service Name / Type', 'error');
      return;
    }
    if (serviceEditForm.requestDate && serviceEditForm.requestDate > getISTDateISO()) {
      showToast('Requested Date cannot be in the future', 'error');
      return;
    }
    if (hasDuplicateService(serviceEditForm.serviceName, serviceEditForm.requestDate, editingServiceId)) {
      showToast(`"${serviceEditForm.serviceName.trim()}" already exists for this date.`, 'error');
      return;
    }
    await updateCustomerService(customer.id, editingServiceId, {
      serviceName: serviceEditForm.serviceName.trim(),
      status: serviceEditForm.status,
      requestDate: serviceEditForm.requestDate || null,
      details: serviceEditForm.details.trim(),
      remarks: serviceEditForm.remarks.trim()
    });
    setEditingServiceId(null);
  };

  const custMob10 = String(customer.mobile || '').replace(/\D/g, '').slice(-10);
  const linkedBankLogins = (bankLogins || []).filter(b =>
    (b.customerId && (b.customerId === customer.id || b.customerId === customer.customerId)) ||
    (b.databaseId && (b.databaseId === customer.id || b.databaseId === customer.databaseId)) ||
    (custMob10 && custMob10.length === 10 && String(b.mobile || '').replace(/\D/g, '').slice(-10) === custMob10)
  );
  const primaryBankLogin = linkedBankLogins[0] || null;
  const resolvedDob = customer.dob || primaryBankLogin?.dob || '';
  const resolvedBusiness = customer.business || primaryBankLogin?.business || '';
  const resolvedCity = customer.city || primaryBankLogin?.city || '';
  const resolvedAddress = customer.address || primaryBankLogin?.address || '';

  const customerCalls = calls.filter(c =>
    (c.databaseId && (c.databaseId === customer.id || c.databaseId === customer.databaseId)) ||
    (c.customerId && (c.customerId === customer.id || c.customerId === customer.customerId)) ||
    (custMob10 && custMob10.length === 10 && String(c.mobile || '').replace(/\D/g, '').slice(-10) === custMob10)
  );

  const handleExportCustomerPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const margin = 14;
      const contentWidth = pageWidth - margin * 2;

      // Top Brand Header with Logo
      const logoData = await fetchAppLogoForPdf();
      pdf.setFillColor(95, 2, 22);
      pdf.rect(0, 0, pageWidth, 28, 'F');
      let headerTextX = margin;
      if (logoData) {
        const boxSize = 20;
        const boxX = margin;
        const boxY = 4;
        pdf.setFillColor(255, 255, 255);
        pdf.roundedRect(boxX, boxY, boxSize, boxSize, 2, 2, 'F');
        const innerMax = boxSize - 4;
        const scale = Math.min(innerMax / Math.max(logoData.width, 1), innerMax / Math.max(logoData.height, 1));
        const drawW = logoData.width * scale;
        const drawH = logoData.height * scale;
        const drawX = boxX + (boxSize - drawW) / 2;
        const drawY = boxY + (boxSize - drawH) / 2;
        pdf.addImage(logoData.dataUrl, logoData.format, drawX, drawY, drawW, drawH);
        headerTextX = boxX + boxSize + 5;
      }
      pdf.setTextColor(255, 255, 255);
      pdf.setFontSize(15);
      pdf.setFont('helvetica', 'bold');
      pdf.text('RAJALAKSHMY ASSOCIATES', headerTextX, 12);
      pdf.setFontSize(9.5);
      pdf.setFont('helvetica', 'normal');
      pdf.text('Customer Complete Profile & Dossier', headerTextX, 19);
      pdf.setFontSize(8.5);
      pdf.text(`Exported: ${formatDate(new Date().toISOString())}`, pageWidth - margin, 19, { align: 'right' });

      let cursorY = 36;

      const addSectionTitle = (title) => {
        if (cursorY > pageHeight - 28) {
          pdf.addPage();
          cursorY = 16;
        }
        pdf.setTextColor(95, 2, 22);
        pdf.setFontSize(11);
        pdf.setFont('helvetica', 'bold');
        pdf.text(title, margin, cursorY);
        cursorY += 3;
      };

      // 1. Customer Profile & Contact Information
      addSectionTitle('1. Customer Profile & Contact Information');
      const profileRows = [
        ['Customer Name', customer.name || 'N/A', 'Customer ID', customer.customerId || customer.id || 'N/A'],
        ['Database ID', customer.databaseId || 'N/A', 'Type / Partition', `${customer.databaseType || '—'} / ${customer.customerType || '—'}`],
        ['Primary Mobile', formatMobileNumber(customer.mobile) || 'N/A', 'Date of Birth', resolvedDob ? formatDate(resolvedDob) : 'N/A'],
        ['Business / Enterprise', resolvedBusiness || 'N/A', 'PAN Card Number', customer.panNumber || customer.pan || 'Not Verified'],
        ['Location / City & State', [resolvedCity, customer.state].filter(Boolean).join(', ') || 'N/A', 'Assigned Executive', customer.assignedName || 'General Pool'],
        ['Calling / Flow Status', customer.callingStatus || customer.status || 'Active', 'Registered Date', customer.createdAt ? formatDate(customer.createdAt) : 'N/A'],
        ['Lead Source', customer.source || 'N/A', 'Reference From', customer.referenceFrom || 'N/A'],
        ['Registered Address', resolvedAddress || 'N/A', 'Profile Remarks', customer.remarks || '—']
      ];

      autoTable(pdf, {
        startY: cursorY,
        body: profileRows,
        theme: 'grid',
        margin: { left: margin, right: margin },
        styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [30, 41, 59] },
        columnStyles: {
          0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 36 },
          1: { cellWidth: 55 },
          2: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 36 },
          3: { cellWidth: 55 }
        }
      });
      cursorY = pdf.lastAutoTable.finalY + 8;

      // 2. Bank Syndication & Loan Specifications
      addSectionTitle(`2. Bank Syndication & Loan Specifications (${linkedBankLogins.length})`);
      if (linkedBankLogins.length > 0) {
        autoTable(pdf, {
          startY: cursorY,
          head: [['File #', 'Bank Name', 'Bank ID', 'Loan Type', 'Amount', 'Rate', 'Login Date', 'Status', 'RM / Remarks']],
          body: linkedBankLogins.map((b, idx) => [
            b.fileNumber ? `#${b.fileNumber}` : `#${idx + 1}`,
            b.bankName || 'N/A',
            b.bankId || '—',
            b.loanType || '—',
            b.loanAmount ? `Rs. ${Number(b.loanAmount).toLocaleString('en-IN')}` : '—',
            b.interestRate
              ? (String(b.interestRate).includes('%') ? String(b.interestRate) : `${b.interestRate}%`)
              : '—',
            b.loginDate ? formatDate(b.loginDate) : '—',
            b.status || 'In Progress',
            [b.assignedRMName, b.remarks].filter(Boolean).join(' • ') || '—'
          ]),
          theme: 'striped',
          margin: { left: margin, right: margin },
          headStyles: { fillColor: [95, 2, 22], textColor: 255, fontSize: 8 },
          styles: { fontSize: 7.8, cellPadding: 2 }
        });
        cursorY = pdf.lastAutoTable.finalY + 8;
      } else {
        pdf.setTextColor(100, 116, 139);
        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'italic');
        pdf.text('No bank login records found.', margin, cursorY + 3);
        cursorY += 10;
      }

      // 3. Service History
      const services = customer.services || [];
      addSectionTitle(`3. Service History (${services.length})`);
      if (services.length > 0) {
        autoTable(pdf, {
          startY: cursorY,
          head: [['Service Name / Type', 'Status', 'Requested Date', 'Details', 'Remarks']],
          body: services.map(s => [
            s.serviceName || '—',
            s.status || 'In Review',
            formatDate(s.requestDate || s.createdAt) || '—',
            s.details || '—',
            s.remarks || '—'
          ]),
          theme: 'striped',
          margin: { left: margin, right: margin },
          headStyles: { fillColor: [95, 2, 22], textColor: 255, fontSize: 8 },
          styles: { fontSize: 8, cellPadding: 2 }
        });
        cursorY = pdf.lastAutoTable.finalY + 8;
      } else {
        pdf.setTextColor(100, 116, 139);
        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'italic');
        pdf.text('No service history recorded.', margin, cursorY + 3);
        cursorY += 10;
      }

      // 4. Call & Telecalling History
      addSectionTitle(`4. Call & Telecalling History (${customerCalls.length})`);
      if (customerCalls.length > 0) {
        autoTable(pdf, {
          startY: cursorY,
          head: [['Date', 'Time', 'Caller', 'Outcome', 'Reminder Date', 'Remarks']],
          body: customerCalls.map(c => [
            formatDate(c.callDate || c.calledAt) || '—',
            c.callTime || '—',
            c.callerName || c.employeeName || '—',
            c.outcome || '—',
            c.reminderDate ? formatDate(c.reminderDate) : '—',
            c.remarks || '—'
          ]),
          theme: 'striped',
          margin: { left: margin, right: margin },
          headStyles: { fillColor: [95, 2, 22], textColor: 255, fontSize: 8 },
          styles: { fontSize: 7.8, cellPadding: 2 }
        });
        cursorY = pdf.lastAutoTable.finalY + 8;
      } else {
        pdf.setTextColor(100, 116, 139);
        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'italic');
        pdf.text('No telecalling logs recorded.', margin, cursorY + 3);
        cursorY += 10;
      }

      // 5. KYC & Verification Documents (+ Uploaded Images if any)
      const docs = customer.documents || [];
      addSectionTitle(`5. KYC & Verification Documents (${docs.length})`);
      if (docs.length > 0) {
        autoTable(pdf, {
          startY: cursorY,
          head: [['#', 'Category', 'Document Name / Label', 'Size', 'Upload Date']],
          body: docs.map((d, idx) => {
            const rawSize = String(d.size || '').trim();
            const cleanSize = rawSize.includes('→')
              ? rawSize.split('→').pop().trim()
              : (rawSize || '—');
            return [
              idx + 1,
              d.category || '—',
              d.docTitle || d.name || '—',
              cleanSize,
              formatDate(d.uploadDate) || '—'
            ];
          }),
          theme: 'striped',
          margin: { left: margin, right: margin },
          headStyles: { fillColor: [95, 2, 22], textColor: 255, fontSize: 8 },
          styles: { fontSize: 8, cellPadding: 2.5, overflow: 'linebreak' },
          columnStyles: {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 38 },
            2: { cellWidth: 'auto' },
            3: { cellWidth: 24, halign: 'right' },
            4: { cellWidth: 26, halign: 'center' }
          }
        });
        cursorY = pdf.lastAutoTable.finalY + 8;

        // Embed uploaded images and PDF pages when available
        const resolvedVisuals = await Promise.all(
          docs.map(async (d) => ({
            doc: d,
            pages: await fetchDocumentPagesForPdf({ customerId: customer.id, doc: d })
          }))
        );
        const visualEntries = resolvedVisuals.filter((item) => item.pages.length > 0);

        if (visualEntries.length > 0) {
          addSectionTitle('Uploaded Documents & Attachments');
          for (const { doc: d, pages } of visualEntries) {
            for (const pg of pages) {
              const maxImgW = contentWidth;
              const maxImgH = pageHeight - margin * 2 - 20;
              const ratio = Math.min(maxImgW / pg.width, maxImgH / pg.height, 1);
              const drawW = pg.width * ratio;
              const drawH = pg.height * ratio;

              if (cursorY + drawH + 16 > pageHeight - margin) {
                pdf.addPage();
                cursorY = 16;
              }

              pdf.setTextColor(51, 65, 85);
              pdf.setFontSize(8.5);
              pdf.setFont('helvetica', 'bold');
              const label = `${d.category || 'Document'} — ${d.docTitle || d.name}${pg.pageLabel ? ` (${pg.pageLabel})` : ''}`;
              pdf.text(label, margin, cursorY);
              cursorY += 3;

              pdf.setDrawColor(203, 213, 225);
              pdf.rect(margin, cursorY, drawW, drawH);
              pdf.addImage(pg.dataUrl, pg.format, margin, cursorY, drawW, drawH);
              cursorY += drawH + 8;
            }
          }
        }
      } else {
        pdf.setTextColor(100, 116, 139);
        pdf.setFontSize(8.5);
        pdf.setFont('helvetica', 'italic');
        pdf.text('No KYC documents uploaded.', margin, cursorY + 3);
      }

      const safeName = String(customer.name || 'Customer').replace(/[^a-zA-Z0-9_-]+/g, '_');
      const idTag = customer.customerId || customer.id || 'PROFILE';
      pdf.save(`${safeName}_${idTag}_Profile.pdf`);
      showToast('Customer PDF exported successfully', 'success');
    } catch (err) {
      console.error('Customer PDF export failed:', err);
      showToast('Failed to export customer PDF', 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
      <div className="relative my-auto w-full max-w-4xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-burgundy-900 via-burgundy-800 to-burgundy-950 px-4 sm:px-6 py-3.5 sm:py-4 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-gold-400 text-burgundy-950 shadow-md font-bold text-lg">
              {customer.name ? customer.name.charAt(0) : 'C'}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h2 className="text-base sm:text-lg font-bold truncate">{customer.name}</h2>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-white/20 px-2 py-0.5 rounded-full border border-white/30 text-gold-300">
                  {customer.databaseType} / {customer.customerType}
                </span>
              </div>
              <div className="text-xs text-white/70">
               
                {(customer.isCustomer && (customer.customerId || String(customer.id || '').startsWith('RA-CUST-'))) ? (
                  <>Customer ID: <span className="font-mono text-gold-300 font-semibold">{customer.customerId || customer.id}</span> • </>
                ) : null}
                Assigned to: <span className="text-white font-medium">{customer.assignedName || 'General Pool'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 bg-[#FAF6EF] px-3 sm:px-6 text-xs font-bold overflow-x-auto whitespace-nowrap shrink-0">
          <button
            onClick={() => setActiveTab('details')}
            className={`py-3 px-4 border-b-2 transition flex items-center gap-2 ${
              activeTab === 'details'
                ? 'border-burgundy-800 text-burgundy-900 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <User className="w-4 h-4" />
            Profile & Overview
          </button>
          <button
            onClick={() => setActiveTab('documents')}
            className={`py-3 px-4 border-b-2 transition flex items-center gap-2 ${
              activeTab === 'documents'
                ? 'border-burgundy-800 text-burgundy-900 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileCheck className="w-4 h-4" />
            KYC & Documents ({customer.documents?.length || 0})
          </button>
          <button
            onClick={() => setActiveTab('services')}
            className={`py-3 px-4 border-b-2 transition flex items-center gap-2 ${
              activeTab === 'services'
                ? 'border-burgundy-800 text-burgundy-900 bg-white'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Briefcase className="w-4 h-4" />
            Service History ({customer.services?.length || 0})
          </button>
        </div>

        {/* Modal Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {/* TAB 1: DETAILS */}
          {activeTab === 'details' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 space-y-3">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                    <span className="text-xs font-bold uppercase tracking-wider text-burgundy-900">
                      Contact & Personal Information
                    </span>
                    {canEditOrDelete && !isEditingProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          let normDob = resolvedDob || '';
                          if (normDob && /^\d{2}[/-]\d{2}[/-]\d{4}$/.test(normDob)) {
                            const [dd, mm, yyyy] = normDob.split(/[/-]/);
                            normDob = `${yyyy}-${mm}-${dd}`;
                          }
                          setProfileEditForm({
                            name: customer.name || primaryBankLogin?.customerName || '',
                            dob: normDob,
                            mobile: sanitizeMobileInput(customer.mobile || ''),
                            business: resolvedBusiness || '',
                            city: resolvedCity || '',
                            state: customer.state || '',
                            address: resolvedAddress || '',
                            panNumber: (customer.panNumber || customer.pan || '').toUpperCase(),
                            source: customer.source || '',
                            referenceFrom: customer.referenceFrom || ''
                          });
                          setIsEditingProfile(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-burgundy-50 hover:border-burgundy-300 text-[11px] font-bold text-slate-700 hover:text-burgundy-900 transition cursor-pointer"
                        title="Edit Customer Profile Details"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>

                  {isEditingProfile ? (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const trimmedName = profileEditForm.name.trim();
                        if (!trimmedName || !isValidPersonOrEntityName(trimmedName)) {
                          showToast('Please enter a valid Customer Name (must start with a letter)', 'error');
                          return;
                        }
                        if (profileEditForm.dob && profileEditForm.dob > getISTDateISO()) {
                          showToast('Date of Birth cannot be in the future', 'error');
                          return;
                        }
                        const mobDigits = sanitizeMobileInput(profileEditForm.mobile);
                        if (!isValidIndianMobile(mobDigits)) {
                          showToast('Please enter a valid 10-digit Indian mobile number (starting with 6-9)', 'error');
                          return;
                        }
                        const dupCust = findLocalCustomerByMobile(customers, mobDigits, customer);
                        if (dupCust) {
                          showToast(`Mobile number already exists in database (${dupCust.name || dupCust.customerId || dupCust.id})`, 'error');
                          return;
                        }
                        const trimmedBusiness = profileEditForm.business.trim();
                        if (trimmedBusiness && !isValidPersonOrEntityName(trimmedBusiness)) {
                          showToast('Please enter a valid Business / Enterprise (must start with a letter)', 'error');
                          return;
                        }
                        const trimmedCity = profileEditForm.city.trim();
                        if (trimmedCity && !isValidAlphaPlace(trimmedCity)) {
                          showToast('Please enter a valid City / District (letters only)', 'error');
                          return;
                        }
                        const trimmedState = profileEditForm.state.trim();
                        if (trimmedState && !isValidAlphaPlace(trimmedState)) {
                          showToast('Please enter a valid State (letters only)', 'error');
                          return;
                        }
                        const trimmedAddress = profileEditForm.address.trim();
                        if (trimmedAddress && !hasAlphanumericChar(trimmedAddress)) {
                          showToast('Please enter a valid Address', 'error');
                          return;
                        }
                        const cleanedProfilePan = profileEditForm.panNumber.trim().toUpperCase();
                        if (cleanedProfilePan && !isValidPanNumber(cleanedProfilePan)) {
                          showToast('Invalid PAN format. Expected 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).', 'error');
                          return;
                        }
                        try {
                          await updateCustomer(customer.id, {
                            name: trimmedName,
                            dob: profileEditForm.dob || '',
                            mobile: `+91 ${mobDigits}`,
                            business: trimmedBusiness,
                            city: trimmedCity,
                            state: trimmedState,
                            address: trimmedAddress,
                            panNumber: cleanedProfilePan,
                            source: profileEditForm.source.trim(),
                            referenceFrom: profileEditForm.referenceFrom.trim()
                          });
                          setIsEditingProfile(false);
                        } catch {
                          // Keep profile edit mode open on error; updateCustomer rolls back & notifies
                        }
                      }}
                      className="space-y-2.5 text-xs"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Customer Name *</label>
                          <input
                            type="text"
                            required
                            value={profileEditForm.name}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, name: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Date of Birth</label>
                          <input
                            type="date"
                            max={getISTDateISO()}
                            value={profileEditForm.dob}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, dob: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Mobile Number *</label>
                          <input
                            type="tel"
                            inputMode="numeric"
                            required
                            value={profileEditForm.mobile}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, mobile: sanitizeMobileInput(e.target.value) }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 font-mono text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Business / Enterprise</label>
                          <input
                            type="text"
                            value={profileEditForm.business}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, business: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">PAN Card Number</label>
                          <input
                            type="text"
                            maxLength={10}
                            value={profileEditForm.panNumber}
                            placeholder="e.g. ABCDE1234F"
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, panNumber: sanitizePanInput(e.target.value) }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 font-mono font-bold uppercase text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">City</label>
                          <input
                            type="text"
                            value={profileEditForm.city}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, city: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">State</label>
                          <input
                            type="text"
                            value={profileEditForm.state}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, state: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Database Source</label>
                          <input
                            type="text"
                            value={profileEditForm.source}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, source: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Reference From</label>
                          <input
                            type="text"
                            value={profileEditForm.referenceFrom}
                            onChange={(e) => setProfileEditForm(prev => ({ ...prev, referenceFrom: e.target.value }))}
                            className="w-full rounded-lg border border-slate-300 bg-white py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Registered Address</label>
                        <textarea
                          rows={2}
                          value={profileEditForm.address}
                          onChange={(e) => setProfileEditForm(prev => ({ ...prev, address: e.target.value }))}
                          className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs focus:outline-none focus:border-burgundy-800"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setIsEditingProfile(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 rounded-lg bg-burgundy-900 hover:bg-burgundy-800 text-xs font-bold text-white shadow-sm"
                        >
                          Save Changes
                        </button>
                      </div>
                    </form>
                  ) : (
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Customer Name:</span>
                      <span className="font-bold text-slate-900">{customer.name || primaryBankLogin?.customerName || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Date of Birth:</span>
                      <span className="font-semibold text-slate-800">{resolvedDob ? formatDate(resolvedDob) : 'Not Provided'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Mobile Number:</span>
                      <span className="font-bold text-slate-800">{formatMobileNumber(customer.mobile)}</span>
                    </div>
                    {customer.altMobile && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Alternate Mobile:</span>
                        <span className="font-semibold text-slate-800">{formatMobileNumber(customer.altMobile)}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Business / Enterprise:</span>
                      <span className="font-semibold text-slate-800">{resolvedBusiness || 'N/A'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Location / City:</span>
                      <span className="font-semibold text-slate-800">
                        {[resolvedCity, customer.state].filter(Boolean).join(', ') || 'N/A'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Registered Address:</span>
                      <span className="font-medium text-slate-800 text-right max-w-xs">{resolvedAddress || 'Standard Registered Zone'}</span>
                    </div>
                    {canEditOrDelete ? (
                      <form onSubmit={handleSavePan} className="pt-2 border-t border-slate-200/70 space-y-1">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <label htmlFor="customer-pan-input" className="text-slate-500 font-medium shrink-0">
                            PAN Card Number:
                          </label>
                          <div className="flex items-center gap-1.5 flex-1 sm:max-w-[230px] justify-end">
                            <input
                              id="customer-pan-input"
                              type="text"
                              maxLength={10}
                              placeholder="e.g. ABCDE1234F"
                              value={panInput}
                              onChange={(e) => {
                                setPanError('');
                                setPanInput(sanitizePanInput(e.target.value));
                              }}
                              className={`w-full text-xs font-mono font-bold uppercase rounded-lg border bg-white px-2.5 py-1.5 text-slate-900 focus:outline-none ${
                                panError ? 'border-rose-500 ring-1 ring-rose-500/30' : 'border-slate-300 focus:border-burgundy-800'
                              }`}
                            />
                            <button
                              type="submit"
                              disabled={panInput.trim().toUpperCase() === String(customer.panNumber || customer.pan || '').trim().toUpperCase()}
                              className="px-3 py-1.5 rounded-lg bg-burgundy-900 hover:bg-burgundy-800 disabled:bg-slate-200 disabled:text-slate-500 text-white text-[11px] font-bold transition shrink-0"
                            >
                              {customer.panNumber ? 'Update' : 'Save'}
                            </button>
                          </div>
                        </div>
                        {panError && <p className="text-[10px] font-medium text-rose-600 text-right">{panError}</p>}
                      </form>
                    ) : (
                      <div className="flex justify-between pt-2 border-t border-slate-200/70">
                        <span className="text-slate-500">PAN Card Number:</span>
                        <span className="font-mono font-bold text-slate-800">{customer.panNumber || customer.pan || 'Not Provided'}</span>
                      </div>
                    )}
                  </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-burgundy-900 pb-2 border-b border-slate-200">
                    CRM Categorization & Status
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">Current Calling Status:</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(customer.callingStatus)}`}>
                        {customer.callingStatus || 'Pending'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Database Source:</span>
                      <span className="font-semibold text-slate-800">{customer.source}</span>
                    </div>
                    {customer.referenceFrom && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Reference From:</span>
                        <span className="font-semibold text-amber-900">{customer.referenceFrom}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Last Telecall Date:</span>
                      <span className="font-semibold text-slate-800">{formatDate(customer.lastCallDate) || 'No call yet'}</span>
                    </div>
                    {customer.reminderDate && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Scheduled Reminder:</span>
                        <span className="font-bold text-amber-800">{formatDate(customer.reminderDate)}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-slate-500">Account Created:</span>
                      <span className="font-medium text-slate-800">{formatDate(customer.createdAt)}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bank Syndication & Loan Specifications + Login Submission Notes */}
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50/50 space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                  <span className="text-xs font-bold uppercase tracking-wider text-burgundy-900 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5 text-burgundy-800" />
                    <span>Bank Syndication &amp; Loan Specifications ({linkedBankLogins.length})</span>
                  </span>
                </div>

                {linkedBankLogins.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-2">
                    No bank file login recorded for this customer yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {linkedBankLogins.map((bl) => {
                      const rawAmt = bl.disbursementDetails?.loanAmount ?? bl.loanAmount;
                      const amtNum = typeof rawAmt === 'number' ? rawAmt : Number(String(rawAmt || '').replace(/[^\d.-]/g, ''));
                      const formattedAmt = rawAmt && !Number.isNaN(amtNum) && amtNum > 0
                        ? `₹${amtNum.toLocaleString('en-IN')}`
                        : (rawAmt || '—');
                      const loginNotes = bl.remarks !== undefined && bl.remarks !== null
                        ? bl.remarks
                        : (bl.notes || (bl.updates && bl.updates[0]?.note) || '');
                      const isEditingThisBl = editingBankLoginId === bl.id;
                      const normalizeLoginDateForInput = (val) => {
                        if (!val) return '';
                        const s = String(val).trim();
                        if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
                        if (/^\d{2}-\d{2}-\d{4}$/.test(s)) {
                          const [d, m, y] = s.split('-');
                          return `${y}-${m}-${d}`;
                        }
                        return '';
                      };
                      return (
                        <div key={bl.id} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5 shadow-2xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                            <div>
                              <div className="text-xs font-extrabold text-slate-900">
                                {bl.bankName || 'Bank'} • {bl.loanType || 'Loan'}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                File ID: {bl.id} {bl.bankId ? `• Bank ID: ${bl.bankId}` : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(bl.status)}`}>
                                {bl.status || 'In Progress'}
                              </span>
                              {canEditOrDelete && !isEditingThisBl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingBankLoginId(bl.id);
                                    setBankEditForm({
                                      bankName: bl.bankName || '',
                                      bankId: bl.bankId || '',
                                      loanType: bl.loanType || '',
                                      loanAmount: rawAmt !== undefined && rawAmt !== null ? String(rawAmt) : '',
                                      interestRate: bl.interestRate || '',
                                      loginDate: normalizeLoginDateForInput(bl.loginDate),
                                      status: bl.status || 'In Progress',
                                      remarks: loginNotes
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-burgundy-50 hover:border-burgundy-300 text-[11px] font-bold text-slate-700 hover:text-burgundy-900 transition cursor-pointer"
                                  title="Edit Bank Syndication & Loan Specifications"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Edit</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditingThisBl ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                const trimmedBank = bankEditForm.bankName.trim();
                                const trimmedLoanType = bankEditForm.loanType.trim();
                                const trimmedBankId = bankEditForm.bankId.trim();
                                if (!trimmedBank || !isValidPersonOrEntityName(trimmedBank)) {
                                  showToast('Please enter a valid Bank Name (must start with a letter)', 'error');
                                  return;
                                }
                                if (trimmedBankId && !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(trimmedBankId)) {
                                  showToast('Please enter a valid Bank ID', 'error');
                                  return;
                                }
                                if (!trimmedLoanType || !/[A-Za-z]/.test(trimmedLoanType)) {
                                  showToast('Please enter a valid Loan Type', 'error');
                                  return;
                                }
                                const parsedAmt = Number(String(bankEditForm.loanAmount || '').replace(/[^\d.]/g, ''));
                                if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || String(Math.floor(parsedAmt)).length > 10) {
                                  showToast('Loan Amount must be a positive number (max 10 digits)', 'error');
                                  return;
                                }
                                if (bankEditForm.interestRate.trim() && !isValidInterestRate(bankEditForm.interestRate)) {
                                  showToast('Interest Rate must be between 0.01% and 100%', 'error');
                                  return;
                                }
                                if (bankEditForm.loginDate && bankEditForm.loginDate > getISTDateISO()) {
                                  showToast('Login Date cannot be in the future', 'error');
                                  return;
                                }
                                const cleanAmtStr = String(bankEditForm.loanAmount || '').replace(/[^\d.]/g, '');
                                const nextPayload = {
                                  bankName: trimmedBank,
                                  bankId: trimmedBankId,
                                  loanType: trimmedLoanType,
                                  loanAmount: cleanAmtStr,
                                  interestRate: bankEditForm.interestRate.trim(),
                                  loginDate: bankEditForm.loginDate || bl.loginDate,
                                  status: bankEditForm.status,
                                  remarks: bankEditForm.remarks.trim(),
                                  notes: bankEditForm.remarks.trim()
                                };
                                if (bankEditForm.status === 'Disbursed') {
                                  nextPayload.disbursementDetails = {
                                    ...(bl.disbursementDetails || {}),
                                    bankName: trimmedBank,
                                    loanType: trimmedLoanType,
                                    loanAmount: cleanAmtStr,
                                    interestRate: bankEditForm.interestRate.trim(),
                                    disbursementDate: bl.disbursementDetails?.disbursementDate || getISTDateISO(),
                                    remarks: bankEditForm.remarks.trim()
                                  };
                                } else if (bl.disbursementDetails) {
                                  nextPayload.disbursementDetails = null;
                                }
                                const saved = await updateBankLogin?.(bl.id, nextPayload);
                                if (saved) {
                                  setEditingBankLoginId(null);
                                }
                              }}
                              className="space-y-3 pt-1"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Bank Name *</label>
                                  <input
                                    type="text"
                                    required
                                    value={bankEditForm.bankName}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, bankName: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Bank ID</label>
                                  <input
                                    type="text"
                                    value={bankEditForm.bankId}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, bankId: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 font-mono text-xs focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Loan Type *</label>
                                  <input
                                    type="text"
                                    required
                                    value={bankEditForm.loanType}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, loanType: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Loan Amount (₹)</label>
                                  <input
                                    type="number"
                                    min="1"
                                    value={bankEditForm.loanAmount}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, loanAmount: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 font-mono text-xs focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Interest Rate (%)</label>
                                  <input
                                    type="text"
                                    placeholder="e.g. 9.5%"
                                    value={bankEditForm.interestRate}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, interestRate: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Login Date</label>
                                  <input
                                    type="date"
                                    max={getISTDateISO()}
                                    value={bankEditForm.loginDate}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, loginDate: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 text-xs focus:outline-none focus:border-burgundy-800"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Status</label>
                                  <select
                                    value={bankEditForm.status}
                                    onChange={(e) => setBankEditForm(prev => ({ ...prev, status: e.target.value }))}
                                    className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 text-xs bg-white focus:outline-none focus:border-burgundy-800"
                                  >
                                    <option value="In Progress">In Progress</option>
                                    <option value="Disbursed">Disbursed</option>
                                    <option value="Rejected">Rejected</option>
                                  </select>
                                </div>
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Login Submission Notes</label>
                                <textarea
                                  rows={2}
                                  value={bankEditForm.remarks}
                                  onChange={(e) => setBankEditForm(prev => ({ ...prev, remarks: e.target.value }))}
                                  className="w-full rounded-lg border border-slate-300 p-2 text-xs focus:outline-none focus:border-burgundy-800"
                                  placeholder="Enter login submission notes..."
                                />
                              </div>
                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingBankLoginId(null)}
                                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  className="px-4 py-1.5 rounded-lg bg-burgundy-900 hover:bg-burgundy-800 text-xs font-bold text-white shadow-sm"
                                >
                                  Save Loan Details
                                </button>
                              </div>
                            </form>
                          ) : (
                            <>
                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Loan Amount</span>
                                  <span className="font-bold text-slate-900">{formattedAmt}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Interest Rate</span>
                                  <span className="font-semibold text-slate-800">{bl.interestRate || '—'}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Login Date</span>
                                  <span className="font-semibold text-slate-800">{bl.loginDate ? formatDate(bl.loginDate) : '—'}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Submitted By</span>
                                  <span className="font-semibold text-slate-800">{bl.createdByName || bl.submittedByName || bl.assignedRMName || '—'}</span>
                                </div>
                              </div>

                              <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
                                  Login Submission Notes
                                </span>
                                <p className="text-xs text-slate-700">
                                  {loginNotes || <span className="italic text-slate-400">No login submission notes recorded.</span>}
                                </p>
                                {bl.rejectionRemarks && (
                                  <p className="text-xs text-rose-700 font-semibold mt-1">
                                    Rejection Reason: {bl.rejectionRemarks}
                                  </p>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {customer.reminderRemark && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                  <div className="text-xs font-bold text-amber-900 mb-1">Active Follow-up Reminder Note:</div>
                  <p className="text-xs text-amber-800 italic">"{customer.reminderRemark}"</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: DOCUMENTS (KYC 1, KYC 2, KYC 3, Other) */}
          {activeTab === 'documents' && (
            <div className="space-y-6">
              {/* Upload Document Box */}
              <form onSubmit={handleDocUpload} className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Upload Customer Verification Document
                  </div>
                  <button
                    type="button"
                    onClick={handleAddUploadRow}
                    className="inline-flex items-center gap-1 rounded-lg border border-burgundy-300 bg-white hover:bg-burgundy-50 px-2.5 py-1 text-[11px] font-bold text-burgundy-900 transition cursor-pointer shadow-xs"
                  >
                    <Plus className="w-3.5 h-3.5 text-burgundy-700" />
                    <span>Add Next</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {docUploadRows.map((row, rowIdx) => (
                    <div
                      key={row.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start rounded-xl border border-slate-200/80 bg-white p-3"
                    >
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Document Category {docUploadRows.length > 1 ? `#${rowIdx + 1}` : ''} <span className="text-rose-600">*</span>
                        </label>
                        <div className="w-full text-xs font-bold rounded-lg border border-slate-200 py-1.5 px-2.5 bg-slate-100 text-burgundy-900 select-none">
                          {row.category}
                        </div>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Document Label <span className="text-rose-600">*</span>
                        </label>
                        <div className="space-y-1.5">
                          <select
                            value={row.label}
                            onChange={(e) => {
                              const nextLabel = e.target.value;
                              updateUploadRow(row.id, {
                                label: nextLabel,
                                customLabel: nextLabel === 'Others' ? row.customLabel : '',
                                errors: { ...row.errors, label: undefined }
                              });
                            }}
                            className={`w-full text-xs font-semibold rounded-lg border py-1.5 px-2 bg-white text-slate-800 focus:outline-none ${
                              row.errors?.label
                                ? 'border-rose-500 ring-1 ring-rose-500/20'
                                : row.label === 'Others'
                                  ? 'border-amber-400 bg-amber-50/30 focus:border-amber-600'
                                  : 'border-slate-300 focus:border-burgundy-800'
                            }`}
                          >
                            {DOCUMENT_NAME_OPTIONS.map(opt => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                          {row.label === 'Others' && (
                            <input
                              type="text"
                              placeholder="Enter document name *"
                              value={row.customLabel || ''}
                              onChange={(e) => {
                                updateUploadRow(row.id, {
                                  customLabel: e.target.value,
                                  errors: { ...row.errors, label: undefined }
                                });
                              }}
                              className={`w-full text-xs rounded-lg border py-1.5 px-2 bg-amber-50/40 focus:outline-none ${
                                row.errors?.label
                                  ? 'border-rose-500 ring-1 ring-rose-500/20'
                                  : 'border-amber-400 focus:border-amber-600'
                              }`}
                            />
                          )}
                        </div>
                        {row.errors?.label && <p className="mt-1 text-[10px] font-medium text-rose-600">{row.errors.label}</p>}
                      </div>

                      <div className={docUploadRows.length > 1 ? 'sm:col-span-4' : 'sm:col-span-5'}>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Choose File (All types • Auto-compressed) <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="file"
                          onChange={(e) => {
                            updateUploadRow(row.id, {
                              file: e.target.files[0] || null,
                              errors: { ...row.errors, file: undefined }
                            });
                          }}
                          className={`w-full text-xs text-slate-600 rounded-lg cursor-pointer file:cursor-pointer file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-[11px] file:bg-burgundy-900 file:text-white hover:file:bg-burgundy-800 ${
                            row.errors?.file ? 'border border-rose-500 p-0.5' : ''
                          }`}
                        />
                        {row.errors?.file && <p className="mt-1 text-[10px] font-medium text-rose-600">{row.errors.file}</p>}
                      </div>

                      {docUploadRows.length > 1 && (
                        <div className="sm:col-span-1 flex sm:justify-end sm:pt-5">
                          <button
                            type="button"
                            onClick={() => handleRemoveUploadRow(row.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            title="Remove this document row"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isUploadingDocs}
                    className="flex items-center gap-1.5 rounded-lg bg-burgundy-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-burgundy-800 disabled:opacity-60 transition cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-gold-400" />
                    <span>
                      {isUploadingDocs
                        ? 'Uploading...'
                        : docUploadRows.length > 1
                          ? `Upload Documents (${docUploadRows.length})`
                          : 'Upload Document'}
                    </span>
                  </button>
                </div>
              </form>

              {/* Uploaded Documents List */}
              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Uploaded Verification Files
                </div>
                {(!customer.documents || customer.documents.length === 0) ? (
                  <div className="text-center py-8 text-xs text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">
                    No documents uploaded yet for this customer.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {customer.documents.map(doc => (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-sm hover:border-gold-300 transition"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-burgundy-50 text-burgundy-800">
                            <FileText className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-800 truncate" title={doc.docTitle || doc.name}>{doc.docTitle || doc.name}</div>
                            <div className="text-[10px] text-slate-500 truncate">
                              <span className="font-semibold text-burgundy-800 bg-burgundy-50 px-1.5 py-0.5 rounded border border-burgundy-100 mr-1.5">
                                {doc.category}
                              </span>
                              {String(doc.size || '—').split('→').pop().trim()} • Uploaded {formatDate(doc.uploadDate)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePreviewDoc(doc)}
                            className="p-1 text-slate-500 hover:text-burgundy-800 transition cursor-pointer"
                            title="Preview document"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openOrDownloadDocument({ customerId: customer.id, doc, download: true, showToast })}
                            className="p-1 text-slate-500 hover:text-burgundy-800 transition"
                            title="Download stored document"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          {canEditOrDelete && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDoc(doc)}
                              className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                              title="Remove Document (Admin & Ops)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: SERVICE HISTORY */}
          {activeTab === 'services' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Customer Service Engagements & Requests
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Track lifetime advisory services, loan consultations, and compliance filing history.
                  </p>
                </div>
                <button
                  onClick={() => setShowAddService(!showAddService)}
                  className="flex items-center gap-1.5 rounded-xl bg-gold-500 hover:bg-gold-600 px-3 py-1.5 text-xs font-bold text-amber-950 shadow-sm transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Request New Service</span>
                </button>
              </div>

              {/* Add Service Inline Form */}
              {showAddService && (
                <form onSubmit={handleServiceSubmit} className="rounded-xl border border-gold-300 bg-gold-50/50 p-4 space-y-3 animate-fade-in">
                  <div className="text-xs font-bold text-amber-950">Add Service Request for {customer.name}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Service Name / Type *</label>
                      <select
                        value={serviceName}
                        onChange={(e) => setServiceName(e.target.value)}
                        required
                        className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2 bg-white"
                      >
                        <option value="">Select Service...</option>
                        {SERVICE_OPTIONS.map(opt => {
                          const existsToday = hasDuplicateService(opt, null);
                          return (
                            <option key={opt} value={opt} disabled={existsToday}>
                              {existsToday ? `${opt} (Already added today)` : opt}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">Remarks & Target Amount</label>
                      <input
                        type="text"
                        placeholder="e.g. Target ₹25 Lakhs, Canara Bank"
                        value={serviceRemarks}
                        onChange={(e) => setServiceRemarks(e.target.value)}
                        className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2 bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Detailed Description</label>
                    <textarea
                      rows={2}
                      placeholder="Enter specific requirements, bank branches involved, milestones..."
                      value={serviceDetails}
                      onChange={(e) => setServiceDetails(e.target.value)}
                      className="w-full text-xs rounded-lg border border-slate-300 p-2 bg-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddService(false)}
                      className="px-3 py-1 text-xs text-slate-600"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-1.5 text-xs font-bold bg-burgundy-900 text-white rounded-lg hover:bg-burgundy-800"
                    >
                      Save Service Request
                    </button>
                  </div>
                </form>
              )}

              {/* Service History Timeline */}
              <div className="space-y-3">
                {(!customer.services || customer.services.length === 0) ? (
                  <div className="text-center py-8 text-xs text-slate-400 italic bg-slate-50 rounded-xl border border-slate-100">
                    No service engagements registered yet.
                  </div>
                ) : (
                  <div className="relative pl-6 space-y-4 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
                    {customer.services.map(srv => (
                      <div key={srv.id} className="relative rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                        <div className="absolute -left-[23px] top-4 h-3 w-3 rounded-full bg-burgundy-800 ring-4 ring-white"></div>
                        {editingServiceId === srv.id ? (
                          <form onSubmit={handleSaveEditService} className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                                  Service Name / Type <span className="text-rose-600">*</span>
                                </label>
                                <select
                                  value={serviceEditForm.serviceName}
                                  onChange={(e) => setServiceEditForm(prev => ({ ...prev, serviceName: e.target.value }))}
                                  className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2 bg-white"
                                >
                                  <option value="">Select Service...</option>
                                  {SERVICE_OPTIONS.map(opt => {
                                    const existsOnDate = hasDuplicateService(opt, serviceEditForm.requestDate, srv.id);
                                    return (
                                      <option key={opt} value={opt} disabled={existsOnDate}>
                                        {existsOnDate ? `${opt} (Already added)` : opt}
                                      </option>
                                    );
                                  })}
                                  {serviceEditForm.serviceName &&
                                    !SERVICE_OPTIONS.includes(serviceEditForm.serviceName) && (
                                      <option value={serviceEditForm.serviceName}>{serviceEditForm.serviceName}</option>
                                    )}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Status</label>
                                <select
                                  value={serviceEditForm.status}
                                  onChange={(e) => setServiceEditForm(prev => ({ ...prev, status: e.target.value }))}
                                  className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2 bg-white"
                                >
                                  <option value="In Review">In Review</option>
                                  <option value="In Progress">In Progress</option>
                                  <option value="Approved">Approved</option>
                                  <option value="Completed">Completed</option>
                                  <option value="On Hold">On Hold</option>
                                  <option value="Rejected">Rejected</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-slate-700 mb-1">Requested Date</label>
                                <input
                                  type="date"
                                  max={getISTDateISO()}
                                  value={serviceEditForm.requestDate}
                                  onChange={(e) => setServiceEditForm(prev => ({ ...prev, requestDate: e.target.value }))}
                                  className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2 bg-white"
                                />
                              </div>
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Remarks & Target Amount</label>
                              <input
                                type="text"
                                placeholder="e.g. Target ₹25 Lakhs, Canara Bank"
                                value={serviceEditForm.remarks}
                                onChange={(e) => setServiceEditForm(prev => ({ ...prev, remarks: e.target.value }))}
                                className="w-full text-xs rounded-lg border border-slate-300 py-1.5 px-2 bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Detailed Description</label>
                              <textarea
                                rows={2}
                                placeholder="Enter specific requirements, bank branches involved, milestones..."
                                value={serviceEditForm.details}
                                onChange={(e) => setServiceEditForm(prev => ({ ...prev, details: e.target.value }))}
                                className="w-full text-xs rounded-lg border border-slate-300 p-2 bg-white"
                              />
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingServiceId(null)}
                                className="px-3 py-1 text-xs text-slate-600 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="px-4 py-1.5 text-xs font-bold bg-burgundy-900 text-white rounded-lg hover:bg-burgundy-800 cursor-pointer"
                              >
                                Save Changes
                              </button>
                            </div>
                          </form>
                        ) : (
                          <>
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <h5 className="text-xs font-bold text-slate-900">{srv.serviceName}</h5>
                              <div className="flex items-center gap-2 shrink-0">
                                {srv.status && srv.status !== 'In Review' && (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getStatusBadgeClass(srv.status)}`}>
                                    {srv.status}
                                  </span>
                                )}
                                {canEditOrDelete && (
                                  <button
                                    type="button"
                                    onClick={() => handleStartEditService(srv)}
                                    className="p-1 rounded-md text-slate-500 hover:text-burgundy-800 hover:bg-burgundy-50 transition cursor-pointer"
                                    title="Edit service history (Admin & Ops)"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {canEditOrDelete && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteService(srv)}
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                    title="Delete service history (Admin & Ops)"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="text-[11px] text-slate-500 mb-2">
                              Requested: {formatDate(srv.requestDate || srv.createdAt)}
                            </div>
                            {srv.details && (
                              <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                                {srv.details}
                              </p>
                            )}
                            {srv.remarks && (
                              <div className="mt-2 text-[11px] text-slate-500 italic">
                                Note: {srv.remarks}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-6 py-3 border-t border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLifecycleModal(true)}
              className="rounded-xl bg-amber-100 hover:bg-amber-200 border border-amber-300 px-4 py-2 text-xs font-bold text-amber-950 transition flex items-center gap-1.5 cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-amber-900" />
              <span>Full Lifecycle & Audit Trail</span>
            </button>

            <button
              type="button"
              onClick={handleExportCustomerPdf}
              disabled={isExportingPdf}
              className="rounded-xl bg-burgundy-900 hover:bg-burgundy-800 disabled:opacity-60 px-4 py-2 text-xs font-bold text-white shadow-sm transition flex items-center gap-1.5 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5 text-gold-400" />
              <span>{isExportingPdf ? 'Exporting PDF...' : 'Export PDF'}</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="rounded-xl bg-slate-200 hover:bg-slate-300 px-5 py-2 text-xs font-semibold text-slate-800 transition cursor-pointer"
          >
            Close Window
          </button>
        </div>
      </div>

      <NumberLifecycleModal
        target={showLifecycleModal ? customer : null}
        onClose={() => setShowLifecycleModal(false)}
      />

      <DocumentPreviewModal
        previewDoc={previewDoc}
        loading={previewLoading}
        onClose={handleClosePreview}
        onDownload={() => previewDoc && openOrDownloadDocument({ customerId: customer.id, doc: previewDoc.doc, download: true, showToast })}
      />

      {confirmDeleteDoc && (
        <div className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-700 to-rose-800 px-5 py-3.5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-100" />
                <h4 className="text-sm font-bold">Confirm Document Delete</h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteDoc(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Are you sure you want to delete this document?
              </p>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="font-bold text-slate-900 truncate">
                  {confirmDeleteDoc.docTitle || confirmDeleteDoc.name}
                </div>
                {confirmDeleteDoc.category && (
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Category: <span className="font-semibold text-burgundy-800">{confirmDeleteDoc.category}</span>
                  </div>
                )}
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteDoc(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetDoc = confirmDeleteDoc;
                  setConfirmDeleteDoc(null);
                  deleteCustomerDocument(customer.id, targetDoc.id);
                }}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white shadow-sm transition cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmDeleteService && (
        <div className="fixed inset-0 z-[10010] flex items-center justify-center bg-black/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-700 to-rose-800 px-5 py-3.5 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-100" />
                <h4 className="text-sm font-bold">Confirm Service Delete</h4>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDeleteService(null)}
                className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Are you sure you want to delete this service entry?
              </p>
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <div className="font-bold text-slate-900 truncate">
                  {confirmDeleteService.serviceName}
                </div>
                {confirmDeleteService.requestDate && (
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    Requested: {formatDate(confirmDeleteService.requestDate)}
                  </div>
                )}
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteService(null)}
                className="px-4 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetSrv = confirmDeleteService;
                  setConfirmDeleteService(null);
                  deleteCustomerService(customer.id, targetSrv.id);
                }}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white shadow-sm transition cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
