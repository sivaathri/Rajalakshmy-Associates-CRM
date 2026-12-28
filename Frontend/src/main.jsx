import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import { ErrorBoundary } from './components/common/ErrorBoundary.jsx'
import './index.css'

// Purge all cached CRM keys from localStorage so business/UI data never persists in localStorage
try {
  Object.keys(localStorage).forEach(k => {
    if (k.startsWith('rajalakshmy_')) {
      localStorage.removeItem(k);
    }
  });
  Object.keys(sessionStorage).forEach(k => {
    if (k.startsWith('rajalakshmy_punched_')) sessionStorage.removeItem(k);
  });
} catch (e) {
  console.warn('LocalStorage cleanup:', e);
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
)
