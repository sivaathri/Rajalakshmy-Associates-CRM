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

const HEADER_KEYWORDS = new Set([
  'name', 'customer', 'proprietor', 'person', 'party', 'client', 'lead', 'owner',
  'mobile', 'mob', 'phone', 'contact', 'cell', 'whatsapp', 'telephone', 'tel', 'number', 'no',
  'business', 'occupation', 'company', 'firm', 'shop', 'trade', 'category',
  'state', 'city', 'location', 'district', 'area', 'place', 'address',
  'sl', 'sno', 'serial', 'id', 'email', 'reference', 'ref', 'source', 'remarks', 'status'
]);

const NAME_HEADER_EXACT = new Set([
  'name', 'customer name', 'customer proprietor name', 'proprietor name', 'party name',
  'contact name', 'person name', 'client name', 'lead name', 'owner name', 'full name',
  'company name', 'firm name', 'shop name'
]);

const BUSINESS_HEADER_EXACT = new Set([
  'business', 'occupation', 'business occupation', 'company', 'trade', 'nature of business',
  'business name', 'business type', 'profession', 'category', 'sector', 'industry'
]);

const STATE_HEADER_EXACT = new Set(['state', 'region', 'province']);

// Extract a valid 10-digit Indian mobile (6-9 prefix) from raw cell text/number.
// Handles plain "9443454029", "+91 9443454029", or mixed text like "044 98402 89584 and 31172623".
// Rejects landlines like "0413 2340347" and short numbers like "225768".
export const extractIndianMobile10 = (raw) => {
  if (raw === undefined || raw === null) return '';
  const str = String(raw).trim();
  if (!str) return '';

  const toValid10 = (digits) => {
    if (digits.length === 10 && /^[6-9]/.test(digits)) return digits;
    if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits.slice(1))) return digits.slice(1);
    if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) return digits.slice(2);
    return '';
  };

  // 1) Pure single number check (handles "+91 9443454029", "91-9443454029", "09443454029", "94434 54029", "98424-83738")
  if (/^[\d+\-\s().]+$/.test(str)) {
    const valid = toValid10(str.replace(/\D/g, ''));
    if (valid) return valid;
  }

  // 2) Split by common multi-number delimiters (newline, comma, semicolon, slash, pipe, "and", "&", underscore)
  const parts = str.split(/[\n,;\/|_]|(?:\band\b)|&/i);
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const d = trimmed.replace(/\D/g, '');
    const valid = toValid10(d);
    if (valid) return valid;

    // 4) Check space-separated tokens inside the part (e.g. "09442253790 09363108931", "98424-83738 98424-21933")
    const spaceTokens = trimmed.split(/\s+/).filter(Boolean);
    for (const tok of spaceTokens) {
      const td = tok.replace(/\D/g, '');
      const tokValid = toValid10(td);
      if (tokValid) return tokValid;
    }

    // 5) Handle Indian STD/country prefix before a 10-digit mobile (e.g. "044 98402 89584", "413-9843837360", "9143-9443092900")
    // while strictly rejecting foreign country codes like "44-7935209335" (UK) or "234-7027707518" (Nigeria)
    if (d.length >= 12 && d.length <= 14 && d.startsWith('0')) {
      const tail10 = d.slice(-10);
      if (/^[6-9]/.test(tail10)) return tail10;
    }
    const stdMobileMatch = trimmed.match(/^(?:\+?91|0\d{2,4}|413|9143)[\s\-)]+([6-9]\d{9})$/);
    if (stdMobileMatch) return stdMobileMatch[1];
  }

  return '';
};

const isLikelyHeaderRow = (cells = []) => {
  let score = 0;
  let nonEmpty = 0;
  for (const cell of cells) {
    const text = String(cell ?? '').trim();
    if (!text) continue;
    nonEmpty++;
    // Pure phone numbers or numbers cannot be a header row
    if (/^[\d+\-\s().]+$/.test(text)) continue;
    const norm = normalizeExcelHeader(text);
    const tokens = norm.split(' ').filter(Boolean);
    if (MOBILE_HEADER_EXACT.has(norm) || NAME_HEADER_EXACT.has(norm) || BUSINESS_HEADER_EXACT.has(norm)) {
      return true;
    }
    if (tokens.some(t => HEADER_KEYWORDS.has(t))) {
      score++;
    }
  }
  return nonEmpty > 0 && score >= Math.min(2, nonEmpty);
};

// Parse EVERY sheet in an XLSX workbook (supports headered & headerless sheets, any sheet count/names)
export const parseExcelWorkbookAllSheets = (wb, XLSX) => {
  const sheetNames = Array.isArray(wb?.SheetNames) ? wb.SheetNames : [];
  const rows = [];
  const sheetsWithData = [];

  for (const sheetName of sheetNames) {
    const ws = wb.Sheets?.[sheetName];
    if (!ws) continue;

    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    if (!Array.isArray(matrix) || matrix.length === 0) continue;

    const nonEmptyRows = matrix.filter(
      r => Array.isArray(r) && r.some(cell => String(cell ?? '').trim() !== '')
    );
    if (nonEmptyRows.length === 0) continue;

    sheetsWithData.push(sheetName);
    // Scan up to first 10 non-empty rows to find header row (handles title/banner rows above headers)
    const headerScanLimit = Math.min(10, nonEmptyRows.length);
    let headerRowIdx = -1;
    for (let h = 0; h < headerScanLimit; h++) {
      if (isLikelyHeaderRow(nonEmptyRows[h])) {
        headerRowIdx = h;
        break;
      }
    }

    if (headerRowIdx !== -1) {
      const headerRow = nonEmptyRows[headerRowIdx];
      const normHeaders = headerRow.map(h => normalizeExcelHeader(h));
      const mobileCols = [];
      normHeaders.forEach((h, i) => {
        if (MOBILE_HEADER_EXACT.has(h)) mobileCols.push(i);
      });
      normHeaders.forEach((h, i) => {
        if (
          !mobileCols.includes(i) &&
          (h.includes('mobile') || h.includes('phone') || h.includes('contact') || h.includes('whatsapp') || /\bmob\b/.test(h))
        ) {
          mobileCols.push(i);
        }
      });
      const mobileIdx = mobileCols.length > 0 ? mobileCols[0] : -1;
      let nameIdx = normHeaders.findIndex(h => NAME_HEADER_EXACT.has(h));
      if (nameIdx === -1) {
        nameIdx = normHeaders.findIndex(
          (h, i) => !mobileCols.includes(i) && (h.includes('name') || h.includes('proprietor') || h.includes('customer') || h.includes('party'))
        );
      }
      let bizIdx = normHeaders.findIndex(h => BUSINESS_HEADER_EXACT.has(h));
      if (bizIdx === -1) {
        bizIdx = normHeaders.findIndex(
          (h, i) => !mobileCols.includes(i) && i !== nameIdx && (h.includes('business') || h.includes('occupation') || h.includes('trade'))
        );
      }
      const stateIdx = normHeaders.findIndex(h => STATE_HEADER_EXACT.has(h));

      for (let i = headerRowIdx + 1; i < nonEmptyRows.length; i++) {
        const r = nonEmptyRows[i];
        let rawMobileStr = '';
        for (const c of mobileCols) {
          const candidate = String(r[c] ?? '').trim();
          if (candidate && extractIndianMobile10(candidate)) {
            rawMobileStr = candidate;
            break;
          }
          if (!rawMobileStr && candidate) rawMobileStr = candidate;
        }
        if (!rawMobileStr && mobileIdx === -1) {
          // Header existed without a clear mobile column name — scan row for a valid Indian mobile
          for (let c = 0; c < r.length; c++) {
            const candidate = String(r[c] ?? '').trim();
            if (candidate && extractIndianMobile10(candidate)) {
              rawMobileStr = candidate;
              break;
            }
          }
        }
        const nameVal = nameIdx !== -1 ? String(r[nameIdx] ?? '').trim() : '';
        const bizVal = bizIdx !== -1 ? String(r[bizIdx] ?? '').trim() : '';
        const stateVal = stateIdx !== -1 ? String(r[stateIdx] ?? '').trim() : '';
        if (!rawMobileStr && !nameVal && !bizVal) continue;
        rows.push({
          Name: nameVal,
          Mobile: rawMobileStr,
          Business: bizVal,
          State: stateVal,
          SheetName: sheetName
        });
      }
    } else {
      // Headerless sheet (e.g. Row 1 is real data like ["B.Karthik", "9443454029"])
      const sampleRows = nonEmptyRows.slice(0, 50);
      const maxCols = sampleRows.reduce((m, r) => Math.max(m, r.length), 0);

      // Score each column for likelihood of containing phone/mobile numbers vs names
      const mobileScores = new Array(maxCols).fill(0);
      const textScores = new Array(maxCols).fill(0);
      for (const r of sampleRows) {
        for (let c = 0; c < maxCols; c++) {
          const val = String(r[c] ?? '').trim();
          if (!val) continue;
          if (extractIndianMobile10(val)) {
            mobileScores[c] += 2;
          } else if (/^[\d+\-\s().]{6,}$/.test(val)) {
            mobileScores[c] += 1;
          } else if (/[a-zA-Z]{2,}/.test(val) && !/^\d+$/.test(val)) {
            textScores[c] += 1;
          }
        }
      }

      let mobileIdx = -1;
      let bestMobScore = 0;
      mobileScores.forEach((sc, c) => {
        if (sc > bestMobScore) {
          bestMobScore = sc;
          mobileIdx = c;
        }
      });

      let nameIdx = -1;
      let bestTextScore = 0;
      textScores.forEach((sc, c) => {
        if (c !== mobileIdx && sc > bestTextScore) {
          bestTextScore = sc;
          nameIdx = c;
        }
      });

      for (const r of nonEmptyRows) {
        const mobileVal = mobileIdx !== -1 ? String(r[mobileIdx] ?? '').trim() : '';
        const nameVal = nameIdx !== -1 ? String(r[nameIdx] ?? '').trim() : '';
        if (!mobileVal && !nameVal) continue;
        rows.push({
          Name: nameVal,
          Mobile: mobileVal,
          Business: '',
          State: '',
          SheetName: sheetName
        });
      }
    }
  }

  return { rows, sheetNames, sheetsWithData };
};
