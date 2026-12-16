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

const SAFE_RASTER_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
]);

const EXT_REQUIRED_MAGIC = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

const containsActiveMarkupSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  const sample = buffer.slice(0, 4096).toString('utf8').trimStart().toLowerCase();
  return (
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    sample.startsWith('<svg') ||
    sample.startsWith('<script') ||
    sample.includes('<script') ||
    sample.includes('<svg') ||
    sample.includes('<iframe') ||
    (sample.startsWith('<?xml') && sample.includes('<svg'))
  );
};

const isExecutableMagic = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return false;
  // MZ (Windows PE/EXE/DLL) or ELF (Linux binary) or Mach-O
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) return true;
  return false;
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
    if (isExecutableMagic(buffer)) {
      return { ok: false, message: 'Executable binary files are not allowed in KYC documents.' };
    }
    if (containsActiveMarkupSignature(buffer)) {
      return { ok: false, message: 'Active HTML/SVG/script content is not allowed in KYC documents.' };
    }
    const magicMime = detectMagicMime(buffer);
    const expectedFromExt = EXT_REQUIRED_MAGIC[ext] || null;
    const expectedFromMime =
      normalizedMime === 'application/pdf' || SAFE_RASTER_IMAGE_MIMES.has(normalizedMime)
        ? normalizedMime
        : null;

    if ((expectedFromExt || expectedFromMime) && !magicMime) {
      return { ok: false, message: `File signature does not match valid ${expectedFromExt || expectedFromMime} format.` };
    }
    if (expectedFromExt && magicMime && magicMime !== expectedFromExt) {
      return { ok: false, message: `File extension (${ext}) does not match detected file format (${magicMime}).` };
    }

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

const validateAvatarDataUrl = (avatar) => {
  if (typeof avatar !== 'string') {
    return { ok: false, message: 'Invalid avatar format.' };
  }
  const trimmed = avatar.trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return { ok: false, message: 'Avatar must be a valid base64 image (JPG, PNG, WEBP, GIF).' };
  }
  const declaredMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!SAFE_RASTER_IMAGE_MIMES.has(declaredMime)) {
    return { ok: false, message: `Unsupported or unsafe avatar MIME type (${declaredMime}). Allowed: JPG, PNG, WEBP, GIF.` };
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || isExecutableMagic(buffer) || containsActiveMarkupSignature(buffer)) {
    return { ok: false, message: 'Avatar image contains invalid or unsafe content.' };
  }
  const magicMime = detectMagicMime(buffer);
  if (!magicMime || !SAFE_RASTER_IMAGE_MIMES.has(magicMime)) {
    return { ok: false, message: 'Avatar bytes do not match a valid JPG, PNG, WEBP, or GIF image.' };
  }
  return {
    ok: true,
    mimeType: magicMime,
    buffer,
    dataUrl: `data:${magicMime};base64,${buffer.toString('base64')}`
  };
};

module.exports = {
  SAFE_INLINE_MIMES,
  SAFE_RASTER_IMAGE_MIMES,
  ALLOWED_DOC_MIMES,
  ALLOWED_DOC_EXTENSIONS,
  validateDocumentPayload,
  validateAvatarDataUrl
};
