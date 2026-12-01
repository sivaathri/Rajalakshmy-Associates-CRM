import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'

// Purge all cached business data from localStorage so all records come directly from MySQL database
try {
  const keysToPurge = [
    'rajalakshmy_customers_v1', 'rajalakshmy_customers_v2',
    'rajalakshmy_calls_v1', 'rajalakshmy_calls_v2',
    'rajalakshmy_activities_v1', 'rajalakshmy_activities_v2',
    'rajalakshmy_performance_v1', 'rajalakshmy_performance_v2',
    'rajalakshmy_resignations_v1', 'rajalakshmy_resignations_v2',
    'rajalakshmy_advances_v1', 'rajalakshmy_advances_v2',
    'rajalakshmy_attendance_v1', 'rajalakshmy_attendance_v2',
    'rajalakshmy_enquiries_v1', 'rajalakshmy_enquiries_v2',
    'rajalakshmy_leads_v1', 'rajalakshmy_leads_v2',
    'rajalakshmy_bank_logins_v1', 'rajalakshmy_bank_logins_v2',
    'rajalakshmy_leaves_v1', 'rajalakshmy_leaves_v2',
    'rajalakshmy_audit_trail_v1', 'rajalakshmy_audit_trail_v2',
    'rajalakshmy_regularizations_v1', 'rajalakshmy_regularizations_v2',
    'rajalakshmy_employees_v1', 'rajalakshmy_employees_v2',
    'rajalakshmy_auth_user', 'rajalakshmy_token'
  ];
  keysToPurge.forEach(k => localStorage.removeItem(k));
  // Also purge any legacy rajalakshmy_punched_* flags from localStorage or sessionStorage
  Object.keys(localStorage).forEach(k => {
    if (k.startsWith('rajalakshmy_punched_')) localStorage.removeItem(k);
  });
  Object.keys(sessionStorage).forEach(k => {
    if (k.startsWith('rajalakshmy_punched_')) sessionStorage.removeItem(k);
  });
} catch (e) {
  console.warn('LocalStorage cleanup:', e);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
