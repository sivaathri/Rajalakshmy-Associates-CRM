import React from 'react';
import { createPortal } from 'react-dom';
import { FileCheck2, X } from 'lucide-react';
import { formatMobileNumber } from '../../utils/formatters';

export const DocsCollectedConfirmModal = ({ target, onCancel, onConfirm }) => {
  if (!target) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
        <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 px-5 py-4 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-gold-300" />
            <h3 className="text-sm font-bold text-white">Confirm Document Collection</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1 rounded-lg text-white/80 hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-700">
          <p className="text-sm font-semibold text-slate-900">
            Are you sure the documents are collected for this contact?
          </p>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1">
            <div className="font-bold text-slate-900 text-sm">{target.name || 'Unnamed Contact'}</div>
            <div className="font-mono text-slate-600">{formatMobileNumber(target.mobile)}</div>
            {target.business && <div className="text-slate-500">{target.business}</div>}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-bold text-xs transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirm(target)}
              className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs shadow-sm transition cursor-pointer"
            >
              Yes, Docs Collected
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
