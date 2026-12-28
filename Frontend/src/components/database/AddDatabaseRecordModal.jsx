import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useCRM } from '../../context/CRMContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { formatMobileNumber, sanitizeMobileInput, isValidIndianMobile, hasAlphaChar } from '../../utils/formatters';
import {
  X,
  Database,
  User,
  Phone,
  Building,
  Tag,
  Share2,
  MapPin,
  CheckCircle,
  AlertTriangle
} from 'lucide-react';

export const AddDatabaseRecordModal = ({
  isOpen,
  onClose,
  defaultDatabase = 'new',
  defaultType = 'known'
}) => {
  const { addCustomer, customers } = useCRM();
  const { currentUser, showToast } = useAuth();

  const databaseType = defaultDatabase === 'old' ? 'old' : 'new';
  const [customerType, setCustomerType] = useState(defaultType); // 'known' | 'unknown'
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [business, setBusiness] = useState('');
  const [source, setSource] = useState(''); // '' | 'Bills' | 'Open Source' | 'Reference' | 'Activities'
  const [referenceFrom, setReferenceFrom] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [remoteMatch, setRemoteMatch] = useState(null);
  const [isCheckingMobile, setIsCheckingMobile] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState({});

  const clearFieldError = (field) => {
    setFormErrors(prev => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const cleanEnteredMobile = mobile.replace(/\D/g, '').slice(-10);

  const resetForm = useCallback(() => {
    setCustomerType(defaultType || 'known');
    setName('');
    setMobile('');
    setBusiness('');
    setSource('');
    setReferenceFrom('');
    setCity('');
    setState('');
    setRemoteMatch(null);
    setFormErrors({});
  }, [defaultType]);

  // Sync defaults & clear stale inputs when modal opens
  useEffect(() => {
    if (isOpen) {
      resetForm();
    }
  }, [isOpen, resetForm]);

  const handleClose = () => {
    resetForm();
    onClose();
  };

  // Check if mobile already exists in database (indexed MySQL API check for 10+ lakh records)
  useEffect(() => {
    if (!isOpen || cleanEnteredMobile.length !== 10) {
      setRemoteMatch(null);
      setIsCheckingMobile(false);
      return;
    }

    const controller = new AbortController();
    setIsCheckingMobile(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.customers.checkMobile(cleanEnteredMobile, controller.signal);
        if (res && res.exists) {
          setRemoteMatch(res);
        } else {
          setRemoteMatch(null);
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          setRemoteMatch(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsCheckingMobile(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, cleanEnteredMobile]);

  if (!isOpen) return null;

  // Check if mobile already exists in local state or MySQL API response
  const localMatch = cleanEnteredMobile.length === 10
    ? customers.find(c => c.mobile && c.mobile.replace(/\D/g, '').slice(-10) === cleanEnteredMobile)
    : null;
  const existingRecord = localMatch || remoteMatch;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || isCheckingMobile) return;
    const errors = {};

    if (customerType === 'known') {
      if (!name.trim()) {
        errors.name = 'Contact / Proprietor Name is required';
      } else if (!/^[A-Za-z][A-Za-z\s.]*$/.test(name.trim())) {
        errors.name = 'Please enter a valid alphabetic name';
      }
    }
    if (!mobile.trim()) {
      errors.mobile = 'Mobile Number is required';
    } else if (!isValidIndianMobile(cleanEnteredMobile)) {
      errors.mobile = 'Please enter a valid 10-digit Indian mobile number (starting with 6-9)';
    }
    if (business.trim() && (!/^[A-Za-z0-9][A-Za-z0-9\s.&,'/-]*$/.test(business.trim()) || !hasAlphaChar(business))) {
      errors.business = 'Please enter a valid Business / Sector (must include letters)';
    }
    if (!source) {
      errors.source = 'Please select a Database Source';
    }
    if (source === 'Reference' && !referenceFrom.trim()) {
      errors.referenceFrom = 'Please specify who provided this reference';
    } else if ((source === 'Reference' || source === 'Bills') && referenceFrom.trim() && (!/^[A-Za-z0-9][A-Za-z0-9\s.&,'/-]*$/.test(referenceFrom.trim()) || !hasAlphaChar(referenceFrom))) {
      errors.referenceFrom = 'Please enter a valid reference name (must include letters)';
    }
    if (source === 'Activities') {
      if (!city.trim()) {
        errors.city = 'Please enter location for Activities source';
      } else if (!/^[A-Za-z0-9][A-Za-z0-9\s.,/-]*$/.test(city.trim()) || !hasAlphaChar(city)) {
        errors.city = 'Please enter a valid location (must include letters)';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      showToast('Please check the highlighted fields', 'error');
      return;
    }

    if (existingRecord) {
      const dbLoc = existingRecord.location || (existingRecord.databaseType ? `${existingRecord.databaseType.toUpperCase()} Database` : 'Master Database');
      showToast(`Telephone number ${formatMobileNumber(existingRecord.mobile)} already exists in ${dbLoc} (${existingRecord.name || 'Unknown'})!`, 'error');
      return;
    }

    setFormErrors({});

    const formattedMobile = `+91 ${cleanEnteredMobile}`;

    setIsSubmitting(true);
    try {
      const saved = await addCustomer({
        name: customerType === 'known' ? (name.trim() || 'Contact Lead') : 'Unknown / Lead',
        mobile: formattedMobile,
        business: business.trim() || 'General Business',
        city: source === 'Activities' ? city.trim() : '',
        location: source === 'Activities' ? city.trim() : '',
        databaseType,
        customerType,
        source,
        referenceFrom: (source === 'Reference' || source === 'Bills') ? referenceFrom.trim() : '',
        isCustomer: false, // Explicitly not a verified customer profile (database lead only)
        submittedBy: currentUser?.id,
        submittedByName: currentUser?.name,
        assignedTo: currentUser?.role === 'RM' ? currentUser.id : '',
        assignedName: currentUser?.role === 'RM' ? currentUser.name : '',
        documents: [],
        services: []
      });

      if (!saved) return;

      // Reset & close (CRMContext.addCustomer already displays confirmation toast)
      handleClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 !mt-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
      <div className="relative my-auto w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 px-4 sm:px-6 py-3.5 sm:py-4 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold-400/20 border border-gold-300/30 text-gold-300 shadow-sm">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] uppercase tracking-wider font-bold text-gold-300 block">
                Master Database Lead
              </span>
              <h3 className="text-base font-bold text-white">Add Database Record</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1 text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-6 space-y-4 flex-1 overflow-y-auto">
          {/* Classification Selector: Known vs Unknown */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
              Classification Type <span className="text-rose-500">*</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setCustomerType('known')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 ${
                  customerType === 'known'
                    ? 'border-burgundy-800 bg-burgundy-50 text-burgundy-950 ring-2 ring-burgundy-800/10'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <User className="w-4 h-4 text-blue-600" />
                <span>Known Contact</span>
              </button>

              <button
                type="button"
                onClick={() => setCustomerType('unknown')}
                className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 ${
                  customerType === 'unknown'
                    ? 'border-burgundy-800 bg-burgundy-50 text-burgundy-950 ring-2 ring-burgundy-800/10'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Tag className="w-4 h-4 text-amber-600" />
                <span>Unknown / Raw Lead</span>
              </button>
            </div>
          </div>

          {/* Contact Details */}
          <div className="space-y-3 pt-1 border-t border-slate-100">
            {customerType === 'known' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Contact / Proprietor Name <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    placeholder="e.g. S. Ramanathan"
                    value={name}
                    onChange={(e) => {
                      clearFieldError('name');
                      setName(e.target.value.replace(/[^A-Za-z\s.]/g, ''));
                    }}
                    className={`w-full text-xs rounded-xl border py-2 pl-9 pr-3 focus:outline-none ${
                      formErrors.name
                        ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                        : 'border-slate-300 focus:border-burgundy-800'
                    }`}
                  />
                </div>
                {formErrors.name && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.name}</p>
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Contact Name
                </label>
                <input
                  type="text"
                  disabled
                  value="Unknown / Lead"
                  className="w-full text-xs rounded-xl border border-slate-200 bg-slate-100 py-2 px-3 text-slate-500 cursor-not-allowed"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mobile Number <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Phone className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                <input
                  type="tel"
                  inputMode="numeric"
                  required
                  placeholder="10-digit mobile number"
                  value={mobile}
                  onChange={(e) => {
                    clearFieldError('mobile');
                    setMobile(sanitizeMobileInput(e.target.value));
                  }}
                  className={`w-full text-xs rounded-xl border py-2 pl-9 pr-3 focus:outline-none ${
                    existingRecord || formErrors.mobile
                      ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                      : 'border-slate-300 focus:border-burgundy-800'
                  }`}
                />
              </div>
              {formErrors.mobile && !existingRecord && (
                <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.mobile}</p>
              )}
              {isCheckingMobile && !existingRecord && (
                <div className="text-[11px] text-slate-500 font-medium mt-1">
                  Checking database...
                </div>
              )}
              {existingRecord && (
                <div className="flex items-center gap-1.5 text-[11px] text-rose-700 font-semibold mt-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Number already exists in {existingRecord.location || (existingRecord.databaseType ? `${existingRecord.databaseType.toUpperCase()} Database` : 'Master Database')} ({existingRecord.name || 'Unknown'})</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Business / Sector
                </label>
                <div className="relative">
                  <Building className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    placeholder="e.g. Textiles, Rice Mill, Pharmacy"
                    value={business}
                    onChange={(e) => {
                      clearFieldError('business');
                      setBusiness(e.target.value.replace(/[^A-Za-z0-9\s.&,'/-]/g, ''));
                    }}
                    className={`w-full text-xs rounded-xl border py-2 pl-9 pr-3 focus:outline-none ${
                      formErrors.business
                        ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                        : 'border-slate-300 focus:border-burgundy-800'
                    }`}
                  />
                </div>
                {formErrors.business && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.business}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Database Source <span className="text-rose-500">*</span>
                </label>
                <select
                  required
                  value={source}
                  onChange={(e) => {
                    clearFieldError('source');
                    clearFieldError('referenceFrom');
                    clearFieldError('city');
                    setSource(e.target.value);
                  }}
                  className={`w-full text-xs rounded-xl border py-2 px-3 bg-white focus:outline-none cursor-pointer ${
                    formErrors.source
                      ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                      : 'border-slate-300 focus:border-burgundy-800'
                  } ${
                    source ? 'text-slate-800' : 'text-slate-400'
                  }`}
                >
                  <option value="" className="text-slate-400">Select</option>
                  <option value="Bills" className="text-slate-800">1. Bills</option>
                  <option value="Open Source" className="text-slate-800">2. Open Source</option>
                  <option value="Reference" className="text-slate-800">3. Reference</option>
                  <option value="Activities" className="text-slate-800">4. Activities</option>
                </select>
                {formErrors.source && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.source}</p>
                )}
              </div>
            </div>

            {(source === 'Reference' || source === 'Bills') && (
              <div className="animate-fade-in">
                <label className="block text-xs font-semibold text-amber-900 mb-1">
                  {source === 'Reference' ? (
                    <>Reference From / Who? <span className="text-rose-500">*</span></>
                  ) : (
                    'Reference'
                  )}
                </label>
                <div className="relative">
                  <Share2 className="absolute left-3 top-2.5 w-4 h-4 text-amber-600" />
                  <input
                    type="text"
                    required={source === 'Reference'}
                    placeholder={source === 'Reference' ? 'Enter recommender or client name' : 'Enter reference'}
                    value={referenceFrom}
                    onChange={(e) => {
                      clearFieldError('referenceFrom');
                      setReferenceFrom(e.target.value.replace(/[^A-Za-z0-9\s.&,'/-]/g, ''));
                    }}
                    className={`w-full text-xs rounded-xl border py-2 pl-9 pr-3 focus:outline-none ${
                      formErrors.referenceFrom
                        ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                        : 'border-amber-300 bg-amber-50/50 focus:border-amber-600'
                    }`}
                  />
                </div>
                {formErrors.referenceFrom && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.referenceFrom}</p>
                )}
              </div>
            )}

            {source === 'Activities' && (
              <div className="animate-fade-in">
                <label className="block text-xs font-semibold text-emerald-900 mb-1">
                  Location <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-2.5 w-4 h-4 text-emerald-600" />
                  <input
                    type="text"
                    required
                    placeholder="Enter location"
                    value={city}
                    onChange={(e) => {
                      clearFieldError('city');
                      setCity(e.target.value.replace(/[^A-Za-z0-9\s.,/-]/g, ''));
                    }}
                    className={`w-full text-xs rounded-xl border py-2 pl-9 pr-3 focus:outline-none ${
                      formErrors.city
                        ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                        : 'border-emerald-300 bg-emerald-50/50 focus:border-emerald-600'
                    }`}
                  />
                </div>
                {formErrors.city && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.city}</p>
                )}
              </div>
            )}
          </div>

          <div className="text-[11px] text-slate-500 italic bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            ℹ️ Record saves as a prospect into the Master Database. No Customer ID is assigned because raw database entries are not yet converted customers.
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!!existingRecord || isCheckingMobile || isSubmitting}
              className="px-5 py-2 text-xs font-bold text-white bg-burgundy-900 hover:bg-burgundy-800 rounded-xl shadow-md transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Saving...' : 'Save Database Record'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
