/**
 * app.js — Shared utilities for Hotel Clinic Booking System
 * Replace TODO comments throughout HTML files with these helpers.
 */

const API_BASE = '/api'; // change to your backend URL

/* ── Auth helpers ── */
function getToken()         { return localStorage.getItem('hcb_token'); }
function setToken(t)        { localStorage.setItem('hcb_token', t); }
function clearToken()       { localStorage.removeItem('hcb_token'); }
function isLoggedIn()       { return !!getToken(); }
function logout()           { clearToken(); window.location.href = 'index.html'; }
function adminLogout()      { clearToken(); window.location.href = 'admin-login.html'; }

/* ── API wrapper ── */
async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  if (res.status === 401) { clearToken(); window.location.href = 'index.html'; return; }
  return res.json();
}

/* ── NHIS format validator ── */
function validateNHIS(val) { return /^GH-\d{3}-\d{6}$/.test(val.trim()); }

/* ── Phone validator (E.164) ── */
function validatePhone(val) { return /^\+?[0-9]{10,13}$/.test(val.trim()); }

/* ── Service Worker registration (queue page caching) ── */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .catch(err => console.warn('SW registration failed:', err));
  });
}

/* ── Offline / online detection ── */
function setupOfflineBanner(bannerId = 'offline-banner') {
  const banner = document.getElementById(bannerId);
  if (!banner) return;
  const check = () => banner.classList.toggle('show', !navigator.onLine);
  window.addEventListener('offline', check);
  window.addEventListener('online',  check);
  check();
}
