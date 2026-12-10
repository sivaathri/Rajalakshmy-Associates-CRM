import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Download, FileText, Loader2 } from 'lucide-react';

export const DocumentPreviewModal = ({ previewDoc, loading = false, onClose, onDownload }) => {
  useEffect(() => {
    if (!previewDoc && !loading) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewDoc, loading, onClose]);

  if (!previewDoc && !loading) return null;

  const mime = String(previewDoc?.mimeType || '').toLowerCase();
  const fileName = previewDoc?.name || 'Document Preview';
  const ext = fileName.split('.').pop()?.toLowerCase() || '';

  const isImage = mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext);
  const isPdf = mime.includes('pdf') || ext === 'pdf';
  const isText = mime.startsWith('text/') || ['txt', 'csv', 'json', 'log'].includes(ext);

  return createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-burgundy-950 via-burgundy-900 to-burgundy-800 px-4 sm:px-5 py-3 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-4 h-4 text-gold-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">{fileName}</h3>
              {previewDoc?.category && (
                <p className="text-[11px] text-gold-300/90 truncate">
                  {previewDoc.category}{previewDoc.size ? ` • ${previewDoc.size}` : ''}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {previewDoc && onDownload && (
              <button
                type="button"
                onClick={onDownload}
                className="flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer"
                title="Download document"
              >
                <Download className="w-3.5 h-3.5 text-gold-300" />
                <span>Download</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer"
              title="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto bg-slate-100 p-3 sm:p-4 flex items-center justify-center min-h-[320px]">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-slate-500 py-16">
              <Loader2 className="w-7 h-7 animate-spin text-burgundy-800" />
              <span className="text-xs font-medium">Loading document preview...</span>
            </div>
          ) : isImage ? (
            <img
              src={previewDoc.objectUrl}
              alt={fileName}
              className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-md bg-white"
            />
          ) : isPdf ? (
            <iframe
              src={previewDoc.objectUrl}
              title={fileName}
              className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white"
            />
          ) : isText ? (
            <iframe
              src={previewDoc.objectUrl}
              title={fileName}
              className="w-full h-[70vh] rounded-lg border border-slate-200 bg-white"
            />
          ) : (
            <div className="flex flex-col items-center text-center gap-3 bg-white rounded-xl border border-slate-200 p-8 max-w-md shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-burgundy-50 text-burgundy-800">
                <FileText className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-800 break-all">{fileName}</p>
                <p className="text-xs text-slate-500 mt-1">
                  Inline preview is not supported for this file format ({mime || ext || 'binary'}).
                </p>
              </div>
              {onDownload && (
                <button
                  type="button"
                  onClick={onDownload}
                  className="flex items-center gap-1.5 rounded-lg bg-burgundy-900 hover:bg-burgundy-800 px-4 py-2 text-xs font-bold text-white transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-gold-400" />
                  <span>Download File</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
