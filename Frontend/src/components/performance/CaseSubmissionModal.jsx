import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useCRM } from '../../context/CRMContext';
import { useAuth } from '../../context/AuthContext';
import { formatMobileNumber, sanitizeMobileInput, getISTDateISO, isValidIndianMobile } from '../../utils/formatters';
import { X, Award, IndianRupee, Calendar, User, Phone, FileText } from 'lucide-react';

export const CaseSubmissionModal = ({ isOpen, onClose }) => {
  const { submitPerformanceCase, customers } = useCRM();
  const { currentUser, showToast } = useAuth();

  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [caseAmount, setCaseAmount] = useState('');
  const [caseDate, setCaseDate] = useState(() => getISTDateISO());
  const [details, setDetails] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCustomerName('');
      setMobile('');
      setCaseAmount('');
      setCaseDate(getISTDateISO());
      setDetails('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelectExistingCustomer = (e) => {
    const custId = e.target.value;
    const found = customers.find(c => c.id === custId);
    if (found) {
      setCustomerName(found.name);
      setMobile(sanitizeMobileInput(found.mobile));
    }
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!customerName.trim() || !mobile || !caseAmount) {
      showToast('Please fill all required fields', 'error');
      return;
    }
    if (!isValidIndianMobile(mobile)) {
      showToast('Please enter a valid 10-digit Indian mobile number (starting with 6-9)', 'error');
      return;
    }
    const amt = Number(caseAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      showToast('Case Sanction Amount must be greater than ₹0', 'error');
      return;
    }
    const todayIso = getISTDateISO();
    if (!caseDate || caseDate > todayIso) {
      showToast('Case Date cannot be in the future', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitPerformanceCase({
        customerName,
        mobile: formatMobileNumber(mobile),
        caseAmount,
        caseDate,
        details
      });
      if (res) {
        onClose();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-4 animate-fade-in">
      <div className="relative my-auto w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-800 px-4 sm:px-6 py-3.5 sm:py-4 text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold-400 text-burgundy-950 shadow-md font-bold">
              <Award className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold">Submit Case Disposition</h3>
              <p className="text-xs text-gold-200">
                Performance tracking & manager approval
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 flex-1 overflow-y-auto space-y-4">
          {/* Quick autofill from existing customer */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Select From Customer Database (Optional autofill)
            </label>
            <select
              onChange={handleSelectExistingCustomer}
              className="w-full text-xs rounded-xl border border-slate-300 py-1.5 px-3 bg-[#FAF6EF]/60 focus:outline-none focus:border-burgundy-800"
            >
              <option value="">-- Choose Existing Contact --</option>
              {customers.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatMobileNumber(c.mobile)}) - {c.business || c.city}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. S. Swaminathan"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer Mobile Number <span className="text-rose-500">*</span>
            </label>
            <input
              type="tel"
              inputMode="numeric"
              required
              placeholder="e.g. 9840122341"
              value={mobile}
              onChange={(e) => setMobile(sanitizeMobileInput(e.target.value))}
              className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Case Sanction Amount (₹) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                required
                placeholder="e.g. 2500000"
                value={caseAmount}
                onChange={(e) => setCaseAmount(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800 font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Case Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                max={getISTDateISO()}
                required
                value={caseDate}
                onChange={(e) => setCaseDate(e.target.value)}
                className="w-full text-xs rounded-xl border border-slate-300 py-2 px-3 focus:outline-none focus:border-burgundy-800"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Case Details / Remarks
            </label>
            <textarea
              rows={3}
              placeholder="Enter product details (Working capital, MSME credit, Term loan), bank branch, commission structure..."
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full text-xs rounded-xl border border-slate-300 p-2.5 focus:outline-none focus:border-burgundy-800"
            />
          </div>

          {/* Submitter info */}
          <div className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-600 border border-slate-200">
            Submitting as: <span className="font-bold text-slate-900">{currentUser?.name}</span> ({currentUser?.role})
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-burgundy-900 hover:bg-burgundy-800 px-6 py-2.5 text-xs font-bold text-white shadow-md transition"
            >
              Submit Case for Approval
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
