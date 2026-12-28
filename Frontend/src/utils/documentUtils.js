import * as pdfjsLib from 'pdfjs-dist';
import { api } from '../services/api';

const pdfWorkerUrl =
  typeof window !== 'undefined' && window.location?.protocol !== 'file:'
    ? `${window.location.origin}/pdf.worker.min.mjs`
    : './pdf.worker.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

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

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const imageEl = new Image();
      imageEl.onload = () => resolve(imageEl);
      imageEl.onerror = reject;
      imageEl.src = objUrl;
    });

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
  } finally {
    URL.revokeObjectURL(objUrl);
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
        size: formatDocBytes(file.size),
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
      const msg = `File not available for "${doc?.name || 'this document'}". Please upload it again.`;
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
      const mimeLower = String(blob.type || doc?.mimeType || '').toLowerCase();
      const isDangerous = mimeLower.includes('html') || mimeLower.includes('svg') || mimeLower.includes('xml') || mimeLower.includes('javascript');
      if (isDangerous) {
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = doc?.name || 'document';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } else {
        window.open(objectUrl, '_blank', 'noopener,noreferrer');
      }
      setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
    }
  } catch (err) {
    const msg = err?.message || 'Unable to load stored document.';
    if (showToast) showToast(msg, 'error');
  }
};

export const fetchAppLogoForPdf = async () => {
  const candidates = ['./logo.png', '/logo.png', './login-card-logo.png', '/login-card-logo.png'];
  for (const src of candidates) {
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = src;
      });
      const width = img.naturalWidth || img.width || 120;
      const height = img.naturalHeight || img.height || 120;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      ctx.drawImage(img, 0, 0, width, height);

      // Trim transparent margins so the logo centers symmetrically inside its badge
      const { data } = ctx.getImageData(0, 0, width, height);
      let minX = width, minY = height, maxX = -1, maxY = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (data[(y * width + x) * 4 + 3] > 10) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX >= minX && maxY >= minY) {
        const cropW = maxX - minX + 1;
        const cropH = maxY - minY + 1;
        const cropCanvas = document.createElement('canvas');
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        const cropCtx = cropCanvas.getContext('2d');
        if (cropCtx) {
          cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
          return {
            dataUrl: cropCanvas.toDataURL('image/png'),
            format: 'PNG',
            width: cropW,
            height: cropH
          };
        }
      }

      return {
        dataUrl: canvas.toDataURL('image/png'),
        format: 'PNG',
        width,
        height
      };
    } catch {
      // try next candidate
    }
  }
  return null;
};

export const fetchDocumentPagesForPdf = async ({ customerId, doc }) => {
  try {
    const mimeHint = String(doc?.mimeType || '').toLowerCase();
    const nameHint = String(doc?.name || '').toLowerCase();
    const looksLikeImage =
      mimeHint.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp)$/i.test(nameHint);
    const looksLikePdf =
      mimeHint.includes('pdf') ||
      /\.pdf$/i.test(nameHint);

    if (!looksLikeImage && !looksLikePdf) return [];

    let blob = null;
    if (doc?.file instanceof File || doc?.file instanceof Blob) {
      blob = doc.file;
    } else if (doc?.hasFile || (doc?.url && String(doc.url).includes('/documents/'))) {
      const ownerId = doc.customerId || doc.databaseId || customerId;
      if (!ownerId || !doc.id) return [];
      const result = await api.customers.fetchDocumentBlob(ownerId, doc.id);
      blob = result.blob;
    } else if (doc?.url && String(doc.url).startsWith('data:')) {
      const res = await fetch(doc.url);
      blob = await res.blob();
    }

    if (!blob) return [];
    const blobMime = String(blob.type || mimeHint).toLowerCase();
    const isPdf = blobMime.includes('pdf') || (/\.pdf$/i.test(nameHint) && !blobMime.startsWith('image/'));
    const isImage = blobMime.startsWith('image/') || (!isPdf && /\.(png|jpe?g|webp|gif|bmp)$/i.test(nameHint));

    if (isImage) {
      const objUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = reject;
          el.src = objUrl;
        });
        const maxDim = 1600;
        let width = img.naturalWidth || img.width || 800;
        let height = img.naturalHeight || img.height || 600;
        if (width > maxDim || height > maxDim) {
          const scale = maxDim / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return [];
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        return [{
          dataUrl: canvas.toDataURL('image/jpeg', 0.88),
          format: 'JPEG',
          width,
          height,
          pageLabel: ''
        }];
      } finally {
        URL.revokeObjectURL(objUrl);
      }
    }

    if (isPdf) {
      const buffer = await blob.arrayBuffer();
      const pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
      try {
        const totalPages = Math.min(pdfDoc.numPages || 0, 20);
        const rendered = [];
        for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
          const page = await pdfDoc.getPage(pageNum);
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          ctx.fillStyle = '#FFFFFF';
          canvas.height && ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({ canvasContext: ctx, viewport }).promise;
          rendered.push({
            dataUrl: canvas.toDataURL('image/jpeg', 0.85),
            format: 'JPEG',
            width: canvas.width,
            height: canvas.height,
            pageLabel: totalPages > 1 ? `Page ${pageNum} of ${totalPages}` : ''
          });
        }
        return rendered;
      } finally {
        await pdfDoc.destroy?.().catch(() => {});
      }
    }

    return [];
  } catch {
    return [];
  }
};
