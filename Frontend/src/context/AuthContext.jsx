import React, { createContext, useContext, useState, useEffect } from 'react';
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
      const saved = localStorage.getItem(STORAGE_KEY_AUTH);
      if (saved) {
        return normalizeUserContact(JSON.parse(saved));
      }
    } catch (e) {
      console.error("Error loading user from localStorage:", e);
    }
    // Default to null so user arrives on Login screen if logged out
    return null;
  });

  const [showFollowUpModal, setShowFollowUpModal] = useState(false);
  const [loginSessionNonce, setLoginSessionNonce] = useState(0);
  const [showLogoutConfirmModal, setShowLogoutConfirmModal] = useState(false);
  const [toastMessage, setToastMessage] = useState(null);

  const confirmAndLogout = () => {
    setShowLogoutConfirmModal(true);
  };

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(currentUser));
      initSocketClient(currentUser);
      joinUserRoom(currentUser.id);
      joinRoleRoom(currentUser.role);

      // Ensure valid JWT token is stored for currentUser
      if (!localStorage.getItem('rajalakshmy_token')) {
        api.auth.getCurrentUser(currentUser.id).then(res => {
          if (res && res.token) {
            localStorage.setItem('rajalakshmy_token', res.token);
          }
        }).catch(() => {});
      }
    } else {
      localStorage.removeItem(STORAGE_KEY_AUTH);
      localStorage.removeItem('rajalakshmy_token');
    }
  }, [currentUser]);

  // Clean up legacy local employee cache & verify ONLY the logged-in user on page refresh
  useEffect(() => {
    try {
      localStorage.removeItem('rajalakshmy_employees_v1');
      localStorage.removeItem('rajalakshmy_employees_v2');
    } catch (e) {}

    if (currentUser?.id) {
      api.auth.getCurrentUser(currentUser.id)
        .then(res => {
          if (res && res.success && res.user) {
            if (res.token) {
              localStorage.setItem('rajalakshmy_token', res.token);
            }
            const verified = normalizeUserContact(res.user);
            localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(verified));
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
          if (msg.includes('inactive') || msg.includes('not found') || msg.includes('expired') || msg.includes('invalid')) {
            localStorage.removeItem(STORAGE_KEY_AUTH);
            localStorage.removeItem('rajalakshmy_token');
            setCurrentUser(null);
          }
        });
    }
  }, []);

  const showToast = (message, type = 'success') => {
    setToastMessage({ message, type, id: Date.now() });
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  const getStoredEmployees = () => [];

  const login = async (employeeId, password) => {
    // 1. Try backend API login
    try {
      const res = await api.auth.login(employeeId, password);
      if (res.success && res.user) {
        if (res.token) {
          localStorage.setItem('rajalakshmy_token', res.token);
        }
        const employee = normalizeUserContact(res.user);
        setCurrentUser(employee);
        setLoginSessionNonce(n => n + 1);
        if (['RM', 'Sales Manager', 'Ops'].includes(employee.role)) {
          setShowFollowUpModal(true);
        }
        showToast(`Welcome back, ${employee.name} (${employee.role})`, 'success');
        return { success: true, user: employee };
      }
    } catch (apiErr) {
      console.warn('Backend login attempt:', apiErr.message);
    }

    // 2. Fallback to local stored employees if offline
    const allEmployees = getStoredEmployees();
    const q = (employeeId || '').trim().toLowerCase();
    const employee = allEmployees.find(
      emp =>
        emp.id?.toLowerCase() === q ||
        emp.email?.toLowerCase() === q ||
        emp.name?.toLowerCase() === q
    );

    if (employee) {
      if (employee.status === 'Inactive') {
        return {
          success: false,
          message: `User account ${employee.id} (${employee.name}) is Inactive. Please contact Admin.`
        };
      }
      const expectedPassword = employee.password || 'admin123';
      if (password !== undefined && password !== '' && password !== expectedPassword) {
        return {
          success: false,
          message: 'Incorrect password. Please check your password and try again.'
        };
      }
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
      message: 'Invalid Employee ID or credentials. Please check and try again.'
    };
  };

  const loginAsRole = (roleName) => {
    const allEmployees = getStoredEmployees();
    const employee = allEmployees.find(
      emp => emp.role.toLowerCase() === roleName.toLowerCase() && emp.status !== 'Inactive'
    );
    if (employee) {
      setCurrentUser(employee);
      setLoginSessionNonce(n => n + 1);
      if (['RM', 'Sales Manager', 'Ops'].includes(employee.role)) {
        setShowFollowUpModal(true);
      }
      showToast(`Switched view to ${employee.name} (${employee.role})`, 'info');
      return employee;
    }
    return null;
  };

  const switchUser = async (userObj) => {
    if (userObj) {
      const normalized = normalizeUserContact(userObj);
      setCurrentUser(normalized);
      setLoginSessionNonce(n => n + 1);
      try {
        const res = await api.auth.login(normalized.id, normalized.password || 'password123');
        if (res && res.token) {
          localStorage.setItem('rajalakshmy_token', res.token);
        }
      } catch (e) {}
      if (['RM', 'Sales Manager', 'Ops'].includes(normalized.role)) {
        setShowFollowUpModal(true);
      }
      showToast(`Switched session to ${normalized.name} (${normalized.id} • ${normalized.role})`, 'info');
    }
  };

  const updateCurrentUser = async (updatedFields) => {
    if (!updatedFields || typeof updatedFields !== 'object') return;
    const normalized = normalizeUserContact(updatedFields);
    setCurrentUser(prev => {
      if (!prev) return prev;
      const updated = { ...prev, ...normalized };
      try {
        localStorage.setItem(STORAGE_KEY_AUTH, JSON.stringify(updated));
      } catch (e) {
        console.warn('Failed saving user to storage:', e);
      }
      return updated;
    });

    if (currentUser?.id) {
      try {
        await api.users.update(currentUser.id, updatedFields);
      } catch (err) {
        console.warn('[AuthContext] Sync user to backend:', err.message);
      }
    }
  };

  const logout = () => {
    localStorage.removeItem('rajalakshmy_token');
    try {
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
        'resignation',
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
        return ['Admin', 'Manager', 'Ops', 'RM', 'Sales Manager', 'Sales Executive'].includes(role);
      case 'performance':
        return ['Admin', 'Manager', 'RM', 'Sales Manager', 'Sales Executive'].includes(role);
      case 'customers':
        return ['Admin', 'Manager', 'Ops'].includes(role);
      case 'database':
        return ['Admin', 'Manager', 'Ops', 'RM'].includes(role);
      case 'telecalling':
        return ['Admin', 'Manager', 'RM'].includes(role);
      case 'daily-activities':
        return ['Admin', 'Manager', 'Sales Manager', 'Sales Executive'].includes(role);
      case 'reports':
        return ['Admin', 'Manager', 'Ops', 'Sales Manager', 'RM'].includes(role);
      case 'settingss':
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
