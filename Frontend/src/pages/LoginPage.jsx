import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  User,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  AlertTriangle,
  X
} from 'lucide-react';

export const LoginPage = () => {
  const { login, showToast } = useAuth();
  const [employeeId, setEmployeeId] = useState(() => {
    try {
      if (localStorage.getItem('rajalakshmy_remember_me') !== 'true') return '';
      const saved = (localStorage.getItem('rajalakshmy_remembered_user') || '').trim();
      if (!saved || saved.includes('@') || /\s/.test(saved)) return '';
      return saved;
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      const saved = localStorage.getItem('rajalakshmy_remember_me');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [error, setError] = useState('');
  const [sessionAlert, setSessionAlert] = useState(() => {
    try {
      return sessionStorage.getItem('rajalakshmy_logout_reason') || '';
    } catch {
      return '';
    }
  });
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const syncLogoutReason = () => {
      try {
        const reason = sessionStorage.getItem('rajalakshmy_logout_reason') || '';
        if (reason) setSessionAlert(reason);
      } catch {}
    };
    syncLogoutReason();
    window.addEventListener('auth:session-expired', syncLogoutReason);
    return () => window.removeEventListener('auth:session-expired', syncLogoutReason);
  }, []);

  const dismissSessionAlert = () => {
    setSessionAlert('');
    try {
      sessionStorage.removeItem('rajalakshmy_logout_reason');
    } catch {}
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    const cleanEmployeeId = employeeId.trim();
    if (!cleanEmployeeId) {
      setError('Employee ID is required.');
      return;
    }
    if (cleanEmployeeId.includes('@') || /\s/.test(cleanEmployeeId) || !/^[A-Za-z][A-Za-z0-9_-]{1,29}$/.test(cleanEmployeeId)) {
      setError('Please enter a valid Employee ID (e.g. EMP001). Email and username login are not allowed.');
      return;
    }
    if (!password) {
      setError('Password is required.');
      return;
    }

    setLoading(true);
    try {
      const res = await login(cleanEmployeeId, password);
      if (res && res.success) {
        try {
          if (rememberMe) {
            localStorage.setItem('rajalakshmy_remember_me', 'true');
            localStorage.setItem('rajalakshmy_remembered_user', cleanEmployeeId);
          } else {
            localStorage.removeItem('rajalakshmy_remember_me');
            localStorage.removeItem('rajalakshmy_remembered_user');
          }
        } catch {}
        navigate('/dashboard');
      } else {
        setError(res?.message || 'Login failed. Please check Employee ID and password.');
      }
    } catch (err) {
      setError(err?.message || 'Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full relative flex flex-col items-center justify-center p-4 sm:p-6 overflow-hidden bg-gradient-to-br from-[#6A081A] via-[#520412] to-[#3A010A]">
      {/* Decorative Warm Ambient Glows */}
      <div className="absolute -top-32 -left-32 w-96 h-96 rounded-full bg-gold-400/10 blur-3xl pointer-events-none" />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 rounded-full bg-gold-500/10 blur-3xl pointer-events-none" />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] h-[700px] rounded-full bg-burgundy-800/20 blur-3xl pointer-events-none" />

      {/* Floating Interactive White Login Card */}
      <div className="relative z-20 w-full max-w-[420px]">
        <div className="rounded-2xl sm:rounded-[32px] bg-white shadow-[0_30px_70px_rgba(0,0,0,0.5)] border border-white/40 px-5 sm:px-8 pt-6 sm:pt-8 pb-0 overflow-hidden">
          {/* Logo & Branding */}
          <div className="text-center">
            <img
              src="./login-card-logo.png"
              alt="Rajalakshmy Associates"
              className="h-[88px] w-auto mx-auto object-contain select-none"
              onError={(e) => {
                if (!e.target.src.includes('/login-card-logo.png')) {
                  e.target.src = '/login-card-logo.png';
                }
              }}
            />
            <p className="text-[13px] font-semibold text-slate-500 text-center tracking-wide -mt-1 mb-6">
              Business Management System
            </p>
          </div>

          {/* Persistent Forced Session Termination Alert */}
          {sessionAlert && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 font-semibold flex items-start gap-2.5 shadow-sm"
            >
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed">{sessionAlert}</span>
              <button
                type="button"
                onClick={dismissSessionAlert}
                className="text-amber-700/70 hover:text-amber-900 p-0.5 shrink-0"
                title="Dismiss"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          {/* Login Form */}
          <form onSubmit={handleLogin} className="space-y-3.5">
            {/* Employee ID Input */}
            <div>
              <div className="relative">
                <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  required
                  placeholder="Employee ID"
                  value={employeeId}
                  onChange={(e) => {
                    setEmployeeId(e.target.value);
                    if (error) setError('');
                    if (sessionAlert) dismissSessionAlert();
                  }}
                  className="w-full text-xs rounded-2xl border border-slate-200 py-3.5 pl-11 pr-4 font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#5C0617] focus:ring-2 focus:ring-[#5C0617]/15 transition shadow-xs"
                />
              </div>
            </div>

            {/* Password Input */}
            <div>
              <div className="relative">
                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value.replace(/\s+/g, ''));
                    if (error) setError('');
                    if (sessionAlert) dismissSessionAlert();
                  }}
                  className="w-full text-xs rounded-2xl border border-slate-200 py-3.5 pl-11 pr-11 font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#5C0617] focus:ring-2 focus:ring-[#5C0617]/15 transition shadow-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me & Forgot Password */}
            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className="flex items-center gap-2 text-slate-600 font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setRememberMe(checked);
                    try {
                      if (!checked) {
                        localStorage.setItem('rajalakshmy_remember_me', 'false');
                        localStorage.removeItem('rajalakshmy_remembered_user');
                      } else {
                        localStorage.setItem('rajalakshmy_remember_me', 'true');
                      }
                    } catch {}
                  }}
                  className="w-3.5 h-3.5 rounded text-[#5C0617] focus:ring-[#5C0617] border-slate-300 accent-[#5C0617]"
                />
                <span>Remember me</span>
              </label>

             
            </div>

            {/* Login Button */}
            <button
              type="submit"
              disabled={loading}
              className={`w-full flex items-center justify-center gap-2 rounded-2xl bg-[#5C0617] hover:bg-[#480310] active:scale-[0.99] text-white py-3.5 text-xs font-bold shadow-lg transition duration-200 cursor-pointer mt-1 ${
                loading ? 'opacity-70 cursor-not-allowed' : ''
              }`}
            >
              <LogIn className="w-4 h-4" />
              <span>{loading ? 'Logging in...' : 'Login'}</span>
            </button>
          </form>

          {/* Bottom Heritage Skyline Illustration */}
          <div className="mt-5 -mx-8 overflow-hidden rounded-b-[32px] pointer-events-none select-none">
            <img
              src="./login-illustration.png"
              alt="Heritage Architecture"
              className="w-full h-auto object-cover object-bottom block"
              onError={(e) => {
                if (!e.target.src.includes('/login-illustration.png')) {
                  e.target.src = '/login-illustration.png';
                }
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
