import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { formatMobileNumber } from '../utils/formatters';
import { api } from '../services/api';
import { initSocketClient, joinUserRoom, joinRoleRoom } from '../services/socket';

const AuthContext = createContext();

const STORAGE_KEY_AUTH = 'rajalakshmy_auth_user';

const normalizeUserContact = (user) => {
  if (!user || typeof user !== 'object') return user;
  return user.mobile ? { ...user, mobile: formatMobileNumber(user.mobile) } : user;
};

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      // Use sessionStorage so closing the browser clears the session & token, while refreshing keeps it active
      const token = sessionStorage.getItem('rajalakshmy_token');
      const saved = sessionStorage.getItem(STORAGE_KEY_AUTH);
      if (token && saved) {
        return normalizeUserContact(JSON.parse(saved));
      }
    } catch (e) {
      console.error("Error loading user from sessionStorage:", e);
    }
    // Default to null so user arrives on Login screen if browser was closed or logged out
    return null;
  });

  const [showFollowUpModal, setShowFollowUpModal] = useState(false);
  const [loginSessionNonce, setLoginSessionNonce] = useState(0);
  const [showLogoutConfirmModal, setShowLogoutConfirmModal] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);
  const toastTimerRef = useRef(null);

  const confirmAndLogout = () => {
    setShowLogoutConfirmModal(true);
  };

  useEffect(() => {
    // Always remove persistent auth keys from localStorage so tokens never outlive browser close
    try {
      localStorage.removeItem(STORAGE_KEY_AUTH);
      localStorage.removeItem('rajalakshmy_token');
    } catch (e) {}

    if (currentUser) {
      try {
        sessionStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(currentUser));
      } catch (e) {}
      initSocketClient(currentUser);
      joinUserRoom(currentUser.id);
      joinRoleRoom(currentUser.role);
    } else {
      try {
        sessionStorage.removeItem(STORAGE_KEY_AUTH);
        sessionStorage.removeItem('rajalakshmy_token');
      } catch (e) {}
    }
  }, [currentUser]);

  // Clean up legacy local employee cache & verify ONLY the logged-in user on page refresh
  useEffect(() => {
    try {
      localStorage.removeItem('rajalakshmy_employees_v1');
      localStorage.removeItem('rajalakshmy_employees_v2');
      localStorage.removeItem(STORAGE_KEY_AUTH);
      localStorage.removeItem('rajalakshmy_token');
    } catch (e) {}

    const handleSessionExpired = (ev) => {
      const reason = ev?.detail || 'Session expired. Please log in again.';
      try {
        sessionStorage.removeItem(STORAGE_KEY_AUTH);
        sessionStorage.removeItem('rajalakshmy_token');
        sessionStorage.setItem('rajalakshmy_logout_reason', reason);
      } catch (e) {}
      setCurrentUser(null);
      setShowFollowUpModal(false);
      showToast(reason, 'error');
    };
    window.addEventListener('auth:session-expired', handleSessionExpired);

    const token = sessionStorage.getItem('rajalakshmy_token');
    if (token && currentUser?.id) {
      api.auth.getCurrentUser(currentUser.id)
        .then(res => {
          if (res && res.success && res.user) {
            if (res.token) {
              sessionStorage.setItem('rajalakshmy_token', res.token);
            }
            const verified = normalizeUserContact(res.user);
            sessionStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(verified));
            setCurrentUser(prev => {
              if (prev && prev.id === verified.id && prev.role === verified.role && prev.name === verified.name && prev.status === verified.status) {
                return prev;
              }
              return verified;
            });
          }
        })
        .catch(err => {
          const msg = String(err?.message || '').toLowerCase();
          if (msg.includes('inactive') || msg.includes('another') || msg.includes('not found') || msg.includes('expired') || msg.includes('invalid') || msg.includes('authenticated')) {
            sessionStorage.removeItem(STORAGE_KEY_AUTH);
            sessionStorage.removeItem('rajalakshmy_token');
            if (err?.message) {
              sessionStorage.setItem('rajalakshmy_logout_reason', err.message);
            }
            setCurrentUser(null);
          }
        });
    } else if (currentUser && !token) {
      sessionStorage.removeItem(STORAGE_KEY_AUTH);
      setCurrentUser(null);
    }

    return () => {
      window.removeEventListener('auth:session-expired', handleSessionExpired);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback((message, type = 'success') => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage({ message, type, id: Date.now() });
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
    }, 4000);
  }, []);

  const login = async (employeeId, password) => {
    // Backend API login (generates a brand-new JWT token and invalidates any previous token)
    try {
      const res = await api.auth.login(employeeId, password);
      if (res.success && res.user) {
        if (res.token) {
          sessionStorage.setItem('rajalakshmy_token', res.token);
          localStorage.removeItem('rajalakshmy_token');
        }
        sessionStorage.removeItem('rajalakshmy_logout_reason');
        const employee = normalizeUserContact(res.user);
        sessionStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(employee));
        localStorage.removeItem(STORAGE_KEY_AUTH);
        setCurrentUser(employee);
        setLoginSessionNonce(n => n + 1);
        if (['RM', 'Sales Manager', 'Ops'].includes(employee.role)) {
          setShowFollowUpModal(true);
        }
        showToast(`Welcome back, ${employee.name} (${employee.role})`, 'success');
        return { success: true, user: employee };
      }
      return {
        success: false,
        message: res?.message || 'Invalid Employee ID or credentials.'
      };
    } catch (apiErr) {
      return {
        success: false,
        message: apiErr?.message || 'Invalid credentials or server unavailable.'
      };
    }
  };

  const loginAsRole = () => null;

  const switchUser = async (userObj) => {
    if (userObj) {
      const normalized = normalizeUserContact(userObj);
      setCurrentUser(normalized);
      setLoginSessionNonce(n => n + 1);
      try {
        const res = await api.auth.login(normalized.id, normalized.password || '');
        if (res && res.token) {
          sessionStorage.setItem('rajalakshmy_token', res.token);
        }
      } catch (e) {}
      if (['RM', 'Sales Manager', 'Ops'].includes(normalized.role)) {
        setShowFollowUpModal(true);
      }
      showToast(`Switched session to ${normalized.name} (${normalized.id} • ${normalized.role})`, 'info');
    }
  };

  const updateCurrentUser = async (updatedFields, { skipApiSync = false } = {}) => {
    if (!updatedFields || typeof updatedFields !== 'object') return;
    const normalized = normalizeUserContact(updatedFields);
    setCurrentUser(prev => {
      if (!prev) return prev;
      const updated = { ...prev, ...normalized };
      try {
        sessionStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed saving user to storage:', e);
      }
      return updated;
    });

    if (!skipApiSync && currentUser?.id) {
      await api.users.update(currentUser.id, updatedFields);
    }
  };

  const logout = () => {
    // Invalidate current token on backend so it expires immediately
    api.auth.logout().catch(() => {});
    try {
      localStorage.removeItem('rajalakshmy_token');
      localStorage.removeItem(STORAGE_KEY_AUTH);
      sessionStorage.clear();
    } catch (e) {}
    setCurrentUser(null);
    setShowFollowUpModal(false);
    showToast('Logged out successfully', 'info');
  };

  // Role permissions map
  const canAccessRoute = (route) => {
    if (!currentUser) return false;
    const role = currentUser.role;

    if (role === 'Admin') {
      const blockedForAdmin = [
        'telecalling',
        'assigned-leads',
        'login',
        'logins',
        'bank-logins',
        'daily-activities',
        'attendance',
        'advance'
      ];
      if (blockedForAdmin.includes(route)) return false;
      return true;
    }

    const roleLower = String(role || '').toLowerCase();
    const isOps = roleLower === 'ops' || roleLower === 'operations';

    switch (route) {
      case 'dashboard':
      case 'notifications':
      case 'statement':
      case 'attendance':
        return true;
      case 'assigned-leads':
        return !isOps;
      case 'login':
      case 'logins':
      case 'bank-logins':
        return true;
      case 'resignation':
        return ['Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'].includes(role);
      case 'advance-requests':
      case 'approve-leaves':
        return ['Admin', 'Manager'].includes(role);
      case 'advance':
        return ['Admin', 'Manager', 'Ops', 'RM', 'Sales Manager'].includes(role);
      case 'performance':
        return ['Admin', 'Ops'].includes(role) || isOps;
      case 'customers':
        return ['Admin', 'Manager', 'Ops'].includes(role);
      case 'database':
        return ['Admin', 'Manager', 'Ops', 'RM'].includes(role);
      case 'telecalling':
        return ['Admin', 'Manager', 'RM'].includes(role);
      case 'ok-field-visits':
        return ['Admin', 'Ops'].includes(role) || isOps;
      case 'daily-activities':
        return ['Admin', 'Manager', 'Sales Manager'].includes(role);
      case 'settings':
        return true;
      case 'users':
      case 'user-management':
        return ['Admin', 'Manager', 'Ops'].includes(role);
      default:
        return true;
    }
  };

  // Check if current user is an Admin or Ops role (strictly authorized for edit and delete features)
  const canEditOrDelete = Boolean(
    currentUser &&
    ['admin', 'ops', 'operations'].includes(String(currentUser.role || '').toLowerCase())
  );

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        login,
        loginAsRole,
        switchUser,
        updateCurrentUser,
        logout,
        confirmAndLogout,
        showLogoutConfirmModal,
        setShowLogoutConfirmModal,
        canAccessRoute,
        canEditOrDelete,
        showFollowUpModal,
        setShowFollowUpModal,
        loginSessionNonce,
        toastMessage,
        showToast
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const isOpsOrAdmin = (user) => {
  if (!user) return false;
  const role = String(user.role || '').toLowerCase();
  return role === 'admin' || role === 'ops' || role === 'operations';
};

export const useAuth = () => useContext(AuthContext);
