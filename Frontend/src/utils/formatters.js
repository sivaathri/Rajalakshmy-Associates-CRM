// Utility formatters and export helpers

export const formatCurrency = (amount) => {
  if (amount === undefined || amount === null || isNaN(amount)) return "₹0";
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(amount);
};

export const formatDate = (dateStr) => {
  return formatDateDDMMYYYY(dateStr);
};

// Format mobile number continuously without 5-and-5 space (e.g. +91 9994354019)
export const formatMobileNumber = (val) => {
  if (!val) return "";
  const str = String(val).trim();
  const digits = str.replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+91 ${digits.slice(2)}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return `+91 ${digits.slice(1)}`;
  }
  return str.replace(/(\d{4,6})\s+(\d{4,6})/g, '$1$2').trim();
};

// Strip all non-numeric characters for mobile inputs; handles +91/0-prefixed pastes and caps at 10 digits
export const sanitizeMobileInput = (val) => {
  if (!val) return '';
  const str = String(val);
  const withoutPlus91 = str.replace(/^\s*\+91[\s-]*/i, '');
  const digits = withoutPlus91.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) {
    return digits.slice(1);
  }
  return digits.slice(0, 10);
};

// Shared validation helpers
export const isValidIndianMobile = (val) => /^[6-9]\d{9}$/.test(sanitizeMobileInput(val));
export const hasAlphaChar = (val) => /[A-Za-z]/.test(String(val || ''));
export const hasAlphanumericChar = (val) => /[A-Za-z0-9]/.test(String(val || ''));
export const isValidPersonOrEntityName = (val) => {
  const s = String(val || '').trim();
  return Boolean(s) && /^[A-Za-z][A-Za-z0-9\s.&,'()-]*$/.test(s);
};
export const isValidAlphaPlace = (val) => {
  const s = String(val || '').trim();
  return Boolean(s) && /^[A-Za-z][A-Za-z\s.-]*$/.test(s);
};
export const isValidInterestRate = (val) => {
  const s = String(val || '').trim().replace(/%$/, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return false;
  const num = Number(s);
  return Number.isFinite(num) && num > 0 && num <= 100;
};
export const isStrongEnoughPassword = (val) => {
  const s = String(val || '');
  return s.length >= 6 && !/\s/.test(s) && /[A-Za-z]/.test(s) && /\d/.test(s);
};
export const getMaxFutureDateISO = (yearsAhead = 2) => {
  const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  d.setUTCFullYear(d.getUTCFullYear() + yearsAhead);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};

export const matchesMobileSearch = (mobile, query) => {
  if (!mobile || !query) return false;
  if (String(mobile).toLowerCase().includes(query.toLowerCase())) return true;
  const qDigits = String(query).replace(/\D/g, '');
  if (!qDigits) return false;
  return String(mobile).replace(/\D/g, '').includes(qDigits);
};

// Format strictly to DD-MM-YYYY (e.g. 17-11-2026)
export const formatDateDDMMYYYY = (dateInput) => {
  if (!dateInput) return "-";
  if (typeof dateInput === 'string' && /^\d{2}-\d{2}-\d{4}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  // If input is YYYY-MM-DD
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [y, m, d] = dateInput.trim().split('-');
    return `${d}-${m}-${y}`;
  }
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (!date || isNaN(date.getTime())) return String(dateInput);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}-${month}-${year}`;
};

export const formatDateTime = (dateStr) => {
  if (!dateStr) return "-";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const time = date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${day}-${month}-${year} ${time}`;
};

export const getStatusBadgeClass = (status) => {
  const normalized = (status || "").toLowerCase();
  switch (normalized) {
    case 'ok':
    case 'approved':
    case 'completed':
    case 'saved':
    case 'active':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200 ring-1 ring-emerald-500/20';
    case 'reminder':
    case 'in progress':
    case 'in review':
    case 'pending':
    case 'pending approval':
      return 'bg-amber-50 text-amber-800 border-amber-200 ring-1 ring-amber-500/20';
    case 'not attend':
      return 'bg-blue-50 text-blue-800 border-blue-200 ring-1 ring-blue-500/20';
    case 'no need':
    case 'rejected':
    case 'inactive':
      return 'bg-rose-50 text-rose-800 border-rose-200 ring-1 ring-rose-500/20';
    case 'field visit':
      return 'bg-purple-50 text-purple-800 border-purple-200 ring-1 ring-purple-500/20';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

// Check if a date string (DD-MM-YYYY or YYYY-MM-DD or Date object) falls on a Sunday
export const isSundayDate = (dateInput) => {
  if (!dateInput) return false;
  if (dateInput instanceof Date) {
    return dateInput.getDay() === 0;
  }
  const str = String(dateInput).trim();
  const parts = str.split('-');
  if (parts.length !== 3) return false;
  let d, m, y;
  if (parts[0].length === 2 && parts[2].length === 4) {
    d = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10) - 1;
    y = parseInt(parts[2], 10);
  } else if (parts[0].length === 4) {
    y = parseInt(parts[0], 10);
    m = parseInt(parts[1], 10) - 1;
    d = parseInt(parts[2], 10);
  } else {
    return false;
  }
  const dateObj = new Date(y, m, d);
  return dateObj.getDay() === 0;
};

// Convert date to YYYY-MM-DD format
export const toIsoDateString = (dateInput) => {
  if (!dateInput) return '';
  if (dateInput instanceof Date) {
    const y = dateInput.getFullYear();
    const m = String(dateInput.getMonth() + 1).padStart(2, '0');
    const d = String(dateInput.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(dateInput).trim();
  const parts = str.split('-');
  if (parts.length === 3) {
    if (parts[0].length === 2 && parts[2].length === 4) {
      return `${parts[2]}-${parts[1]}-${parts[0]}`;
    }
    if (parts[0].length === 4) {
      return str;
    }
  }
  return '';
};

// Check if a date is a declared company holiday
export const getHolidayForDate = (dateInput, holidays = []) => {
  if (!dateInput || !Array.isArray(holidays) || holidays.length === 0) return null;
  const iso = toIsoDateString(dateInput);
  if (!iso) return null;
  return holidays.find(h => h.date === iso) || null;
};

export const isHolidayDate = (dateInput, holidays = []) => {
  return Boolean(getHolidayForDate(dateInput, holidays));
};

// Indian Standard Time (IST, UTC+05:30) helpers — independent of browser/server timezone
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const toISTWallDate = (dateInput = Date.now()) => {
  const ms = dateInput instanceof Date ? dateInput.getTime() : Number(dateInput);
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return new Date(safeMs + IST_OFFSET_MS);
};

export const getISTDateISO = (dateInput = Date.now()) => {
  const w = toISTWallDate(dateInput);
  const y = w.getUTCFullYear();
  const m = String(w.getUTCMonth() + 1).padStart(2, '0');
  const d = String(w.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const getISTDateDDMMYYYY = (dateInput = Date.now()) => {
  const w = toISTWallDate(dateInput);
  const d = String(w.getUTCDate()).padStart(2, '0');
  const m = String(w.getUTCMonth() + 1).padStart(2, '0');
  const y = w.getUTCFullYear();
  return `${d}-${m}-${y}`;
};

export const isISTSunday = (dateInput = Date.now()) => {
  return toISTWallDate(dateInput).getUTCDay() === 0;
};

export const getNextISTMidnightMs = (dateInput = Date.now()) => {
  const w = toISTWallDate(dateInput);
  return Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() + 1, 0, 0, 0, 0) - IST_OFFSET_MS;
};

export const formatISTTime = (dateInput = Date.now(), withSeconds = false) => {
  const ms = dateInput instanceof Date ? dateInput.getTime() : Number(dateInput);
  const safeDate = Number.isFinite(ms) ? new Date(ms) : new Date();
  return safeDate.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: true
  });
};

// Strip seconds from formatted time strings (e.g. "03:45:57 PM" -> "03:45 PM")
export const formatTimeNoSeconds = (timeStr) => {
  if (!timeStr) return '—';
  return String(timeStr)
    .trim()
    .replace(/^(\d{1,2}:\d{2}):\d{2}(\s*[AP]M)?$/i, (_, hm, ampm) => `${hm}${ampm ? ampm.toUpperCase() : ''}`);
};

// CSV Export Utility (neutralizes CSV formula injection)
const sanitizeCsvCell = (rawVal) => {
  let val = rawVal;
  if (val === null || val === undefined) val = '';
  else if (typeof val === 'object') val = JSON.stringify(val);
  let str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

export const exportToCSV = (data, filename = 'export.csv') => {
  if (!data || !data.length) return;
  const headers = Object.keys(data[0]);
  const headerLine = headers.map(h => sanitizeCsvCell(h)).join(',');
  const rows = data.map(obj =>
    headers.map(header => sanitizeCsvCell(obj[header])).join(',')
  );

  const csvString = [headerLine, ...rows].join('\n');
  const blob = new Blob(['\uFEFF' + csvString], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Indian PAN Card Helpers (Format: AAAAA9999A — 5 letters, 4 digits, 1 letter)
export const sanitizePanInput = (val = '') => {
  const raw = String(val).toUpperCase().replace(/[^A-Z0-9]/g, '');
  let out = '';
  for (const ch of raw) {
    if (out.length < 5) {
      if (/[A-Z]/.test(ch)) out += ch;
    } else if (out.length < 9) {
      if (/[0-9]/.test(ch)) out += ch;
    } else if (out.length === 9) {
      if (/[A-Z]/.test(ch)) out += ch;
    }
  }
  return out;
};

export const isSameCustomerRecord = (a, b) => {
  if (!a || !b) return false;
  const aIds = [a.id, a.customerId, a.databaseId].filter(Boolean);
  const bIds = [b.id, b.customerId, b.databaseId].filter(Boolean);
  return aIds.some(id => bIds.includes(id));
};

export const findLocalCustomerByMobile = (customers = [], mobileDigits = '', excludeRecord = null) => {
  const target = sanitizeMobileInput(mobileDigits);
  if (target.length !== 10) return null;
  return (customers || []).find(c => {
    if (!c || (excludeRecord && isSameCustomerRecord(c, excludeRecord))) return false;
    return sanitizeMobileInput(c.mobile) === target || sanitizeMobileInput(c.altMobile) === target;
  }) || null;
};

export const isValidPanNumber = (val = '') => /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(String(val).trim().toUpperCase());

const MOBILE_HEADER_EXACT = new Set([
  'mobile',
  'mobile no',
  'mobile number',
  'mobile num',
  'mob',
  'mob no',
  'mob number',
  'phone',
  'phone no',
  'phone number',
  'contact',
  'contact no',
  'contact number',
  'cell',
  'cell no',
  'cell number',
  'whatsapp',
  'whatsapp no',
  'whatsapp number',
  'telephone',
  'tel',
  'tel no',
  'number'
]);

const normalizeExcelHeader = (key = '') =>
  String(key).trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Extract mobile value from an Excel/CSV row regardless of header casing, spacing, or "No." suffix
export const extractMobileFromRow = (row) => {
  if (!row || typeof row !== 'object') return '';
  const direct = row.Mobile ?? row.mobile ?? row['Mobile Number'] ?? row['MOBILE NO'] ?? row['Mobile No'] ?? row['Phone'] ?? row['Contact'];
  if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
    return String(direct).trim();
  }
  const entries = Object.entries(row);
  let matchedKey = false;
  for (const [k, v] of entries) {
    const norm = normalizeExcelHeader(k);
    if (MOBILE_HEADER_EXACT.has(norm)) {
      matchedKey = true;
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        return String(v).trim();
      }
    }
  }
  if (!matchedKey) {
    for (const [k, v] of entries) {
      const norm = normalizeExcelHeader(k);
      if (norm.includes('alt') || norm.includes('secondary') || norm.includes('emergency')) continue;
      if (
        norm.includes('mobile') ||
        norm.includes('phone') ||
        norm.includes('contact') ||
        norm.includes('whatsapp') ||
        /\bmob\b/.test(norm)
      ) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          return String(v).trim();
        }
      }
    }
  }
  return '';
};
