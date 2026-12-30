import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useCRM } from '../../context/CRMContext';
import { useAuth } from '../../context/AuthContext';
import { formatMobileNumber, sanitizeMobileInput, sanitizePanInput, isValidPanNumber, isValidIndianMobile, findLocalCustomerByMobile, getISTDateISO } from '../../utils/formatters';
import { api } from '../../services/api';
import { MAX_KYC_FILE_BYTES, readFileAsDataUrl } from '../../utils/documentUtils';
import {
  X,
  User,
  Phone,
  Building,
  MapPin,
  Tag,
  Upload,
  FileText,
  Trash2,
  CheckCircle,
  Plus,
  Lock,
  Briefcase
} from 'lucide-react';

export const DOCUMENT_NAME_OPTIONS = [
  'Aadhaar Card',
  'PAN Card',
  'Voter ID',
  'Driving License',
  'Passport',
  'GST Registration Certificate',
  'Udyam / MSME Certificate',
  'Bank Statement (Last 6 Months)',
  'ITR / Form 16 (Last 2 Years)',
  'Trade License',
  'Rental Agreement / Lease Deed',
  'Property Tax Receipt / EB Bill',
  'Partnership Deed / MOA & AOA',
  'Board Resolution / Authority Letter',
  'Salary Slips (3 Months)',
  'Others'
];

const getDefaultDocNameForIndex = (index) => {
  const defaults = [
    'Aadhaar Card',
    'PAN Card',
    'GST Registration Certificate',
    'Bank Statement (Last 6 Months)',
    'ITR / Form 16 (Last 2 Years)'
  ];
  return defaults[index - 1] || 'Others';
};

const createInitialDocRows = () => ([
  {
    id: 'row-1',
    category: 'KYC 1',
    docName: 'Aadhaar Card',
    customDocName: '',
    file: null,
    fileName: '',
    fileSize: ''
  }
]);

const BANK_LOAN_TYPE_OPTIONS = [
  'Personal Loan',
  'Business Loan',
  'Housing Loan',
  'Mortgage Loan (LAP)',
  'Used Car Loans & Commercial Vehicle Refinance',
  'Other'
];

export const AddCustomerModal = ({ isOpen, onClose, defaultDatabase = 'new', defaultType = 'known' }) => {
  const { addCustomer, addBankLogin, customers } = useCRM();
  const { currentUser, showToast } = useAuth();

  const [customerType, setCustomerType] = useState(defaultType); // 'known' | 'unknown'
  const [databaseType, setDatabaseType] = useState(defaultDatabase); // 'old' | 'new'
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [business, setBusiness] = useState('');
  const [address, setAddress] = useState('');
  const [state, setState] = useState('Puducherry');
  const [city, setCity] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [bankEntries, setBankEntries] = useState([]);
  const [formErrors, setFormErrors] = useState({});

  const clearFieldError = (field) => {
    setFormErrors(prev => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Compute next guaranteed unique customer ID (format: RA-CUST-X, starting with 1)
  const nextCustomerId = React.useMemo(() => {
    let maxNum = 0;
    (customers || []).forEach(c => {
      if (c.isCustomer || (c.services && c.services.length > 0)) {
        const refId = c.customerId || c.id;
        if (refId && typeof refId === 'string') {
          const match = refId.match(/^RA-CUST-(\d+)$/i);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxNum) {
              maxNum = num;
            }
          }
        }
      }
    });
    return `RA-CUST-${maxNum + 1}`;
  }, [customers]);

  const [customerId, setCustomerId] = useState(nextCustomerId);
  // Dynamic Document Rows state (Sl. No, Category, Doc Name dropdown, Custom Name if Others, File, Actions)
  const [docRows, setDocRows] = useState(createInitialDocRows);

  const resetForm = React.useCallback(() => {
    setCustomerType(defaultType);
    setDatabaseType(defaultDatabase);
    setName('');
    setMobile('');
    setBusiness('');
    setAddress('');
    setState('Puducherry');
    setCity('');
    setPanNumber('');
    setBankEntries([]);
    setFormErrors({});
    setDocRows(createInitialDocRows());
  }, [defaultType, defaultDatabase]);

  // Reset form fields and document rows whenever the modal opens
  React.useEffect(() => {
    if (isOpen) {
      resetForm();
    }
  }, [isOpen, resetForm]);

  // Sync customerId when modal opens or nextCustomerId updates
  React.useEffect(() => {
    if (isOpen) {
      setCustomerId(nextCustomerId);
    }
  }, [nextCustomerId, isOpen]);

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleClose = () => {
    resetForm();
    onClose();
  };

  // Allow closing Add Customer modal with Escape key when not submitting
  React.useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !isSubmitting) {
        resetForm();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, resetForm, onClose]);

  // Check if current entered customerId is unique
  const isIdUnique = React.useMemo(() => {
    if (!customerId || !customerId.trim()) return false;
    return !customers.some(c => c.id?.toLowerCase() === customerId.trim().toLowerCase());
  }, [customerId, customers]);

  if (!isOpen) return null;

  // Add next row with lowest unused KYC category (KYC 1 -> KYC 2 -> KYC 3 -> KYC 4...)
  const handleAddRow = () => {
    const usedCats = new Set(docRows.map(r => r.category));
    let nextIndex = 1;
    while (usedCats.has(`KYC ${nextIndex}`)) {
      nextIndex += 1;
    }
    const nextCategory = `KYC ${nextIndex}`;
    const usedNames = new Set(docRows.map(r => r.docName));
    const defaultCandidate = getDefaultDocNameForIndex(nextIndex);
    const nextDocName = (defaultCandidate !== 'Others' && !usedNames.has(defaultCandidate))
      ? defaultCandidate
      : (DOCUMENT_NAME_OPTIONS.find(opt => opt !== 'Others' && !usedNames.has(opt)) || 'Others');
    setDocRows(prev => [
      ...prev,
      {
        id: `row-${Date.now()}-${nextIndex}`,
        category: nextCategory,
        docName: nextDocName,
        customDocName: '',
        file: null,
        fileName: '',
        fileSize: ''
      }
    ]);
  };

  const handleRowCategoryChange = (id, newCategory) => {
    setDocRows(prev =>
      prev.map(row => (row.id === id ? { ...row, category: newCategory } : row))
    );
  };

  const handleRowDocNameChange = (id, newDocName) => {
    setDocRows(prev =>
      prev.map(row => (row.id === id ? { ...row, docName: newDocName } : row))
    );
  };

  const handleRowCustomDocNameChange = (id, customName) => {
    setDocRows(prev =>
      prev.map(row => (row.id === id ? { ...row, customDocName: customName } : row))
    );
  };

  const handleRowFileChange = (id, file) => {
    if (!file) return;
    if (file.size > MAX_KYC_FILE_BYTES) {
      showToast(`"${file.name}" exceeds the 50 MB upload limit.`, 'error');
      return;
    }
    const sizeStr = file.size > 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
      : `${(file.size / 1024).toFixed(1)} KB`;

    setDocRows(prev =>
      prev.map(row =>
        row.id === id
          ? {
            ...row,
            file,
            fileName: file.name,
            fileSize: sizeStr
          }
          : row
      )
    );
    clearFieldError(`file_${id}`);
  };

  const handleRemoveRow = (id) => {
    setDocRows(prev => prev.filter(row => row.id !== id));
    clearFieldError(`file_${id}`);
    clearFieldError(`doc_${id}`);
  };

  // Generate category dropdown options dynamically up to current row count, plus Other
  const getCategoryOptions = () => {
    const maxCount = Math.max(3, docRows.length);
    const options = [];
    for (let i = 1; i <= maxCount; i++) {
      options.push(`KYC ${i}`);
    }
    options.push('Other');
    return options;
  };

  const handleAddBankEntry = () => {
    const todayStr = getISTDateISO();
    setBankEntries(prev => [
      ...prev,
      {
        id: `bank-${Date.now()}-${prev.length + 1}`,
        bankName: '',
        bankId: '',
        loanType: 'Business Loan',
        customLoanType: '',
        loanAmount: '',
        interestRate: '',
        loginDate: todayStr,
        status: 'Disbursed',
        remarks: ''
      }
    ]);
  };

  const handleBankEntryChange = (id, field, value) => {
    setBankEntries(prev =>
      prev.map(entry => (entry.id === id ? { ...entry, [field]: value } : entry))
    );
  };

  const handleRemoveBankEntry = (id) => {
    setBankEntries(prev => prev.filter(entry => entry.id !== id));
    ['bankName', 'bankId', 'loanType', 'loanAmount', 'interestRate', 'loginDate', 'status', 'remarks'].forEach(f => {
      clearFieldError(`${f}_${id}`);
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    const errors = {};
    const mobileDigits = sanitizeMobileInput(mobile);
    const todayIso = getISTDateISO();

    if (customerType === 'known') {
      if (!name.trim()) {
        errors.name = 'Customer / Enterprise Name is required';
      } else if (!/^[A-Za-z][A-Za-z0-9\s.&,'()-]*$/.test(name.trim())) {
        errors.name = 'Please enter a valid Customer / Enterprise Name (must start with a letter)';
      }
    }
    if (!mobile.trim()) {
      errors.mobile = 'Primary Mobile Number is required';
    } else if (!isValidIndianMobile(mobileDigits)) {
      errors.mobile = 'Please enter a valid 10-digit Indian mobile number (starting with 6-9)';
    }
    if (!business.trim()) {
      errors.business = 'Business / Occupation is required';
    } else if (!/^[A-Za-z][A-Za-z0-9\s.&,'/-]*$/.test(business.trim())) {
      errors.business = 'Please enter a valid Business / Occupation (must start with a letter)';
    }
    if (!state) {
      errors.state = 'State is required';
    }
    if (!city.trim()) {
      errors.city = 'City / District is required';
    } else if (!/^[A-Za-z][A-Za-z\s.-]*$/.test(city.trim())) {
      errors.city = 'Please enter a valid City / District (letters only)';
    }
    if (!address.trim()) {
      errors.address = 'Registered Street Address is required';
    } else if (!/[A-Za-z0-9]/.test(address.trim())) {
      errors.address = 'Please enter a valid Registered Street Address';
    }
    const cleanedPan = panNumber.trim().toUpperCase();
    if (!cleanedPan) {
      errors.panNumber = 'PAN Card Number is required';
    } else if (!isValidPanNumber(cleanedPan)) {
      errors.panNumber = 'Invalid PAN format. Expected 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).';
    }

    for (let i = 0; i < bankEntries.length; i++) {
      const b = bankEntries[i];
      if (!b.bankName.trim()) {
        errors[`bankName_${b.id}`] = 'Bank Name is required';
      }
      if (!b.bankId.trim()) {
        errors[`bankId_${b.id}`] = 'Bank ID is required';
      } else if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(b.bankId.trim())) {
        errors[`bankId_${b.id}`] = 'Please enter a valid Bank ID';
      }
      if (b.loanType === 'Other' && (!b.customLoanType.trim() || !/[A-Za-z]/.test(b.customLoanType.trim()))) {
        errors[`loanType_${b.id}`] = 'Please enter a valid Loan Type';
      }
      const cleanAmt = String(b.loanAmount || '').trim();
      const parsedAmt = Number(cleanAmt);
      if (!cleanAmt) {
        errors[`loanAmount_${b.id}`] = 'Loan Amount is required';
      } else if (!/^\d+$/.test(cleanAmt) || !Number.isFinite(parsedAmt) || parsedAmt <= 0 || cleanAmt.length > 10) {
        errors[`loanAmount_${b.id}`] = 'Loan Amount must be a positive number (max 10 digits)';
      }
      const cleanRate = String(b.interestRate || '').trim().replace(/%$/, '').trim();
      const parsedRate = Number(cleanRate);
      if (!String(b.interestRate || '').trim()) {
        errors[`interestRate_${b.id}`] = 'Interest Rate is required';
      } else if (!/^\d+(\.\d{1,2})?$/.test(cleanRate) || !Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 100) {
        errors[`interestRate_${b.id}`] = 'Interest Rate must be between 0.01% and 100%';
      }
      if (!b.loginDate) {
        errors[`loginDate_${b.id}`] = 'Login Date is required';
      } else if (b.loginDate > todayIso) {
        errors[`loginDate_${b.id}`] = 'Login Date cannot be in the future';
      }
      if (!b.status) {
        errors[`status_${b.id}`] = 'Status is required';
      }
      if (!b.remarks.trim()) {
        errors[`remarks_${b.id}`] = 'Login Submission Notes are required';
      } else if (!/[A-Za-z0-9]/.test(b.remarks.trim())) {
        errors[`remarks_${b.id}`] = 'Login Submission Notes must contain letters or numbers';
      }
    }

    const seenDocNames = new Set();
    for (let i = 0; i < docRows.length; i++) {
      const r = docRows[i];
      if (r.docName === 'Others' && (!r.customDocName.trim() || !/[A-Za-z0-9]/.test(r.customDocName.trim()))) {
        errors[`doc_${r.id}`] = `Please enter a valid document name for Sl No ${i + 1}`;
      } else {
        const resolvedTitle = (r.docName === 'Others' ? r.customDocName.trim() : r.docName).toLowerCase();
        if (resolvedTitle) {
          if (seenDocNames.has(resolvedTitle)) {
            errors[`doc_${r.id}`] = `Duplicate document name "${r.docName === 'Others' ? r.customDocName.trim() : r.docName}" is not allowed`;
          } else {
            seenDocNames.add(resolvedTitle);
          }
        }
      }
      if (!r.file) {
        errors[`file_${r.id}`] = 'Please select a file';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      showToast('Please fix the highlighted mandatory fields', 'error');
      return;
    }

    // Check duplicate mobile locally and against backend across all tables before saving
    const localDup = findLocalCustomerByMobile(customers, mobileDigits);
    if (localDup) {
      const msg = `Mobile number already exists in ${localDup.databaseType ? String(localDup.databaseType).toUpperCase() + ' ' : ''}Database (${localDup.name || localDup.customerId || localDup.id})`;
      setFormErrors({ mobile: msg });
      showToast(msg, 'error');
      return;
    }
    setIsSubmitting(true);
    try {
      try {
        const remoteDup = await api.customers.checkMobile(mobileDigits);
        if (remoteDup?.exists) {
          const msg = `Mobile number already exists in ${remoteDup.location || 'database'} (${remoteDup.name || remoteDup.id})`;
          setFormErrors({ mobile: msg });
          showToast(msg, 'error');
          return;
        }
      } catch {
        // Proceed if check-mobile network request is unavailable
      }

      setFormErrors({});

      // Process documents from rows (including reading real binary file payloads for DB LONGBLOB storage)
      let processedDocuments = [];
      try {
        processedDocuments = await Promise.all(
          docRows.map(async (r, idx) => {
            const resolvedDocName = r.docName === 'Others'
              ? r.customDocName.trim()
              : r.docName;

            const binaryPayload = r.file ? await readFileAsDataUrl(r.file) : null;
            const name = binaryPayload?.name || r.fileName || `${resolvedDocName.replace(/[^\w.-]/g, '_')}.pdf`;
            const size = binaryPayload?.size || r.fileSize || '—';

            return {
              id: `DOC-${Date.now().toString().slice(-4)}-${idx + 1}`,
              category: r.category,
              name,
              docTitle: resolvedDocName,
              size,
              mimeType: binaryPayload?.mimeType || '',
              fileData: binaryPayload?.fileData || '',
              hasFile: Boolean(binaryPayload),
              uploadDate: getISTDateISO()
            };
          })
        );
      } catch (fileErr) {
        showToast(fileErr?.message || 'Failed to read attached document file.', 'error');
        return;
      }

      const digits = mobile.replace(/\D/g, '').slice(-10);
      const formattedMobile = `+91 ${digits}`;

      const finalId = (customerId && customerId.trim()) ? customerId.trim().toUpperCase() : nextCustomerId;
      if (customers.some(c => c.id?.toLowerCase() === finalId.toLowerCase() || c.customerId?.toLowerCase() === finalId.toLowerCase())) {
        showToast(`Customer ID "${finalId}" is already taken. Please choose a unique ID.`, 'error');
        return;
      }

      const createdCust = await addCustomer({
        id: finalId,
        customerId: finalId,
        isCustomer: true,
        name: customerType === 'known' ? name : 'Unknown / Lead',
        mobile: formattedMobile,
        business,
        address,
        state,
        city,
        panNumber: cleanedPan,
        databaseType,
        customerType,
        source: 'Direct',
        referenceFrom: '',
        documents: processedDocuments,
        services: []
      });
      if (!createdCust) return;

      for (const b of bankEntries) {
        const resolvedLoanType = b.loanType === 'Other' ? b.customLoanType.trim() : b.loanType;
        const parsedAmt = Number(String(b.loanAmount || '').replace(/[^\d.]/g, ''));
        await addBankLogin?.({
          customerId: createdCust?.customerId || finalId,
          databaseId: createdCust?.databaseId,
          sourceCustomerId: createdCust?.id || finalId,
          customerName: customerType === 'known' ? name : 'Unknown / Lead',
          mobile: formattedMobile,
          business,
          city,
          state,
          address,
          bankName: b.bankName.trim(),
          bankId: b.bankId.trim(),
          loanType: resolvedLoanType,
          loanAmount: Number.isFinite(parsedAmt) && parsedAmt > 0 ? parsedAmt : b.loanAmount,
          interestRate: b.interestRate.trim(),
          loginDate: b.loginDate || getISTDateISO(),
          status: b.status || 'Disbursed',
          notes: b.remarks.trim(),
          remarks: b.remarks.trim(),
          _skipCustomerUpsert: true
        });
      }

      handleClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4">
      <div className="relative w-full max-w-4xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-burgundy-900 via-burgundy-800 to-burgundy-950 px-4 sm:px-6 py-3.5 sm:py-4 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold-400 text-burgundy-950 shadow-md font-bold">
              <Plus className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold">Add Customer Record</h3>
              <p className="text-xs text-gold-200">
                Register customer profile, KYC documents, and service history
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Core Info Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer ID <span className="text-emerald-700 font-bold">(Unique ID)</span>
              </label>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type="text"
                    required
                    readOnly
                    value={customerId}
                    placeholder="e.g. RA-CUST-1"
                    className="w-full text-xs font-mono font-bold rounded-xl border py-2 pl-8 pr-3 shadow-sm border-slate-300 bg-slate-100 text-slate-700 cursor-not-allowed select-none focus:outline-none"
                    title="System auto-generated unique ID (Read-only, cannot be edited)"
                  />
                  <Lock className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 top-2.5" />
                </div>
                <span
                  title="System Auto-Generated Unique ID"
                  className="text-[10px] font-bold px-2 py-2 rounded-lg border shrink-0 text-emerald-800 bg-emerald-50 border-emerald-200 flex items-center gap-1 select-none"
                >
                  ✓ Auto ID
                </span>
              </div>
              <p className="text-[10px] text-slate-400 font-medium mt-1">
                Unique ID is system generated and locked against editing.
              </p>
            </div>

            {customerType === 'known' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Customer / Enterprise Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. S. Swaminathan"
                  value={name}
                  onChange={(e) => {
                    clearFieldError('name');
                    setName(e.target.value);
                  }}
                  className={`w-full text-xs rounded-xl border py-2 px-3 focus:outline-none ${
                    formErrors.name
                      ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                      : 'border-slate-300 focus:border-burgundy-800'
                  }`}
                />
                {formErrors.name && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.name}</p>
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Customer Name (Auto Assigned)
                </label>
                <input
                  type="text"
                  disabled
                  value="Unknown / Lead"
                  className="w-full text-xs rounded-xl border border-slate-200 bg-slate-100 py-2 px-3 text-slate-500"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Primary Mobile Number <span className="text-rose-500">*</span>
              </label>
              <input
                type="tel"
                inputMode="numeric"
                required
                placeholder="10-digit (e.g. 9840123456)"
                value={mobile}
                onChange={(e) => {
                  clearFieldError('mobile');
                  setMobile(sanitizeMobileInput(e.target.value));
                }}
                className={`w-full text-xs rounded-xl border py-2 px-3 focus:outline-none ${
                  formErrors.mobile
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800'
                }`}
              />
              {formErrors.mobile && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.mobile}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Business / Occupation <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Textiles, Auto Spares, Pharmacy"
                value={business}
                onChange={(e) => {
                  clearFieldError('business');
                  setBusiness(e.target.value.replace(/[^A-Za-z0-9\s.&,'/-]/g, ''));
                }}
                className={`w-full text-xs rounded-xl border py-2 px-3 focus:outline-none ${
                  formErrors.business
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800'
                }`}
              />
              {formErrors.business && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.business}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                State <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={state}
                onChange={(e) => {
                  clearFieldError('state');
                  setState(e.target.value);
                }}
                className={`w-full text-xs rounded-xl border py-2 px-3 focus:outline-none bg-white ${
                  formErrors.state
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800'
                }`}
              >
                <option value="Puducherry">Puducherry</option>
                <option value="Tamil Nadu">Tamil Nadu</option>
              </select>
              {formErrors.state && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.state}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                City / District <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="Enter city or district"
                value={city}
                onChange={(e) => {
                  clearFieldError('city');
                  setCity(e.target.value.replace(/[^A-Za-z\s.-]/g, ''));
                }}
                className={`w-full text-xs rounded-xl border py-2 px-3 focus:outline-none ${
                  formErrors.city
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800'
                }`}
              />
              {formErrors.city && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.city}</p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Registered Street Address <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="Door No, Street Name, Commercial Complex, Pincode"
                value={address}
                onChange={(e) => {
                  clearFieldError('address');
                  setAddress(e.target.value);
                }}
                className={`w-full text-xs rounded-xl border py-2 px-3 focus:outline-none ${
                  formErrors.address
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800'
                }`}
              />
              {formErrors.address && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.address}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                PAN Card Number <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={10}
                placeholder="e.g. ABCDE1234F"
                value={panNumber}
                onChange={(e) => {
                  clearFieldError('panNumber');
                  setPanNumber(sanitizePanInput(e.target.value));
                }}
                className={`w-full text-xs font-mono font-bold uppercase rounded-xl border py-2 px-3 focus:outline-none ${
                  formErrors.panNumber
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800'
                }`}
              />
              {formErrors.panNumber && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.panNumber}</p>
              )}
            </div>
          </div>

          {/* Bank Syndication & Loan Specifications (Manual Entry) */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-burgundy-900 flex items-center gap-1.5">
                <Briefcase className="w-3.5 h-3.5 text-burgundy-800" />
                <span>Bank Syndication &amp; Loan Specifications ({bankEntries.length})</span>
              </span>
              <button
                type="button"
                onClick={handleAddBankEntry}
                className="inline-flex items-center gap-1 rounded-lg border border-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 px-3 py-1.5 text-[11px] font-bold text-burgundy-900 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Bank Entry</span>
              </button>
            </div>

            {bankEntries.length === 0 ? (
              <p className="text-xs text-slate-400 italic rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-3.5 py-2.5">
                No bank syndication or loan specifications added. Click &quot;+ Add Bank Entry&quot; to enter manually.
              </p>
            ) : (
              <div className="space-y-3">
                {bankEntries.map((entry, idx) => (
                  <div key={entry.id} className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                        Bank / Loan Entry #{idx + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveBankEntry(entry.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                        title="Remove Bank Entry"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Bank Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. State Bank of India"
                          value={entry.bankName}
                          onChange={(e) => {
                            clearFieldError(`bankName_${entry.id}`);
                            handleBankEntryChange(entry.id, 'bankName', e.target.value.replace(/[^A-Za-z\s]/g, ''));
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 text-xs bg-white focus:outline-none ${
                            formErrors[`bankName_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                        {formErrors[`bankName_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`bankName_${entry.id}`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Bank ID <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. SBI-2026-001"
                          value={entry.bankId}
                          onChange={(e) => {
                            clearFieldError(`bankId_${entry.id}`);
                            handleBankEntryChange(entry.id, 'bankId', e.target.value.replace(/[^A-Za-z0-9-]/g, ''));
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 font-mono text-xs bg-white focus:outline-none ${
                            formErrors[`bankId_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                        {formErrors[`bankId_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`bankId_${entry.id}`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Loan Type <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={entry.loanType}
                          onChange={(e) => {
                            clearFieldError(`loanType_${entry.id}`);
                            handleBankEntryChange(entry.id, 'loanType', e.target.value);
                            if (e.target.value !== 'Other') {
                              handleBankEntryChange(entry.id, 'customLoanType', '');
                            }
                          }}
                          className="w-full rounded-lg border border-slate-300 py-1.5 px-2.5 text-xs bg-white focus:outline-none focus:border-burgundy-800"
                        >
                          {BANK_LOAN_TYPE_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                        {entry.loanType === 'Other' && (
                          <input
                            type="text"
                            placeholder="Enter Loan Type manually *"
                            value={entry.customLoanType}
                            onChange={(e) => {
                              clearFieldError(`loanType_${entry.id}`);
                              handleBankEntryChange(entry.id, 'customLoanType', e.target.value.replace(/[^A-Za-z\s]/g, ''));
                            }}
                            className={`mt-1.5 w-full rounded-lg border py-1.5 px-2.5 text-xs bg-white focus:outline-none ${
                              formErrors[`loanType_${entry.id}`]
                                ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                                : 'border-slate-300 focus:border-burgundy-800'
                            }`}
                          />
                        )}
                        {formErrors[`loanType_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`loanType_${entry.id}`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Loan Amount (₹) <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          inputMode="numeric"
                          maxLength={10}
                          placeholder="e.g. 1500000"
                          value={entry.loanAmount}
                          onChange={(e) => {
                            clearFieldError(`loanAmount_${entry.id}`);
                            handleBankEntryChange(entry.id, 'loanAmount', e.target.value.replace(/\D/g, '').slice(0, 10));
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 font-mono text-xs bg-white focus:outline-none ${
                            formErrors[`loanAmount_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                        {formErrors[`loanAmount_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`loanAmount_${entry.id}`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Interest Rate (%) <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={7}
                          placeholder="e.g. 9.5%"
                          value={entry.interestRate}
                          onChange={(e) => {
                            clearFieldError(`interestRate_${entry.id}`);
                            const sanitized = e.target.value.replace(/[^0-9.%]/g, '');
                            handleBankEntryChange(entry.id, 'interestRate', sanitized);
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 text-xs bg-white focus:outline-none ${
                            formErrors[`interestRate_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                        {formErrors[`interestRate_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`interestRate_${entry.id}`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Login Date <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="date"
                          max={getISTDateISO()}
                          required
                          value={entry.loginDate}
                          onChange={(e) => {
                            clearFieldError(`loginDate_${entry.id}`);
                            handleBankEntryChange(entry.id, 'loginDate', e.target.value);
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 text-xs bg-white focus:outline-none ${
                            formErrors[`loginDate_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                        {formErrors[`loginDate_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`loginDate_${entry.id}`]}</p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Status <span className="text-rose-500">*</span>
                        </label>
                        <select
                          required
                          value={entry.status}
                          onChange={(e) => {
                            clearFieldError(`status_${entry.id}`);
                            handleBankEntryChange(entry.id, 'status', e.target.value);
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 text-xs bg-white focus:outline-none ${
                            formErrors[`status_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        >
                          <option value="Disbursed">Disbursed</option>
                          <option value="Rejected">Rejected</option>
                        </select>
                        {formErrors[`status_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`status_${entry.id}`]}</p>
                        )}
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                          Login Submission Notes <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="Enter login submission notes..."
                          value={entry.remarks}
                          onChange={(e) => {
                            clearFieldError(`remarks_${entry.id}`);
                            handleBankEntryChange(entry.id, 'remarks', e.target.value);
                          }}
                          className={`w-full rounded-lg border py-1.5 px-2.5 text-xs bg-white focus:outline-none ${
                            formErrors[`remarks_${entry.id}`]
                              ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                              : 'border-slate-300 focus:border-burgundy-800'
                          }`}
                        />
                        {formErrors[`remarks_${entry.id}`] && (
                          <p className="text-[10px] font-medium text-rose-600 mt-0.5">{formErrors[`remarks_${entry.id}`]}</p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Verification Documents Section (Dynamic Rows: Sl No, Category, Custom Name for Other, File Upload) */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-slate-700 block">
                  Attach Verification Documents
                </label>
               
              </div>
            </div>

            {/* Document Rows Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#FAF6EF] border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 px-3 text-center w-16">Sl No</th>
                    <th className="py-2.5 px-3 w-40">Doc Category</th>
                    <th className="py-2.5 px-3 min-w-[200px]">Document Name</th>
                    <th className="py-2.5 px-3 min-w-[220px]">Upload File <span className="text-rose-500">*</span></th>
                    <th className="py-2.5 px-2 text-center w-14">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {docRows.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-6 text-center text-xs text-slate-400 italic bg-slate-50/50">
                        No document rows added. Click "+ Add Row" below to attach documents.
                      </td>
                    </tr>
                  ) : (
                    docRows.map((row, idx) => (
                      <tr key={row.id} className="hover:bg-slate-50/70 transition">
                        {/* Sl. No */}
                        <td className="py-3 px-3 text-center align-top">
                          <span className="inline-flex items-center justify-center h-6 w-6 rounded-md bg-burgundy-50 border border-burgundy-200 text-burgundy-900 font-bold text-xs">
                            {idx + 1}
                          </span>
                        </td>

                        {/* Doc Category (Auto-incremented) */}
                        <td className="py-3 px-3 align-top">
                          <div className="w-full text-xs font-bold rounded-lg border border-slate-200 py-1.5 px-2.5 bg-slate-100 text-burgundy-900 select-none">
                            {row.category}
                          </div>
                          <span className="block text-[10px] text-slate-400 mt-0.5">
                            {row.category === 'KYC 1' && 'Aadhaar / ID'}
                            {row.category === 'KYC 2' && 'PAN Card'}
                            {row.category === 'KYC 3' && 'GST / Business'}
                            {row.category.startsWith('KYC') && !['KYC 1', 'KYC 2', 'KYC 3'].includes(row.category) && 'Identity / Proof'}
                          </span>
                        </td>

                        {/* Document Name: Choose in a dropdown. If 'Others' is selected, then only show the input to enter doc name */}
                        <td className="py-3 px-3 align-top">
                          <div className="space-y-1.5">
                            <select
                              value={row.docName}
                              onChange={(e) => {
                                clearFieldError(`doc_${row.id}`);
                                handleRowDocNameChange(row.id, e.target.value);
                              }}
                              className={`w-full text-xs font-semibold rounded-lg border py-1.5 px-2 bg-white text-slate-800 focus:outline-none shadow-sm ${
                                formErrors[`doc_${row.id}`]
                                  ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                                  : row.docName === 'Others'
                                  ? 'border-amber-400 bg-amber-50/30 focus:border-amber-600'
                                  : 'border-slate-300 focus:border-burgundy-800'
                              }`}
                            >
                              {DOCUMENT_NAME_OPTIONS.map(opt => {
                                const isUsedInOtherRow = opt !== 'Others' && docRows.some(other => other.id !== row.id && other.docName === opt);
                                return (
                                  <option key={opt} value={opt} disabled={isUsedInOtherRow}>
                                    {opt}{isUsedInOtherRow ? ' (Already selected)' : ''}
                                  </option>
                                );
                              })}
                            </select>
                            {row.docName !== 'Others' && formErrors[`doc_${row.id}`] && (
                              <p className="text-[10px] font-medium text-rose-600">{formErrors[`doc_${row.id}`]}</p>
                            )}

                            {/* Only show input to enter document name if 'Others' is selected in this dropdown */}
                            {row.docName === 'Others' && (
                              <div className="space-y-1 animate-fade-in">
                                <input
                                  type="text"
                                  required
                                  placeholder="Enter document name *"
                                  value={row.customDocName}
                                  onChange={(e) => {
                                    clearFieldError(`doc_${row.id}`);
                                    handleRowCustomDocNameChange(row.id, e.target.value);
                                  }}
                                  className={`w-full text-xs rounded-lg border py-1.5 px-2.5 font-medium text-slate-800 placeholder-amber-700/60 focus:outline-none focus:bg-white shadow-sm ${
                                    formErrors[`doc_${row.id}`]
                                      ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                                      : 'border-amber-400 bg-amber-50/70 focus:border-amber-600'
                                  }`}
                                  autoFocus
                                />
                                <span className={`text-[10px] font-bold block ${formErrors[`doc_${row.id}`] ? 'text-rose-600' : 'text-amber-700'}`}>
                                  {formErrors[`doc_${row.id}`] || '* Required: Enter custom document name'}
                                </span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Choose / Upload File */}
                        <td className="py-3 px-3 align-top">
                          <div className="space-y-1">
                            <label
                              className={`cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold shadow-sm transition ${
                                formErrors[`file_${row.id}`]
                                  ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 text-rose-700 hover:bg-rose-50'
                                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                              }`}
                            >
                              <Upload
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  formErrors[`file_${row.id}`] ? 'text-rose-600' : 'text-burgundy-800'
                                }`}
                              />
                              <span className="truncate max-w-[120px]">
                                {row.fileName ? 'Change File' : 'Choose File'}
                              </span>
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => {
                                  handleRowFileChange(row.id, e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </label>

                            {row.fileName ? (
                              <div className="text-[11px] font-semibold text-emerald-700 truncate max-w-[210px] leading-4" title={row.fileName}>
                                ✓ {row.fileName} <span className="text-slate-400 font-normal">({row.fileSize})</span>
                              </div>
                            ) : formErrors[`file_${row.id}`] ? (
                              <p className="text-[11px] font-medium text-rose-600 leading-4">
                                {formErrors[`file_${row.id}`]}
                              </p>
                            ) : (
                              <div className="text-[10px] text-slate-400 truncate max-w-[210px] leading-4">
                                All file types supported (Max 50MB)
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Action: Delete Row */}
                        <td className="py-3 px-2 text-center align-top">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(row.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                            title="Delete Row"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Table Footer: Add Row Button & Status */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex items-center gap-1.5 rounded-xl bg-burgundy-900 px-4 py-2 text-xs font-bold text-white hover:bg-burgundy-800 transition shadow-sm"
              >
                <Plus className="w-4 h-4 text-gold-400" />
                <span>Add Row</span>
              </button>
              <span className="text-xs font-semibold text-slate-500">
                {docRows.length} {docRows.length === 1 ? 'Row' : 'Rows'} Configured
              </span>
            </div>
          </div>

          </div>

          {/* Form Actions (Pinned Footer) */}
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-100 bg-white shrink-0">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-burgundy-900 hover:bg-burgundy-800 px-6 py-2.5 text-xs font-bold text-white shadow-md transition disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Saving...' : 'Save Customer Record'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
