import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import { X, Download, FileText, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const buildDocxSrcDoc = (bodyHtml) => `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #1e293b;
      line-height: 1.6;
      padding: 28px 34px;
      margin: 0;
      background: #ffffff;
      font-size: 14px;
      word-break: break-word;
    }
    h1, h2, h3, h4 { color: #0f172a; margin-top: 1.2em; margin-bottom: 0.45em; }
    p { margin: 0 0 0.75em; }
    img { max-width: 100%; height: auto; border-radius: 6px; margin: 8px 0; }
    table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; vertical-align: top; }
    th { background: #f8fafc; font-weight: 600; }
    ul, ol { padding-left: 22px; margin: 0 0 0.8em; }
  </style>
</head>
<body>${bodyHtml || '<p style="color:#64748b;font-style:italic;">Document is empty.</p>'}</body>
</html>`;

export const DocumentPreviewModal = ({ previewDoc, loading = false, onClose, onDownload }) => {
  const { currentUser } = useAuth() || {};
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState('');
  const [docxHtml, setDocxHtml] = useState('');
  const [sheets, setSheets] = useState([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [textContent, setTextContent] = useState('');

  useEffect(() => {
    if (!previewDoc && !loading) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewDoc, loading, onClose]);

  const mime = String(previewDoc?.mimeType || '').toLowerCase();
  const fileName = previewDoc?.name || 'Document Preview';
  const ext = fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() || '' : '';

  const isDangerousMime = mime.includes('html') || mime.includes('svg') || mime.includes('xml') || mime.includes('javascript');
  const isImage = !isDangerousMime && (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'jfif'].includes(ext));
  const isPdf = !isDangerousMime && (mime === 'application/pdf' || (ext === 'pdf' && (!mime || mime === 'application/octet-stream')));
  const isDocx = ext === 'docx' || mime.includes('wordprocessingml.document');
  const isSpreadsheet =
    ['xlsx', 'xls', 'xlsm', 'ods', 'csv'].includes(ext) ||
    mime.includes('spreadsheetml') ||
    mime.includes('ms-excel');
  const isAudio = mime.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext);
  const isVideo = mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv'].includes(ext);
  const isText =
    !isSpreadsheet &&
    (mime.startsWith('text/') || ['txt', 'json', 'log', 'xml', 'md', 'html', 'htm', 'ini', 'yaml', 'yml'].includes(ext));

  useEffect(() => {
    let cancelled = false;
    setParseError('');
    setDocxHtml('');
    setSheets([]);
    setActiveSheet(0);
    setTextContent('');

    if (!previewDoc?.objectUrl || (!isDocx && !isSpreadsheet && !isText)) {
      setParsing(false);
      return undefined;
    }

    const loadRichPreview = async () => {
      setParsing(true);
      try {
        const res = await fetch(previewDoc.objectUrl);
        if (!res.ok) throw new Error('Unable to read file contents.');

        if (isDocx) {
          const arrayBuffer = await res.arrayBuffer();
          const result = await mammoth.convertToHtml({ arrayBuffer });
          if (!cancelled) setDocxHtml(buildDocxSrcDoc(result.value));
        } else if (isSpreadsheet) {
          const arrayBuffer = await res.arrayBuffer();
          const wb = XLSX.read(arrayBuffer, { type: 'array' });
          const MAX_PREVIEW_ROWS = 500;
          const parsedSheets = (wb.SheetNames || []).map((name) => {
            const allRows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '' });
            return {
              name,
              totalRowCount: allRows.length,
              rows: allRows.slice(0, MAX_PREVIEW_ROWS)
            };
          });
          if (!cancelled) setSheets(parsedSheets);
        } else if (isText) {
          const txt = await res.text();
          if (!cancelled) setTextContent(txt);
        }
      } catch (err) {
        if (!cancelled) {
          setParseError(err?.message || 'Unable to render inline preview for this file.');
        }
      } finally {
        if (!cancelled) setParsing(false);
      }
    };

    loadRichPreview();
    return () => {
      cancelled = true;
    };
  }, [previewDoc?.objectUrl, isDocx, isSpreadsheet, isText]);

  if (!previewDoc && !loading) return null;

  const currentSheet = sheets[activeSheet] || { name: '', rows: [] };
  const watermarkText = currentUser
    ? `${currentUser.id || 'USER'} • ${currentUser.name || 'Staff'} • ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })}`
    : `CONFIDENTIAL • ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true })}`;
  const pdfPreviewUrl = isPdf && previewDoc?.objectUrl
    ? `${previewDoc.objectUrl}#toolbar=0&navpanes=0`
    : previewDoc?.objectUrl;

  return createPortal(
    <div
      className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6 animate-fade-in print:hidden"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden flex flex-col select-none"
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.preventDefault()}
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
        <div
          className="relative flex-1 overflow-auto bg-slate-100 p-3 sm:p-4 flex items-center justify-center min-h-[320px] select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          {!loading && !parsing && previewDoc && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-20 flex flex-wrap items-center justify-center gap-16 overflow-hidden opacity-[0.09] select-none"
            >
              {Array.from({ length: 12 }).map((_, i) => (
                <span
                  key={i}
                  className="-rotate-24 whitespace-nowrap text-sm font-black tracking-wider text-slate-900 uppercase"
                >
                  {watermarkText}
                </span>
              ))}
            </div>
          )}
          {loading || parsing ? (
            <div className="flex flex-col items-center gap-2 text-slate-500 py-16">
              <Loader2 className="w-7 h-7 animate-spin text-burgundy-800" />
              <span className="text-xs font-medium">Loading document preview...</span>
            </div>
          ) : isImage ? (
            <img
              src={previewDoc.objectUrl}
              alt={fileName}
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="max-w-full max-h-[75vh] object-contain rounded-lg shadow-md bg-white select-none"
            />
          ) : isPdf ? (
            <iframe
              src={pdfPreviewUrl}
              title={fileName}
              className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white"
            />
          ) : isDocx && !parseError ? (
            <iframe
              sandbox=""
              srcDoc={docxHtml}
              title={fileName}
              className="w-full h-[75vh] rounded-lg border border-slate-200 bg-white shadow-sm"
            />
          ) : isSpreadsheet && !parseError ? (
            <div className="w-full h-[75vh] flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden shadow-sm">
              {sheets.length > 1 && (
                <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-200 bg-slate-50 overflow-x-auto shrink-0">
                  {sheets.map((s, idx) => (
                    <button
                      key={s.name || idx}
                      type="button"
                      onClick={() => setActiveSheet(idx)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                        activeSheet === idx
                          ? 'bg-burgundy-900 text-white'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {s.name || `Sheet ${idx + 1}`}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex-1 overflow-auto">
                {currentSheet.rows.length === 0 ? (
                  <p className="text-xs text-slate-400 italic text-center py-12">This sheet is empty.</p>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <tbody>
                      {currentSheet.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={rIdx === 0 ? 'bg-slate-100 font-bold text-slate-800 sticky top-0' : 'border-t border-slate-100 hover:bg-slate-50'}
                        >
                          <td className="px-2.5 py-1.5 text-[10px] text-slate-400 border-r border-slate-200 bg-slate-50 w-10 text-center">
                            {rIdx + 1}
                          </td>
                          {(Array.isArray(row) ? row : []).map((cell, cIdx) => (
                            <td key={cIdx} className="px-3 py-1.5 border-r border-slate-100 whitespace-nowrap max-w-[260px] truncate" title={String(cell ?? '')}>
                              {String(cell ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {currentSheet.totalRowCount > currentSheet.rows.length && (
                        <tr>
                          <td colSpan={99} className="px-3 py-2 text-center text-[11px] font-semibold text-amber-800 bg-amber-50 border-t border-amber-200">
                            Showing first {currentSheet.rows.length} of {currentSheet.totalRowCount} rows. Download file to view all rows.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : isText && !parseError ? (
            <pre className="w-full h-[75vh] overflow-auto rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-800 font-mono whitespace-pre-wrap break-words shadow-sm">
              {textContent || '(Empty file)'}
            </pre>
          ) : isAudio ? (
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm w-full max-w-md flex flex-col items-center gap-3">
              <p className="text-xs font-bold text-slate-700 truncate max-w-full">{fileName}</p>
              <audio controls src={previewDoc.objectUrl} className="w-full" />
            </div>
          ) : isVideo ? (
            <video
              controls
              src={previewDoc.objectUrl}
              className="max-w-full max-h-[75vh] rounded-lg shadow-md bg-black"
            />
          ) : (
            <div className="flex flex-col items-center text-center gap-3 bg-white rounded-xl border border-slate-200 p-8 max-w-md shadow-sm">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-burgundy-50 text-burgundy-800">
                <FileText className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-slate-800 break-all">{fileName}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {parseError || `Inline preview is not supported for this file format (${mime || ext || 'binary'}).`}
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
