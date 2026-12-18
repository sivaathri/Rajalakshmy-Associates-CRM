const getApiBaseUrl = () => {
  const envUrl = import.meta.env.VITE_API_BASE_URL;
  if (envUrl !== undefined && envUrl !== '') return envUrl;
  return '/api';
};

const API_BASE_URL = getApiBaseUrl();

const withQuery = (path, params) => {
  if (!params || typeof params !== 'object') return path;
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  });
  const qs = sp.toString();
  return qs ? `${path}?${qs}` : path;
};

async function request(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  let token = null;
  try {
    token = sessionStorage.getItem('rajalakshmy_token');
  } catch (e) {}

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  try {
    const res = await fetch(url, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && !endpoint.startsWith('/auth/login') && !endpoint.startsWith('/auth/logout')) {
        const reason = data.message || 'Session expired. Please log in again.';
        try {
          sessionStorage.removeItem('rajalakshmy_token');
          sessionStorage.removeItem('rajalakshmy_auth_user');
          localStorage.removeItem('rajalakshmy_token');
          localStorage.removeItem('rajalakshmy_auth_user');
          sessionStorage.setItem('rajalakshmy_logout_reason', reason);
          window.dispatchEvent(new CustomEvent('auth:session-expired', { detail: reason }));
        } catch (e) {}
      }
      const err = new Error(data.message || `Request failed with status ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (err) {
    console.warn(`[API] Error on ${options.method || 'GET'} ${endpoint}:`, err.message);
    throw err;
  }
}

export const api = {
  // Init endpoint (fast single-roundtrip hydration)
  init: {
    getInitialState: () => request('/init')
  },

  // Auth
  auth: {
    login: (employeeId, password) => request('/auth/login', { method: 'POST', body: JSON.stringify({ employeeId, password }) }),
    logout: () => request('/auth/logout', { method: 'POST' }),
    getCurrentUser: (id) => request(`/auth/me?id=${encodeURIComponent(id || '')}`)
  },

  // Customers
  customers: {
    getAll: (params) => request(withQuery('/customers', params)),
    getById: (id) => request(`/customers/${id}`),
    getNextId: () => request('/customers/next-id'),
    checkMobile: (mobile, signal) => request(`/customers/check-mobile/${encodeURIComponent(mobile)}`, signal ? { signal } : {}),
    lookupMobile: (mobile, signal) => request(`/customers/lookup/${encodeURIComponent(mobile)}`, signal ? { signal } : {}),
    create: (data) => request('/customers', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/customers/${id}`, { method: 'DELETE' }),
    addDocument: (id, doc) => {
      if (typeof FormData !== 'undefined' && doc instanceof FormData) {
        return request(`/customers/${id}/documents`, { method: 'POST', body: doc });
      }
      if (doc && typeof File !== 'undefined' && (doc.file instanceof File || doc.file instanceof Blob)) {
        const fd = new FormData();
        fd.append('file', doc.file, doc.name || doc.file.name || 'document');
        if (doc.category) fd.append('category', doc.category);
        if (doc.name) fd.append('name', doc.name);
        if (doc.docTitle) fd.append('docTitle', doc.docTitle);
        if (doc.size) fd.append('size', doc.size);
        if (doc.uploadDate) fd.append('uploadDate', doc.uploadDate);
        if (doc.databaseId) fd.append('databaseId', doc.databaseId);
        return request(`/customers/${id}/documents`, { method: 'POST', body: fd });
      }
      return request(`/customers/${id}/documents`, { method: 'POST', body: JSON.stringify(doc) });
    },
    fetchDocumentBlob: async (id, docId) => {
      const token = sessionStorage.getItem('rajalakshmy_token');
      const res = await fetch(
        `${API_BASE_URL}/customers/${encodeURIComponent(id)}/documents/${encodeURIComponent(docId)}/file`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || `Failed to fetch document (${res.status})`);
      }
      return {
        blob: await res.blob(),
        contentType: res.headers.get('content-type') || 'application/octet-stream'
      };
    },
    deleteDocument: (id, docId) => request(`/customers/${id}/documents/${docId}`, { method: 'DELETE' }),
    addService: (id, service) => request(`/customers/${id}/services`, { method: 'POST', body: JSON.stringify(service) }),
    updateService: (id, serviceId, service) => request(`/customers/${id}/services/${serviceId}`, { method: 'PUT', body: JSON.stringify(service) }),
    deleteService: (id, serviceId) => request(`/customers/${id}/services/${serviceId}`, { method: 'DELETE' })
  },

  // Partitioned Database Tables (New Database & Old Database)
  database: {
    getNew: (params) => request(withQuery('/database/new', params)),
    createNew: (data) => request('/database/new', { method: 'POST', body: JSON.stringify(data) }),
    getOld: (params) => request(withQuery('/database/old', params)),
    createOld: (data) => request('/database/old', { method: 'POST', body: JSON.stringify(data) })
  },

  // Bank Logins
  bankLogins: {
    getAll: (params) => request(withQuery('/bank-logins', params)),
    getById: (id) => request(`/bank-logins/${id}`),
    create: (data) => request('/bank-logins', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/bank-logins/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/bank-logins/${id}`, { method: 'DELETE' })
  },

  // Leads
  leads: {
    getAll: (params) => request(withQuery('/leads', params)),
    getById: (id) => request(`/leads/${id}`),
    create: (data) => request('/leads', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/leads/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/leads/${id}`, { method: 'DELETE' })
  },

  // Telecalling / Calls
  telecalling: {
    getAllCalls: (params) => request(withQuery('/telecalling/calls', params)),
    logCall: (data) => request('/telecalling/calls', { method: 'POST', body: JSON.stringify(data) })
  },

  // Daily Activities
  dailyActivities: {
    getAll: (params) => request(withQuery('/daily-activities', params)),
    create: (data) => request('/daily-activities', { method: 'POST', body: JSON.stringify(data) }),
    createBulk: (items) => request('/daily-activities/bulk', { method: 'POST', body: JSON.stringify({ items }) }),
    checkBulkDuplicates: (mobiles) => request('/daily-activities/check-bulk-duplicates', { method: 'POST', body: JSON.stringify({ mobiles }) })
  },

  // Attendance
  attendance: {
    getAll: (params) => request(withQuery('/attendance', params)),
    getByEmployee: (empId) => request(`/attendance/employee/${empId}`),
    punchIn: (data) => request('/attendance/punch-in', { method: 'POST', body: JSON.stringify(data) }),
    delete: (id) => request(`/attendance/${id}`, { method: 'DELETE' })
  },

  // Leaves
  leaves: {
    getAll: (params) => request(withQuery('/leaves', params)),
    apply: (data) => request('/leaves', { method: 'POST', body: JSON.stringify(data) }),
    updateStatus: (id, data) => request(`/leaves/${id}/status`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/leaves/${id}`, { method: 'DELETE' })
  },

  // Regularization
  regularizations: {
    getAll: (params) => request(withQuery('/regularizations', params)),
    request: (data) => request('/regularizations', { method: 'POST', body: JSON.stringify(data) }),
    updateStatus: (id, data) => request(`/regularizations/${id}/status`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/regularizations/${id}`, { method: 'DELETE' })
  },

  // Advance Amounts
  advances: {
    getAll: (params) => request(withQuery('/advances', params)),
    request: (data) => request('/advances', { method: 'POST', body: JSON.stringify(data) }),
    updateStatus: (id, data) => request(`/advances/${id}/status`, { method: 'PUT', body: JSON.stringify(data) }),
    recordPayout: (id, data) => request(`/advances/${id}/payout`, { method: 'PATCH', body: JSON.stringify(data) }),
    delete: (id) => request(`/advances/${id}`, { method: 'DELETE' })
  },

  // Resignations
  resignations: {
    getAll: (params) => request(withQuery('/resignations', params)),
    submit: (data) => request('/resignations', { method: 'POST', body: JSON.stringify(data) }),
    updateStatus: (id, data) => request(`/resignations/${id}/status`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/resignations/${id}`, { method: 'DELETE' })
  },

  // Performance Cases
  performance: {
    getAll: (params) => request(withQuery('/performance', params)),
    create: (data) => request('/performance', { method: 'POST', body: JSON.stringify(data) }),
    updateStatus: (id, data) => request(`/performance/${id}/status`, { method: 'PUT', body: JSON.stringify(data) }),
    delete: (id) => request(`/performance/${id}`, { method: 'DELETE' })
  },

  // Holidays
  holidays: {
    getAll: () => request('/holidays'),
    create: (data) => request('/holidays', { method: 'POST', body: JSON.stringify(data) }),
    delete: (id) => request(`/holidays/${id}`, { method: 'DELETE' })
  },

  // Notifications (DB-backed per user)
  notifications: {
    getAll: (params) => request(withQuery('/notifications', params)),
    markRead: (id) => request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
    markAllRead: () => request('/notifications/read-all', { method: 'PATCH' }),
    resetRead: () => request('/notifications/reset-read', { method: 'PATCH' }),
    clearAll: () => request('/notifications/clear-all', { method: 'PATCH' })
  },

  // Users
  users: {
    getAll: (params) => request(withQuery('/users', params)),
    getById: (id) => request(`/users/${id}`),
    create: (data) => request('/users', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateAvatar: (id, avatar) => request(`/users/${id}/avatar`, { method: 'PUT', body: JSON.stringify({ avatar }) }),
    getAvatarUrl: (id) => `${API_BASE_URL}/users/${encodeURIComponent(id)}/avatar`,
    getDocuments: (id) => request(`/users/${encodeURIComponent(id)}/documents`),
    uploadDocument: (id, { docName, file }) => {
      const fd = new FormData();
      fd.append('docName', docName);
      fd.append('file', file, file?.name || 'document');
      return request(`/users/${encodeURIComponent(id)}/documents`, { method: 'POST', body: fd });
    },
    fetchDocumentBlob: async (id, docId) => {
      const token = sessionStorage.getItem('rajalakshmy_token');
      const res = await fetch(
        `${API_BASE_URL}/users/${encodeURIComponent(id)}/documents/${encodeURIComponent(docId)}/file`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.message || `Failed to fetch document (${res.status})`);
      }
      return {
        blob: await res.blob(),
        contentType: res.headers.get('content-type') || 'application/octet-stream'
      };
    },
    deleteDocument: (id, docId) => request(`/users/${encodeURIComponent(id)}/documents/${encodeURIComponent(docId)}`, { method: 'DELETE' }),
    delete: (id) => request(`/users/${id}`, { method: 'DELETE' })
  }
};
