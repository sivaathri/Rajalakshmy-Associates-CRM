import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useCRM } from '../../context/CRMContext';
import { getSystemNotifications, getNotificationNavState, getNotificationNavLink } from '../../utils/notifications';
import {
  Bell,
  CheckCheck,
  CalendarCheck,
  FileCheck,
  Clock,
  CheckCircle,
  AlertCircle,
  ArrowRight,
  ExternalLink,
  UserCheck,
  Sparkles,
  X
} from 'lucide-react';

export const NotificationsMenu = () => {
  const { currentUser } = useAuth();
  const crm = useCRM();
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const menuRef = useRef(null);

  const storageKey = `rajalakshmy_read_notifications_${currentUser?.id || 'guest'}`;

  // Stored read notification IDs in sessionStorage (scoped per user, cleared on browser close)
  const [readIds, setReadIds] = useState(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Reload read IDs whenever active user switches or another view updates read state
  useEffect(() => {
    const syncReadIds = () => {
      try {
        const saved = sessionStorage.getItem(storageKey);
        setReadIds(saved ? JSON.parse(saved) : []);
      } catch {
        setReadIds([]);
      }
    };
    syncReadIds();
    window.addEventListener('notifications-read-updated', syncReadIds);
    return () => window.removeEventListener('notifications-read-updated', syncReadIds);
  }, [storageKey]);

  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'unread' | 'reminders'

  // Generate dynamic notifications
  const allNotifications = useMemo(() => {
    return getSystemNotifications({
      currentUser,
      customers: crm.customers,
      bankLogins: crm.bankLogins,
      leads: crm.leads,
      leaves: crm.leaves,
      advanceAmounts: crm.advanceAmounts,
      resignations: crm.resignations,
      performanceCases: crm.performanceCases,
      attendance: crm.attendance,
      holidays: crm.holidays,
      regularizations: crm.regularizations,
      dbNotifications: crm.dbNotifications,
      liveNotifications: crm.liveNotifications,
      isAttendanceLoaded: crm.isAttendanceLoaded
    });
  }, [currentUser, crm]);

  const isItemRead = (n) => Boolean(n?.isRead) || readIds.includes(n?.id);

  const unreadCount = useMemo(() => {
    return allNotifications.filter(n => !Boolean(n?.isRead) && !readIds.includes(n?.id)).length;
  }, [allNotifications, readIds]);

  // Sync read IDs (persisted in backend DB + sessionStorage fallback for client-only reminders)
  const markAsRead = (id) => {
    crm.markNotificationRead?.(id);
    if (readIds.includes(id)) return;
    const updated = [...readIds, id];
    setReadIds(updated);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(updated));
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch (err) {
      console.warn(err);
    }
  };

  const markAllAsRead = () => {
    crm.markAllNotificationsRead?.();
    const allIds = allNotifications.map(n => n.id);
    setReadIds(allIds);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(allIds));
      window.dispatchEvent(new Event('notifications-read-updated'));
    } catch (err) {
      console.warn(err);
    }
  };

  // Reset active filter tab whenever the dropdown opens or closes
  useEffect(() => {
    setActiveFilter('all');
  }, [isOpen]);

  // Close when clicking outside or pressing Escape (pause outside-close while Clear Confirm modal is open)
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (showClearConfirmModal) return;
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showClearConfirmModal) {
          setShowClearConfirmModal(false);
        } else {
          setIsOpen(false);
        }
      }
    };

    if (isOpen || showClearConfirmModal) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, showClearConfirmModal]);

  const filteredNotifications = useMemo(() => {
    if (activeFilter === 'unread') {
      return allNotifications.filter(n => !Boolean(n?.isRead) && !readIds.includes(n?.id));
    }
    if (activeFilter === 'reminders') {
      return allNotifications.filter(n => n.type === 'reminder' || n.type === 'bank_login');
    }
    return allNotifications;
  }, [allNotifications, activeFilter, readIds]);

  const getItemIcon = (type) => {
    switch (type) {
      case 'reminder':
        return <CalendarCheck className="w-4 h-4 text-amber-600" />;
      case 'new_login':
        return <FileCheck className="w-4 h-4 text-burgundy-700" />;
      case 'bank_login':
        return <FileCheck className="w-4 h-4 text-emerald-600" />;
      case 'lead_assign':
        return <UserCheck className="w-4 h-4 text-burgundy-700" />;
      case 'attendance':
        return <Clock className="w-4 h-4 text-rose-600" />;
      case 'holiday':
        return <Sparkles className="w-4 h-4 text-amber-600" />;
      case 'approval':
        return <AlertCircle className="w-4 h-4 text-blue-600" />;
      case 'status':
        return <CheckCircle className="w-4 h-4 text-emerald-600" />;
      case 'alert':
      case 'rejected':
        return <AlertCircle className="w-4 h-4 text-rose-600" />;
      default:
        return <CheckCircle className="w-4 h-4 text-slate-500" />;
    }
  };

  return (
    <div className="relative" ref={menuRef}>
      {/* Navbar Bell Button */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition border border-white/20 shadow-sm"
        title="Notifications"
        aria-label="Open notifications"
      >
        <Bell className="w-4 h-4 text-gold-300" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-extrabold text-white shadow ring-2 ring-[#600516]">
            {unreadCount}
          </span>
        )}
      </button>

      {/* Notification Dropdown Menu */}
      {isOpen && (
        <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:top-auto sm:absolute sm:right-0 sm:mt-2 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-2xl z-50 overflow-hidden animate-fade-in text-slate-800">
          {/* Header */}
          <div className="bg-gradient-to-r from-burgundy-900 to-burgundy-950 p-4 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gold-400/20 text-gold-300">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-white leading-tight">Notifications</h4>
                <p className="text-[10px] text-white/70">
                  {unreadCount} unread alert{unreadCount !== 1 ? 's' : ''}
                </p>
              </div>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="flex items-center gap-1 text-[11px] font-semibold text-gold-300 hover:text-gold-200 hover:underline"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          {/* Quick Filter Tabs */}
          <div className="flex flex-wrap items-center border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-semibold gap-1.5">
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                activeFilter === 'all'
                  ? 'bg-burgundy-900 text-white font-bold shadow-sm'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              All ({allNotifications.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter('unread')}
              className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                activeFilter === 'unread'
                  ? 'bg-burgundy-900 text-white font-bold shadow-sm'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              Unread ({unreadCount})
            </button>
            <button
              type="button"
              onClick={() => setActiveFilter('reminders')}
              className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                activeFilter === 'reminders'
                  ? 'bg-burgundy-900 text-white font-bold shadow-sm'
                  : 'text-slate-600 hover:bg-slate-200/60'
              }`}
            >
              Due Reminders
            </button>
          </div>

          {/* Notification List */}
          <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
            {filteredNotifications.length === 0 ? (
              <div className="py-10 text-center px-4">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-2">
                  <CheckCircle className="w-5 h-5 text-emerald-500" />
                </div>
                <p className="text-xs font-bold text-slate-700">All caught up!</p>
                <p className="text-[11px] text-slate-400 mt-0.5">No pending notifications at this time.</p>
              </div>
            ) : (
              filteredNotifications.map(item => {
                const isRead = isItemRead(item);
                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      markAsRead(item.id);
                      setIsOpen(false);
                      if (item.link) {
                        const targetLink = getNotificationNavLink(item, currentUser);
                        const navState = getNotificationNavState(item);
                        navigate(targetLink, navState ? { state: navState } : undefined);
                      }
                    }}
                    className={`p-3 transition cursor-pointer flex items-start gap-3 hover:bg-[#FAF6EF]/60 ${
                      !isRead ? 'bg-burgundy-50/30' : 'bg-white opacity-85'
                    }`}
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 border border-slate-200">
                      {getItemIcon(item.type)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-burgundy-900 bg-burgundy-50 px-1.5 py-0.5 rounded border border-burgundy-200">
                          {item.category}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium shrink-0 whitespace-nowrap">
                          {item.time}
                        </span>
                      </div>

                      <h5 className={`text-xs mt-1 truncate ${!isRead ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                        {item.title}
                      </h5>

                      <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                        {item.message}
                      </p>
                    </div>

                    {!isRead && (
                      <span className="mt-2 h-2 w-2 rounded-full bg-rose-500 shrink-0" title="Unread" />
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="p-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                navigate('/notifications');
              }}
              className="font-bold text-burgundy-900 hover:text-burgundy-700 flex items-center gap-1 text-[11px]"
            >
              <span>View All Notifications Page</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <div className="flex items-center gap-3">
              {allNotifications.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowClearConfirmModal(true)}
                  className="text-[11px] text-rose-600 hover:text-rose-700 font-bold cursor-pointer"
                >
                  Clear All
                </button>
              )}
             
            </div>
          </div>
        </div>
      )}
      {showClearConfirmModal && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-rose-900 to-rose-800 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-rose-200" />
                <h3 className="text-sm font-bold text-white">Clear All Notifications</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(false)}
                className="p-1 rounded-lg hover:bg-white/15 transition text-white/80 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2.5">
              <p>
                Are you sure you want to clear all <span className="font-bold text-slate-900">{allNotifications.length}</span> notifications?
              </p>
              <p className="text-slate-500">This will remove them from your notification list.</p>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowClearConfirmModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const visibleIds = allNotifications.map(n => n.notifKey || n.id).filter(Boolean);
                  crm.clearAllNotifications?.(visibleIds);
                  setShowClearConfirmModal(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold text-xs shadow-sm transition cursor-pointer"
              >
                <span>Yes, Clear All</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
