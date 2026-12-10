import { api } from '../services/api';

export const MAX_KYC_FILE_BYTES = 50 * 1024 * 1024; // 50 MB max upload size (auto-compressed before saving)
const IMAGE_COMPRESS_THRESHOLD_BYTES = 600 * 1024; // Compress raster images larger than 600 KB
const COMPRESSIBLE_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/bmp'];

export const formatDocBytes = (bytes) => {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return '0 KB';
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round((num / 1024) * 10) / 10)} KB`;
};

// Automatically downscale & re-encode oversized raster images (> 600 KB) on client before upload
export const compressUploadFile = async (file) => {
  if (!file || !(file instanceof Blob)) return file;
  if (file.size > MAX_KYC_FILE_BYTES) {
    throw new Error(`"${file.name || 'File'}" exceeds the 50 MB upload limit.`);
  }

  const mimeLower = String(file.type || '').toLowerCase();
  if (!COMPRESSIBLE_IMAGE_TYPES.includes(mimeLower) || file.size <= IMAGE_COMPRESS_THRESHOLD_BYTES) {
    return file;
  }

  try {
    const objUrl = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const imageEl = new Image();
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = reject;
      imageEl.src = objUrl;
    });
    URL.revokeObjectURL(objUrl);

    const maxDim = 2000;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (width > maxDim || height > maxDim) {
      const scale = maxDim / Math.max(width, height);
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    if (!blob || blob.size >= file.size) {
      return file;
    }

    const origName = file.name || 'image.jpg';
    const nextName = /\.[a-z0-9]+$/i.test(origName)
      ? origName.replace(/\.[a-z0-9]+$/i, '.jpg')
      : `${origName}.jpg`;

    return new File([blob], nextName, { type: 'image/jpeg', lastModified: Date.now() });
  } catch {
    return file;
  }
};

export const readFileAsDataUrl = async (rawFile) => {
  if (!rawFile) return null;
  const file = await compressUploadFile(rawFile);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        fileData: String(reader.result || ''),
        mimeType: file.type || 'application/octet-stream',
        size: file.size < rawFile.size
          ? `${formatDocBytes(rawFile.size)} → ${formatDocBytes(file.size)}`
          : formatDocBytes(file.size),
        name: file.name,
        wasClientCompressed: file.size < rawFile.size
      });
    reader.onerror = () => reject(new Error(`Could not read file "${file.name}".`));
    reader.readAsDataURL(file);
  });
};

export const openOrDownloadDocument = async ({ customerId, doc, download = false, showToast, onPreview }) => {
  try {
    let blob = null;
    if (doc?.file instanceof File || doc?.file instanceof Blob) {
      blob = doc.file;
    } else if (doc?.hasFile || (doc?.url && String(doc.url).includes('/documents/'))) {
      const ownerId = doc.customerId || doc.databaseId || customerId;
      if (!ownerId || !doc.id) {
        throw new Error('Document reference is incomplete.');
      }
      const result = await api.customers.fetchDocumentBlob(ownerId, doc.id);
      blob = result.blob;
    } else if (doc?.url && String(doc.url).startsWith('data:')) {
      const res = await fetch(doc.url);
      blob = await res.blob();
    }

    if (!blob) {
      const msg = `No binary file stored for "${doc?.name || 'this document'}".`;
      if (showToast) showToast(msg, 'info');
      return;
    }

    const objectUrl = URL.createObjectURL(blob);
    if (download) {
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = doc?.name || 'kyc-document';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    } else if (onPreview) {
      onPreview({
        objectUrl,
        mimeType: blob.type || doc?.mimeType || '',
        name: doc?.name || 'Document',
        category: doc?.category || '',
        size: doc?.size || '',
        doc
      });
    } else {
      window.open(objectUrl, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    }
  } catch (err) {
    const msg = err?.message || 'Unable to load stored document.';
    if (showToast) showToast(msg, 'error');
  }
};
