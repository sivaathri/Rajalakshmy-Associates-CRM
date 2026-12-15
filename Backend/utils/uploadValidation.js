const path = require('path');

const SAFE_INLINE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'text/plain'
]);

const ALLOWED_DOC_MIMES = new Set([
  ...SAFE_INLINE_MIMES,
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'application/octet-stream'
]);

const ALLOWED_DOC_EXTENSIONS = new Set([
  '.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif',
  '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt'
]);

const BLOCKED_EXTENSIONS = new Set([
  '.html', '.htm', '.svg', '.svgz', '.xhtml', '.xml',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx',
  '.php', '.asp', '.aspx', '.jsp', '.exe', '.dll',
  '.bat', '.cmd', '.ps1', '.sh', '.vbs'
]);

const BLOCKED_MIMES = new Set([
  'text/html',
  'image/svg+xml',
  'application/xhtml+xml',
  'application/xml',
  'text/xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript'
]);

const detectMagicMime = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;
  if (buffer.slice(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  const head6 = buffer.slice(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return 'image/gif';
  if (
    buffer.length >= 12 &&
    buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
    buffer.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
};

const containsActiveMarkupSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  const sample = buffer.slice(0, 1024).toString('utf8').trimStart().toLowerCase();
  return (
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    sample.startsWith('<svg') ||
    sample.startsWith('<script') ||
    sample.includes('<script') ||
    (sample.startsWith('<?xml') && sample.includes('<svg'))
  );
};

const validateDocumentPayload = ({ buffer = null, mimeType = '', fileName = '' } = {}) => {
  const ext = path.extname(String(fileName || '').trim()).toLowerCase();
  const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();

  if (ext && BLOCKED_EXTENSIONS.has(ext)) {
    return { ok: false, message: `Unsupported or unsafe document file type (${ext}).` };
  }
  if (normalizedMime && BLOCKED_MIMES.has(normalizedMime)) {
    return { ok: false, message: `Unsupported or unsafe document MIME type (${normalizedMime}).` };
  }

  if (Buffer.isBuffer(buffer) && buffer.length > 0) {
    if (containsActiveMarkupSignature(buffer)) {
      return { ok: false, message: 'Active HTML/SVG/script content is not allowed in KYC documents.' };
    }
    const magicMime = detectMagicMime(buffer);
    const effectiveMime = magicMime || normalizedMime || 'application/octet-stream';
    if (!ALLOWED_DOC_MIMES.has(effectiveMime)) {
      return { ok: false, message: `Unsupported document type (${effectiveMime}). Allowed: PDF, JPG, PNG, WEBP, GIF, DOC/DOCX, XLS/XLSX, CSV, TXT.` };
    }
    if (effectiveMime === 'application/octet-stream' && ext && !ALLOWED_DOC_EXTENSIONS.has(ext)) {
      return { ok: false, message: `Unsupported document extension (${ext}).` };
    }
    return { ok: true, mimeType: effectiveMime };
  }

  if (ext && !ALLOWED_DOC_EXTENSIONS.has(ext)) {
    return { ok: false, message: `Unsupported document extension (${ext}).` };
  }
  if (normalizedMime && !ALLOWED_DOC_MIMES.has(normalizedMime)) {
    return { ok: false, message: `Unsupported document MIME type (${normalizedMime}).` };
  }

  return { ok: true, mimeType: normalizedMime || 'application/octet-stream' };
};

module.exports = {
  SAFE_INLINE_MIMES,
  ALLOWED_DOC_MIMES,
  ALLOWED_DOC_EXTENSIONS,
  validateDocumentPayload
};
