import React, { useState, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { useCRM } from '../../context/CRMContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { formatMobileNumber, extractMobileFromRow, extractIndianMobile10, parseExcelWorkbookAllSheets } from '../../utils/formatters';
import { PlusCircle, Building2, User, Phone, MapPin, Tag, Share2, UploadCloud, FileSpreadsheet, Download, CheckCircle, AlertTriangle, Trash2 } from 'lucide-react';

const getClean10Digits = (num) => String(num || '').replace(/\D/g, '').slice(-10);
const capitalizeWords = (str) => String(str || '').replace(/(^|\s)\S/g, (ch) => ch.toUpperCase());

export const DailyActivityForm = () => {
  const { addDailyActivity, processBulkExcelImport, customers = [], activities = [], leads = [] } = useCRM();
  const { currentUser, showToast } = useAuth();

  const [customerType, setCustomerType] = useState('known'); // 'known' | 'unknown' | 'open_source'
  const [openSourceType, setOpenSourceType] = useState(''); // '' | 'known' | 'unknown'
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [business, setBusiness] = useState('');
  const [source, setSource] = useState(''); // '' | 'Bills' | 'Open Source' | 'Reference' | 'Activities'
  const [referenceFrom, setReferenceFrom] = useState('');
  const [location, setLocation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Bulk Excel Upload state for Open Source
  const fileInputRef = useRef(null);
  const [bulkFile, setBulkFile] = useState(null);
  const [isBulkParsing, setIsBulkParsing] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [isBulkSaved, setIsBulkSaved] = useState(false);
  const [openSourceReference, setOpenSourceReference] = useState('');
  const [openSourceRefError, setOpenSourceRefError] = useState('');

  const handleDownloadSample = () => {
    const isUnknownSample = openSourceType === 'unknown';
    const hasUploadedRows = Array.isArray(bulkResult?.previewList) && bulkResult.previewList.length > 0;

    const sampleRows = hasUploadedRows
      ? bulkResult.previewList.map((row, idx) => (
          isUnknownSample
            ? {
                "Sl. No.": idx + 1,
                "Mobile Number": row.mobileFormatted || row.rawMobile || '',
                "Business / Occupation": row.business || ''
              }
            : {
                "Sl. No.": idx + 1,
                "Customer / Proprietor Name": row.name || '',
                "Mobile Number": row.mobileFormatted || row.rawMobile || '',
                "Business / Occupation": row.business || ''
              }
        ))
      : isUnknownSample
        ? [
            {
              "Sl. No.": 1,
              "Mobile Number": "9841288771",
              "Business / Occupation": "Hardware Store"
            },
            {
              "Sl. No.": 2,
              "Mobile Number": "9842511223",
              "Business / Occupation": "Textiles Retail"
            }
          ]
        : [
            {
              "Sl. No.": 1,
              "Customer / Proprietor Name": "Senthil Murugan Traders",
              "Mobile Number": "9840199881",
              "Business / Occupation": "Spices Wholesale"
            },
            {
              "Sl. No.": 2,
              "Customer / Proprietor Name": "Sri Lakshmi Silks",
              "Mobile Number": "9842511223",
              "Business / Occupation": "Textiles Retail"
            }
          ];

    const ws = XLSX.utils.json_to_sheet(sampleRows);
    ws['!cols'] = isUnknownSample
      ? [{ wch: 10 }, { wch: 18 }, { wch: 28 }]
      : [{ wch: 10 }, { wch: 30 }, { wch: 18 }, { wch: 28 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "OpenSourceLeads");
    const outName = hasUploadedRows
      ? (isUnknownSample ? "Open_Source_Unknown_Extracted.xlsx" : "Open_Source_Known_Extracted.xlsx")
      : (isUnknownSample ? "Open_Source_Unknown_Sample.xlsx" : "Open_Source_Known_Sample.xlsx");
    XLSX.writeFile(wb, outName);
    showToast(
      hasUploadedRows
        ? 'Extracted Excel data downloaded in sample template format'
        : 'Sample Excel template downloaded',
      'success'
    );
  };

  const handleBulkUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBulkFile(file);
    setIsBulkParsing(true);
    setBulkResult(null);
    setIsBulkSaved(false);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const { rows: rawData, sheetsWithData } = parseExcelWorkbookAllSheets(wb, XLSX);

        // Guarantee all imported records are tagged as Open Source, Reference Name, and selected Known/Unknown classification
        const resolvedType = openSourceType || (customerType === 'unknown' ? 'unknown' : 'known');
        const resolvedRef = openSourceReference.trim();
        const mappedData = rawData.map(r => ({
          ...r,
          Source: 'Open Source',
          Reference: resolvedRef,
          Type: resolvedType
        }));

        // Check live MySQL database (new_database, old_database, customers) for existing mobile numbers
        const allMobiles10 = mappedData
          .map(r => extractIndianMobile10(extractMobileFromRow(r)) || getClean10Digits(extractMobileFromRow(r)))
          .filter(m => m.length === 10);

        let dbDuplicateMobiles = [];
        if (allMobiles10.length > 0) {
          try {
            const dupRes = await api.dailyActivities.checkBulkDuplicates(allMobiles10);
            if (dupRes?.success && Array.isArray(dupRes.duplicateMobiles)) {
              dbDuplicateMobiles = dupRes.duplicateMobiles;
            }
          } catch {
            // Fall back to in-memory customers + activities check
          }
        }

        const result = processBulkExcelImport(mappedData, dbDuplicateMobiles);
        setBulkResult({
          ...result,
          sheetsWithData
        });
        const sheetLabel = sheetsWithData.length > 1 ? ` across ${sheetsWithData.length} sheets` : '';
        if (result?.importedCount > 0) {
          showToast(`Extracted ${result.importedCount} valid record(s)${sheetLabel}. Click Save to save into database.`, 'info');
        } else {
          showToast(
            result?.duplicateCount > 0
              ? `All ${result.duplicateCount} number(s)${sheetLabel} already exist in the database.`
              : `No valid 10-digit mobile numbers found${sheetLabel}.`,
            'info'
          );
        }
      } catch (err) {
        showToast("Failed to parse Excel file. Please ensure it is a valid .xlsx or .xls file.", 'error');
        console.error(err);
      } finally {
        setIsBulkParsing(false);
      }
    };
    reader.readAsBinaryString(file);
    e.target.value = '';
  };

  const handleSaveBulkImport = async () => {
    if (!bulkResult || isBulkSaved || isBulkParsing || !(bulkResult.importedCount > 0)) return;
    const trimmedRef = openSourceReference.trim();
    if (!trimmedRef) {
      setOpenSourceRefError('Please enter Reference Name');
      showToast('Please enter Reference Name before saving.', 'error');
      return;
    }
    setOpenSourceRefError('');
    setIsBulkParsing(true);
    try {
      await bulkResult.commitImport?.(trimmedRef);
      setIsBulkSaved(true);
    } finally {
      setIsBulkParsing(false);
    }
  };

  const cleanEnteredMobile = getClean10Digits(mobile);
  const [remoteDuplicateMatch, setRemoteDuplicateMatch] = useState(null);

  useEffect(() => {
    if (cleanEnteredMobile.length !== 10 || isSubmitting) {
      setRemoteDuplicateMatch(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await api.customers.checkMobile(cleanEnteredMobile, controller.signal);
        if (res && res.exists) {
          setRemoteDuplicateMatch({
            location: res.location || 'Master Database',
            name: res.name || 'Unknown',
            mobile: res.mobile || cleanEnteredMobile
          });
        } else {
          setRemoteDuplicateMatch(null);
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          setRemoteDuplicateMatch(null);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [cleanEnteredMobile]);

  const localDuplicateMatch = (() => {
    if (cleanEnteredMobile.length !== 10) return null;

    const existingCust = customers.find(
      c => getClean10Digits(c.mobile) === cleanEnteredMobile || getClean10Digits(c.altMobile) === cleanEnteredMobile
    );
    if (existingCust) {
      return {
        location: 'Master Database',
        name: existingCust.name || 'Unknown',
        mobile: existingCust.mobile || existingCust.altMobile
      };
    }

    const existingAct = activities.find(a => getClean10Digits(a.mobile) === cleanEnteredMobile);
    if (existingAct) {
      return {
        location: 'Daily Activities',
        name: existingAct.customerName || 'Unknown',
        mobile: existingAct.mobile
      };
    }

    const existingLead = leads.find(
      l => getClean10Digits(l.mobile) === cleanEnteredMobile || getClean10Digits(l.altMobile) === cleanEnteredMobile
    );
    if (existingLead) {
      return {
        location: 'Lead Pipeline',
        name: existingLead.customerName || 'Unknown',
        mobile: existingLead.mobile || existingLead.altMobile
      };
    }

    return null;
  })();

  const duplicateMatch = isSubmitting ? null : (localDuplicateMatch || remoteDuplicateMatch);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (customerType === 'known' && !customerName.trim()) {
      showToast('Please enter Customer Name for Known Customer entry', 'error');
      return;
    }

    if (!mobile.trim() || cleanEnteredMobile.length < 10) {
      showToast('Please enter a valid 10-digit mobile number', 'error');
      return;
    }

    if (duplicateMatch) {
      showToast(`Mobile number ${formatMobileNumber(duplicateMatch.mobile)} already exists in ${duplicateMatch.location} (${duplicateMatch.name}). Duplicate entries cannot be saved!`, 'error');
      return;
    }

    if (!business.trim()) {
      showToast('Please enter Business / Occupation', 'error');
      return;
    }

    if (!source) {
      showToast('Please select a Database Source', 'error');
      return;
    }

    if (source === 'Reference' && !referenceFrom.trim()) {
      showToast('Please specify "Reference From / Who?" for reference sourced leads', 'error');
      return;
    }

    if (source === 'Activities' && !location.trim()) {
      showToast('Please enter the Location for Activities', 'error');
      return;
    }

    const formattedMobile = `+91 ${cleanEnteredMobile}`;

    setIsSubmitting(true);
    try {
      const saved = await addDailyActivity({
        customerName: customerType === 'known' ? capitalizeWords(customerName.trim()) : 'Unknown / Lead',
        mobile: formattedMobile,
        business: capitalizeWords(business.trim()),
        customerType,
        state: '',
        city: source === 'Activities' ? capitalizeWords(location.trim()) : '',
        location: source === 'Activities' ? capitalizeWords(location.trim()) : '',
        source,
        referenceFrom: (source === 'Reference' || source === 'Bills') ? capitalizeWords(referenceFrom.trim()) : ''
      });

      if (!saved) return;

      // Reset form
      setCustomerName('');
      setMobile('');
      setBusiness('');
      setSource('');
      setReferenceFrom('');
      setLocation('');
      setRemoteDuplicateMatch(null);
    } catch (err) {
      console.error('Error submitting activity:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
        <div>
          <h3 className="text-base font-bold text-burgundy-900 font-corporate">
            Field Sales Daily Entry Form
          </h3>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Customer Type Toggle */}
        <div>
          <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
            Classification Type <span className="text-rose-500">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
            <button
              type="button"
              onClick={() => setCustomerType('known')}
              className={`flex items-center justify-center gap-2 rounded-xl py-2 px-3 text-xs font-bold transition border cursor-pointer ${
                customerType === 'known'
                  ? 'border-burgundy-800 bg-burgundy-50 text-burgundy-950 ring-2 ring-burgundy-800/10'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <User className="w-4 h-4 text-burgundy-800" />
              <span>Known Customer</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomerType('unknown')}
              className={`flex items-center justify-center gap-2 rounded-xl py-2 px-3 text-xs font-bold transition border cursor-pointer ${
                customerType === 'unknown'
                  ? 'border-burgundy-800 bg-burgundy-50 text-burgundy-950 ring-2 ring-burgundy-800/10'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Tag className="w-4 h-4 text-amber-700" />
              <span>Unknown / Lead</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCustomerType('open_source');
                setOpenSourceType('');
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2 px-3 text-xs font-bold transition border cursor-pointer ${
                customerType === 'open_source'
                  ? 'border-blue-700 bg-blue-50 text-blue-950 ring-2 ring-blue-700/10'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4 text-blue-700" />
              <span>Open Source</span>
            </button>
          </div>
        </div>

        {/* Dynamic Fields */}
        {customerType !== 'open_source' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Customer Name (Shown for Known) */}
          {customerType === 'known' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer / Proprietor Name <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  required
                  placeholder="e.g. S. Ramanathan"
                  value={customerName}
                  onChange={(e) => setCustomerName(capitalizeWords(e.target.value))}
                  className="w-full h-11 text-xs md:text-sm rounded-xl border border-slate-300 py-2.5 pl-10 pr-3 focus:outline-none focus:border-burgundy-800 focus:ring-1 focus:ring-burgundy-800 transition bg-white"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">
                Customer Name (Auto-Generated)
              </label>
              <input
                type="text"
                disabled
                value="Unknown / Lead"
                className="w-full h-11 text-xs md:text-sm rounded-xl border border-slate-200 bg-slate-100 py-2.5 px-3.5 text-slate-500 cursor-not-allowed"
              />
            </div>
          )}

          {/* Mobile Number */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Mobile Number <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                required
                placeholder="10-digit mobile (e.g. 9840123456)"
                value={mobile}
                onChange={(e) => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                className={`w-full h-11 text-xs md:text-sm rounded-xl border py-2.5 pl-10 pr-3 focus:outline-none focus:ring-1 transition bg-white ${
                  duplicateMatch
                    ? 'border-rose-500 focus:border-rose-600 focus:ring-rose-500'
                    : 'border-slate-300 focus:border-burgundy-800 focus:ring-burgundy-800'
                }`}
              />
            </div>
            {duplicateMatch && (
              <div className="flex items-center gap-1.5 text-[11px] text-rose-700 font-semibold mt-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Number already exists in {duplicateMatch.location} ({duplicateMatch.name})
                </span>
              </div>
            )}
          </div>

          {/* Business / Occupation */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Business / Occupation <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <Building2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
              <input
                type="text"
                required
                placeholder="e.g. Textiles, Rice Mill, Pharmacy"
                value={business}
                onChange={(e) => setBusiness(capitalizeWords(e.target.value))}
                className="w-full h-11 text-xs md:text-sm rounded-xl border border-slate-300 py-2.5 pl-10 pr-3 focus:outline-none focus:border-burgundy-800 focus:ring-1 focus:ring-burgundy-800 transition bg-white"
              />
            </div>
          </div>

          {/* Database Source */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Database Source <span className="text-rose-500">*</span>
            </label>
            <select
              required
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className={`w-full h-11 text-xs md:text-sm rounded-xl border border-slate-300 py-2.5 px-3.5 focus:outline-none focus:border-burgundy-800 focus:ring-1 focus:ring-burgundy-800 transition bg-white cursor-pointer ${
                source ? 'text-slate-800' : 'text-slate-400'
              }`}
            >
              <option value="" className="text-slate-400">Select</option>
              <option value="Bills" className="text-slate-800">1. Bills</option>
              <option value="Reference" className="text-slate-800">2. Reference</option>
              <option value="Activities" className="text-slate-800">3. Activities</option>
            </select>
          </div>

          {/* Conditional Field: Reference (Shown for Bills or Reference) */}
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
                <Share2 className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-600 pointer-events-none" />
                <input
                  type="text"
                  required={source === 'Reference'}
                  placeholder={source === 'Reference' ? 'Enter recommender or client name' : 'Enter reference'}
                  value={referenceFrom}
                  onChange={(e) => setReferenceFrom(capitalizeWords(e.target.value))}
                  className="w-full h-11 text-xs md:text-sm rounded-xl border border-amber-300 py-2.5 pl-10 pr-3 bg-amber-50/50 focus:outline-none focus:border-amber-600 focus:ring-1 focus:ring-amber-600 transition"
                />
              </div>
            </div>
          )}

          {/* Conditional Field: Location (Shown for Activities) */}
          {source === 'Activities' && (
            <div className="animate-fade-in">
              <label className="block text-xs font-semibold text-emerald-900 mb-1">
                Location <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <MapPin className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-600 pointer-events-none" />
                <input
                  type="text"
                  required
                  placeholder="Enter location"
                  value={location}
                  onChange={(e) => setLocation(capitalizeWords(e.target.value))}
                  className="w-full h-11 text-xs md:text-sm rounded-xl border border-emerald-300 py-2.5 pl-10 pr-3 bg-emerald-50/50 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition"
                />
              </div>
            </div>
          )}
        </div>
        )}

        {/* Bulk Upload Option for Open Source tab */}
        {customerType === 'open_source' && (
          <div className="rounded-xl border-2 border-dashed border-blue-300 bg-blue-50/60 p-4 space-y-3 animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-blue-950">
                    Bulk Upload Open Source Excel File
                  </h4>
                  <p className="text-[11px] text-blue-800">
                    Upload an Excel (.xlsx, .xls, .csv) to auto-import leads into Open Source Database with duplicate checks.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleDownloadSample}
                className="flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-blue-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-50 transition shadow-xs"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Sample Template</span>
              </button>
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-950">
                Select Known or Unknown <span className="text-rose-600">*</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpenSourceType('known')}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold border transition cursor-pointer ${
                    openSourceType === 'known'
                      ? 'border-burgundy-800 bg-burgundy-50 text-burgundy-950 ring-2 ring-burgundy-800/15'
                      : 'border-blue-200 bg-white text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  <User className="w-3.5 h-3.5 text-burgundy-800" />
                  <span>Known</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenSourceType('unknown')}
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold border transition cursor-pointer ${
                    openSourceType === 'unknown'
                      ? 'border-amber-700 bg-amber-50 text-amber-950 ring-2 ring-amber-600/15'
                      : 'border-blue-200 bg-white text-slate-700 hover:bg-blue-50'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5 text-amber-700" />
                  <span>Unknown</span>
                </button>
              </div>
            </div>

            {openSourceType && (
            <div className="space-y-3 pt-1 animate-fade-in">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-blue-950 mb-1">
                  Reference Name <span className="text-rose-600">*</span>
                </label>
                <div className="relative max-w-md">
                  <Share2 className="absolute left-3 top-2.5 w-3.5 h-3.5 text-blue-600" />
                  <input
                    type="text"
                    required
                    disabled={isBulkSaved}
                    placeholder="Enter reference name (e.g. Justdial, IndiaMART, Partner)"
                    value={openSourceReference}
                    onChange={(e) => {
                      setOpenSourceReference(e.target.value);
                      if (openSourceRefError) setOpenSourceRefError('');
                    }}
                    className={`w-full rounded-xl border bg-white py-2 pl-9 pr-3 text-xs font-medium text-slate-800 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500 ${
                      openSourceRefError
                        ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40'
                        : 'border-blue-200 focus:border-blue-600'
                    }`}
                  />
                </div>
                {openSourceRefError && (
                  <p className="text-[11px] font-medium text-rose-600 mt-1">{openSourceRefError}</p>
                )}
              </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="file"
                ref={fileInputRef}
                accept=".xlsx, .xls, .csv"
                onChange={handleBulkUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={isBulkParsing || Boolean(bulkFile)}
                onClick={() => {
                  if (!openSourceType) {
                    showToast('Please select Known or Unknown first.', 'error');
                    return;
                  }
                  if (!openSourceReference.trim()) {
                    setOpenSourceRefError('Please enter Reference Name before uploading.');
                    showToast('Please enter Reference Name before uploading.', 'error');
                    return;
                  }
                  if (bulkFile) {
                    showToast('Only 1 file can be uploaded at a time. Remove the current file first.', 'info');
                    return;
                  }
                  fileInputRef.current?.click();
                }}
                title={bulkFile ? 'Only 1 file allowed. Remove the current file to upload another.' : 'Select 1 Excel/CSV file'}
                className="flex items-center gap-2 rounded-xl bg-blue-700 hover:bg-blue-800 px-4 py-2 text-xs font-bold text-white shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                <span>{isBulkParsing ? 'Parsing Excel...' : `Choose Excel File to Bulk Upload (${openSourceType === 'known' ? 'Known' : 'Unknown'})`}</span>
              </button>

              {bulkFile && (
                <div className="inline-flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-700 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                    {bulkFile.name} ({(bulkFile.size / 1024).toFixed(1)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBulkFile(null);
                      setBulkResult(null);
                      setIsBulkSaved(false);
                      setOpenSourceReference('');
                      setOpenSourceRefError('');
                      if (fileInputRef.current) fileInputRef.current.value = '';
                      showToast('Uploaded Excel file removed', 'info');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-xs font-bold text-rose-700 transition cursor-pointer"
                    title="Remove uploaded Excel file"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove File</span>
                  </button>
                </div>
              )}
            </div>
            </div>
            )}

            {bulkResult && (() => {
              const allRows = Array.isArray(bulkResult.previewList) ? bulkResult.previewList : [];
              const toSaveRows = allRows.filter(r => r.status === 'valid');
              const skippedRows = allRows.filter(r => r.status !== 'valid');
              const sheetNamesList = Array.isArray(bulkResult.sheetsWithData) ? bulkResult.sheetsWithData : [];
              const showSheetCol = sheetNamesList.length > 1;
              const showNameCol = openSourceType !== 'unknown' && allRows.some(r => String(r.name || '').trim());
              const showBusinessCol = allRows.some(r => String(r.business || '').trim());

              return (
                <div className="p-3.5 bg-white rounded-xl border border-blue-200 text-xs space-y-3 animate-fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className={`flex flex-wrap items-center gap-2 font-bold ${isBulkSaved ? 'text-emerald-800' : 'text-blue-900'}`}>
                      <CheckCircle className={`w-4 h-4 ${isBulkSaved ? 'text-emerald-600' : 'text-blue-600'}`} />
                      <span>
                        {isBulkSaved
                          ? `Saved ${toSaveRows.length} lead(s) to Database!`
                          : `${toSaveRows.length} record(s) ready to save • ${skippedRows.length} skipped`}
                      </span>
                      {sheetNamesList.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                          {sheetNamesList.length} sheet{sheetNamesList.length > 1 ? 's' : ''}: {sheetNamesList.join(', ')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 1. Data To Be Saved */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                        {isBulkSaved ? `Saved Records (${toSaveRows.length})` : `To Be Saved (${toSaveRows.length})`}
                      </span>
                    </div>
                    {toSaveRows.length === 0 ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-500 italic">
                        No new records to save. All rows were skipped.
                      </div>
                    ) : (
                      <div className="max-h-80 overflow-auto rounded-lg border border-emerald-200">
                        <table className="w-full text-left text-[11px] text-slate-700">
                          <thead className="bg-emerald-50 text-[10px] font-bold uppercase text-emerald-900 border-b border-emerald-200 sticky top-0">
                            <tr>
                              <th className="px-3 py-2">Sl. No.</th>
                              {showSheetCol && (
                                <th className="px-3 py-2">Sheet</th>
                              )}
                              {showNameCol && (
                                <th className="px-3 py-2">Customer / Proprietor Name</th>
                              )}
                              <th className="px-3 py-2">Mobile Number</th>
                              {showBusinessCol && (
                                <th className="px-3 py-2">Business / Occupation</th>
                              )}
                              <th className="px-3 py-2">Reference Name</th>
                              <th className="px-3 py-2">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-emerald-100/70">
                            {toSaveRows.map((row, idx) => (
                              <tr key={row.id || idx} className="hover:bg-emerald-50/40">
                                <td className="px-3 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                                {showSheetCol && (
                                  <td className="px-3 py-1.5 text-[10px] font-semibold text-blue-700 whitespace-nowrap">{row.sheetName || '-'}</td>
                                )}
                                {showNameCol && (
                                  <td className="px-3 py-1.5 font-semibold text-slate-800">{row.name || '-'}</td>
                                )}
                                <td className="px-3 py-1.5 font-mono">{row.mobileFormatted || row.rawMobile}</td>
                                {showBusinessCol && (
                                  <td className="px-3 py-1.5">{row.business || '-'}</td>
                                )}
                                <td className="px-3 py-1.5 font-medium text-amber-900">
                                  {openSourceReference.trim() || row.referenceFrom || '-'}
                                </td>
                                <td className="px-3 py-1.5">
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    {isBulkSaved ? 'Saved' : 'Ready to Save'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* 2. Skipped Data (Duplicates / Invalid) */}
                  {skippedRows.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-800">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                        <span>Skipped Data — Already in Database / Invalid ({skippedRows.length})</span>
                      </div>
                      <div className="max-h-72 overflow-auto rounded-lg border border-amber-200">
                        <table className="w-full text-left text-[11px] text-slate-700">
                          <thead className="bg-amber-50 text-[10px] font-bold uppercase text-amber-900 border-b border-amber-200 sticky top-0">
                            <tr>
                              <th className="px-3 py-2">Sl. No.</th>
                              {showSheetCol && (
                                <th className="px-3 py-2">Sheet</th>
                              )}
                              {showNameCol && (
                                <th className="px-3 py-2">Customer / Proprietor Name</th>
                              )}
                              <th className="px-3 py-2">Mobile Number</th>
                              {showBusinessCol && (
                                <th className="px-3 py-2">Business / Occupation</th>
                              )}
                              <th className="px-3 py-2">Reason</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-amber-100/70">
                            {skippedRows.map((row, idx) => (
                              <tr key={row.id || idx} className="hover:bg-amber-50/40">
                                <td className="px-3 py-1.5 font-mono text-slate-500">{idx + 1}</td>
                                {showSheetCol && (
                                  <td className="px-3 py-1.5 text-[10px] font-semibold text-blue-700 whitespace-nowrap">{row.sheetName || '-'}</td>
                                )}
                                {showNameCol && (
                                  <td className="px-3 py-1.5 font-semibold text-slate-800">{row.name || '-'}</td>
                                )}
                                <td className="px-3 py-1.5 font-mono">{row.mobileFormatted || row.rawMobile}</td>
                                {showBusinessCol && (
                                  <td className="px-3 py-1.5">{row.business || '-'}</td>
                                )}
                                <td className="px-3 py-1.5">
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    row.status === 'duplicate'
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                                  }`}>
                                    {row.status === 'duplicate' ? 'Duplicate in DB' : 'Invalid Mobile'}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {!isBulkSaved && toSaveRows.length > 0 && (
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setBulkFile(null);
                          setBulkResult(null);
                          setIsBulkSaved(false);
                        }}
                        className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 transition cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveBulkImport}
                        className="flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white shadow-sm transition cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Save to Database ({toSaveRows.length})</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* Submit Bar */}
        {customerType !== 'open_source' && (
        <div className="flex items-center justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex items-center gap-2 rounded-xl bg-burgundy-900 px-6 py-2.5 text-xs font-bold text-white shadow-md hover:bg-burgundy-800 transition disabled:opacity-60"
          >
            <PlusCircle className="w-4 h-4 text-gold-400" />
            <span>{isSubmitting ? 'Saving to Database...' : 'Submit Daily Field Activity'}</span>
          </button>
        </div>
        )}
      </form>
    </div>
  );
};
