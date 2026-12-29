import React, { useState, useEffect, useRef } from 'react';
import { useCRM } from '../context/CRMContext';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { DocumentPreviewModal } from '../components/common/DocumentPreviewModal';
import { formatDate, formatMobileNumber, sanitizeMobileInput, isValidIndianMobile, hasAlphanumericChar, isStrongEnoughPassword, getISTDateISO } from '../utils/formatters';
import {
  User,
  CheckCircle,
  Camera,
  Trash2,
  Target,
  MapPin,
  Calendar,
  BadgeCheck,
  Edit3,
  X,
  Lock,
  Eye,
  EyeOff,
  FileText,
  Download
} from 'lucide-react';

// Resize uploaded profile image cleanly into high-quality base64 for binary DB storage
const resizeImageToDataUrl = (file, maxSize = 600) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL(file.type || 'image/jpeg', 0.90));
      };
      img.onerror = () => resolve(reader.result);
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

export const SettingsPage = () => {
  const { employees, updateEmployee } = useCRM();
  const { currentUser, updateCurrentUser, showToast } = useAuth();

  const fileInputRef = useRef(null);
  const empMatch = (employees || []).find(e => e.id === currentUser?.id);
  const cleanEmpMatch = empMatch
    ? Object.fromEntries(Object.entries(empMatch).filter(([, v]) => v !== undefined))
    : {};
  const liveEmployee = { ...(currentUser || {}), ...cleanEmpMatch };
  const [isEditing, setIsEditing] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState({});

  const clearFieldError = (field) => {
    setFormErrors(prev => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const buildFormFromEmployee = (emp = {}) => ({
    name: emp.name || '',
    avatar: emp.avatar || '',
    id: emp.id || '',
    role: emp.role || '',
    mobile: emp.mobile ? sanitizeMobileInput(emp.mobile) : '',
    dob: emp.dob || '',
    dateOfJoining: emp.dateOfJoining || emp.joiningDate || '',
    address: emp.address || emp.location || '',
    target: emp.target || '',
    password: ''
  });

  const [profileForm, setProfileForm] = useState(() => buildFormFromEmployee(liveEmployee));

  useEffect(() => {
    setProfileForm(buildFormFromEmployee(liveEmployee));
  }, [
    liveEmployee.id,
    liveEmployee.name,
    liveEmployee.avatar,
    liveEmployee.role,
    liveEmployee.mobile,
    liveEmployee.dob,
    liveEmployee.dateOfJoining,
    liveEmployee.joiningDate,
    liveEmployee.address,
    liveEmployee.location,
    liveEmployee.target,
    liveEmployee.password
  ]);

  useEffect(() => {
    setIsEditing(false);
    setShowPassword(false);
    setFormErrors({});
  }, [currentUser?.id]);

  // Load employee's own uploaded documents from DB
  const [myDocs, setMyDocs] = useState([]);
  const [loadingMyDocs, setLoadingMyDocs] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const loadDocs = async () => {
      if (!currentUser?.id) {
        setMyDocs([]);
        return;
      }
      setLoadingMyDocs(true);
      try {
        const res = await api.users.getDocuments(currentUser.id);
        if (active && res?.success && Array.isArray(res.data)) {
          setMyDocs(res.data);
        }
      } catch {
        if (active) setMyDocs([]);
      } finally {
        if (active) setLoadingMyDocs(false);
      }
    };
    loadDocs();
    return () => { active = false; };
  }, [currentUser?.id]);

  const handleClosePreview = () => {
    if (previewDoc?.objectUrl) URL.revokeObjectURL(previewDoc.objectUrl);
    setPreviewDoc(null);
  };

  const handleViewMyDoc = async (doc) => {
    if (!currentUser?.id || !doc?.id) return;
    setPreviewLoading(true);
    try {
      const { blob, contentType } = await api.users.fetchDocumentBlob(currentUser.id, doc.id);
      const objectUrl = URL.createObjectURL(blob);
      setPreviewDoc({
        id: doc.id,
        name: doc.docName || doc.fileName || 'Document',
        fileName: doc.fileName || doc.docName || 'document',
        mimeType: contentType || doc.mimeType || 'application/octet-stream',
        objectUrl,
        url: objectUrl,
        blob
      });
    } catch (err) {
      showToast(err?.message || 'Failed to load document preview', 'error');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadMyDoc = async (doc) => {
    if (!currentUser?.id || !doc?.id) return;
    try {
      const { blob } = await api.users.fetchDocumentBlob(currentUser.id, doc.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName || doc.docName || 'document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err?.message || 'Failed to download document', 'error');
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file (PNG, JPG, WEBP).', 'error');
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setProfileForm(prev => ({ ...prev, avatar: dataUrl }));
    } catch {
      showToast('Failed to read selected image', 'error');
    }
    e.target.value = '';
  };

  const handleSaveProfileSettings = async (e) => {
    e.preventDefault();
    const digits = sanitizeMobileInput(profileForm.mobile);
    const errors = {};

    const trimmedName = profileForm.name.trim();
    if (!trimmedName) {
      errors.name = 'Name is required';
    } else if (!/^[A-Za-z][A-Za-z\s.]*$/.test(trimmedName)) {
      errors.name = 'Please enter a valid alphabetic name (letters, spaces, and initials only)';
    }
    if (!digits) {
      errors.mobile = 'Mobile Number is required';
    } else if (!isValidIndianMobile(digits)) {
      errors.mobile = 'Please enter a valid 10-digit Indian Mobile Number (starting with 6-9)';
    } else {
      const dupEmp = (employees || []).find(
        emp => emp && emp.id !== currentUser?.id && sanitizeMobileInput(emp.mobile || '') === digits
      );
      if (dupEmp) {
        errors.mobile = `Mobile number is already registered to ${dupEmp.name || 'another user'} (${dupEmp.id})`;
      }
    }
    if (profileForm.dob && profileForm.dob > getISTDateISO()) {
      errors.dob = 'Date of Birth cannot be in the future';
    }
    const trimmedAddress = profileForm.address.trim();
    if (trimmedAddress && !hasAlphanumericChar(trimmedAddress)) {
      errors.address = 'Please enter a valid Address (must contain letters or numbers)';
    }
    const trimmedPassword = String(profileForm.password || '').trim();
    if (trimmedPassword) {
      if (/\s/.test(profileForm.password)) {
        errors.password = 'Password cannot contain spaces';
      } else if (!isStrongEnoughPassword(trimmedPassword)) {
        errors.password = 'Password must be at least 6 characters with at least 1 letter and 1 number';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      showToast(errors.name || errors.password || errors.mobile || errors.dob || errors.address || 'Please fill in all mandatory fields', 'error');
      return;
    }

    setFormErrors({});
    const formattedMobile = digits.length >= 10
      ? `+91 ${digits.slice(-10)}`
      : (liveEmployee.mobile || '');

    const updatedPayload = {
      name: profileForm.name.trim(),
      avatar: profileForm.avatar || '',
      mobile: formattedMobile,
      dob: profileForm.dob || '',
      address: profileForm.address.trim()
    };
    if (profileForm.password.trim()) {
      updatedPayload.password = profileForm.password.trim();
    }

    if (currentUser?.id) {
      setSaving(true);
      try {
        const saved = await updateEmployee(currentUser.id, updatedPayload);
        if (!saved) return;
        const { password: _omitPwd, ...safeUserUpdate } = updatedPayload;
        await updateCurrentUser(safeUserUpdate, { skipApiSync: true });
        setProfileForm(prev => ({ ...prev, password: '' }));
        setIsEditing(false);
        setShowPassword(false);
        showToast('Profile image & settings saved to database successfully', 'success');
      } catch (err) {
        showToast('Failed to save to database: ' + (err.message || 'Error'), 'error');
      } finally {
        setSaving(false);
      }
    }
  };

  const handleStartEdit = async () => {
    setIsEditing(true);
    setShowPassword(false);
    if (currentUser?.id) {
      try {
        const res = await api.users.getById(currentUser.id);
        if (res && res.success && res.data) {
          setProfileForm(buildFormFromEmployee({ ...liveEmployee, ...res.data }));
        }
      } catch {
        // Keep current form state if fetch fails
      }
    }
  };

  const handleCancelEdit = () => {
    setProfileForm(buildFormFromEmployee(liveEmployee));
    setIsEditing(false);
    setShowPassword(false);
    setFormErrors({});
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-burgundy-900 via-[#79091D] to-burgundy-950 p-4 sm:p-6 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl md:text-2xl font-extrabold text-white mt-1 font-corporate">
            Settings
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs bg-white/10 border border-white/20 rounded-xl px-3.5 py-2 self-start sm:self-auto">
          <BadgeCheck className="w-4 h-4 text-gold-300" />
          <span className="font-mono font-bold">{profileForm.id || currentUser?.id}</span>
          <span>•</span>
          <span className="font-semibold text-gold-200">{profileForm.role || currentUser?.role}</span>
        </div>
      </div>

      {/* User Profile & Settings Form (Visible to All Roles) */}
      <form
        onSubmit={handleSaveProfileSettings}
        noValidate
        className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm space-y-6"
      >
        {/* Profile Image Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-slate-100">
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-2 border-gold-300 bg-gradient-to-br from-burgundy-900 to-burgundy-950 text-gold-300 shadow-md overflow-hidden">
            {profileForm.avatar ? (
              <img
                src={profileForm.avatar}
                alt={profileForm.name || 'Profile Image'}
                className="h-full w-full object-cover"
              />
            ) : (
              <User className="w-10 h-10 text-gold-300" />
            )}
          </div>

          <div className="space-y-2 flex-1">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Profile Image</h3>
              <p className="text-xs text-slate-500">
                {isEditing
                  ? `Upload a photo for ${profileForm.name || 'your account'} (${profileForm.id || 'EMP'})`
                  : `${profileForm.name || 'Account'} (${profileForm.id || 'EMP'}) • Click Edit to update profile`}
              </p>
            </div>
            {isEditing && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 px-3.5 py-2 text-xs font-bold text-white shadow-sm transition"
                >
                  <Camera className="w-3.5 h-3.5 text-gold-300" />
                  <span>{profileForm.avatar ? 'Change Profile Image' : 'Upload Profile Image'}</span>
                </button>
                {profileForm.avatar && (
                  <button
                    type="button"
                    onClick={() => setProfileForm(prev => ({ ...prev, avatar: '' }))}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-semibold text-rose-700 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Profile Form Fields Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="settings-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="settings-name"
              type="text"
              required
              readOnly={!isEditing}
              disabled={!isEditing}
              placeholder="Enter full name"
              value={profileForm.name}
              onChange={(e) => {
                clearFieldError('name');
                const sanitized = e.target.value.replace(/[^A-Za-z\s.]/g, '');
                setProfileForm(prev => ({ ...prev, name: sanitized }));
              }}
              className={`w-full text-xs rounded-xl border py-2.5 px-3 focus:outline-none font-semibold text-slate-900 transition ${
                isEditing
                  ? formErrors.name
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 bg-white focus:border-burgundy-800'
                  : 'border-slate-200 bg-slate-50/90 text-slate-700 cursor-default'
              }`}
            />
            {isEditing && formErrors.name && (
              <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.name}</p>
            )}
          </div>

          <div>
            <label htmlFor="settings-emp-id" className="block text-xs font-semibold text-slate-700 mb-1">
              Emp ID
            </label>
            <input
              id="settings-emp-id"
              type="text"
              readOnly
              disabled
              value={profileForm.id}
              className="w-full text-xs rounded-xl border border-slate-200 py-2.5 px-3 bg-slate-100 text-slate-700 font-mono font-bold cursor-not-allowed"
            />
          </div>

          <div>
            <label htmlFor="settings-role" className="block text-xs font-semibold text-slate-700 mb-1">
              Role
            </label>
            <input
              id="settings-role"
              type="text"
              readOnly
              disabled
              value={profileForm.role}
              className="w-full text-xs rounded-xl border border-slate-200 py-2.5 px-3 bg-slate-100 text-slate-700 font-semibold cursor-not-allowed"
            />
          </div>

          <div>
            <label htmlFor="settings-mobile" className="block text-xs font-semibold text-slate-700 mb-1">
              Mobile Number <span className="text-rose-500">*</span>
            </label>
            <input
              id="settings-mobile"
              type="tel"
              inputMode="numeric"
              required
              readOnly={!isEditing}
              disabled={!isEditing}
              placeholder="9876543210"
              value={profileForm.mobile}
              onChange={(e) => {
                clearFieldError('mobile');
                setProfileForm(prev => ({ ...prev, mobile: sanitizeMobileInput(e.target.value) }));
              }}
              className={`w-full text-xs rounded-xl border py-2.5 px-3 focus:outline-none font-mono font-semibold text-slate-900 transition ${
                isEditing
                  ? formErrors.mobile
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 bg-white focus:border-burgundy-800'
                  : 'border-slate-200 bg-slate-50/90 text-slate-700 cursor-default'
              }`}
            />
            {isEditing && formErrors.mobile && (
              <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.mobile}</p>
            )}
          </div>

          <div>
            <label htmlFor="settings-dob" className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span>Date of Birth (DOB)</span>
            </label>
            <input
              id="settings-dob"
              type="date"
              max={getISTDateISO()}
              readOnly={!isEditing}
              disabled={!isEditing}
              value={profileForm.dob}
              onChange={(e) => {
                clearFieldError('dob');
                setProfileForm(prev => ({ ...prev, dob: e.target.value }));
              }}
              className={`w-full text-xs rounded-xl border py-2.5 px-3 focus:outline-none text-slate-900 transition ${isEditing
                  ? formErrors.dob
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 bg-white focus:border-burgundy-800'
                  : 'border-slate-200 bg-slate-50/90 text-slate-700 cursor-default'
                }`}
            />
            {isEditing && formErrors.dob && (
              <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.dob}</p>
            )}
          </div>

          <div>
            <label htmlFor="settings-doj" className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-slate-500" />
              <span>Date of Joining</span>
            </label>
            <input
              id="settings-doj"
              type="date"
              readOnly
              disabled
              value={profileForm.dateOfJoining}
              className="w-full text-xs rounded-xl border border-slate-200 py-2.5 px-3 bg-slate-100 text-slate-700 cursor-not-allowed"
            />
          </div>

          <div>
            <label htmlFor="settings-target" className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
              <Target className="w-3.5 h-3.5 text-burgundy-700" />
              <span>Target</span>
            </label>
            <input
              id="settings-target"
              type="text"
              readOnly
              disabled
              placeholder="Assigned by Admin"
              value={profileForm.target}
              className="w-full text-xs rounded-xl border border-slate-200 py-2.5 px-3 bg-slate-100 text-slate-700 font-semibold cursor-not-allowed"
            />
          </div>

          <div>
            <label htmlFor="settings-password" className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>Password</span>
            </label>
            <div className="relative">
              <input
                id="settings-password"
                type={showPassword ? 'text' : 'password'}
                readOnly={!isEditing}
                disabled={!isEditing}
                placeholder={isEditing ? 'Enter new password (leave blank to keep)' : '••••••••'}
                value={profileForm.password}
                onChange={(e) => {
                  clearFieldError('password');
                  setProfileForm(prev => ({ ...prev, password: e.target.value.replace(/\s+/g, '') }));
                }}
                className={`w-full text-xs rounded-xl border py-2.5 pl-3 pr-9 focus:outline-none font-mono text-slate-900 transition ${
                  isEditing
                    ? formErrors.password
                      ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                      : 'border-slate-300 bg-white focus:border-burgundy-800'
                    : 'border-slate-200 bg-slate-50/90 text-slate-700 cursor-default'
                }`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(prev => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-0.5"
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {isEditing && formErrors.password && (
              <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.password}</p>
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <label htmlFor="settings-address" className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-slate-500" />
              <span>Address</span>
            </label>
            <textarea
              id="settings-address"
              rows={2}
              readOnly={!isEditing}
              disabled={!isEditing}
              placeholder={isEditing ? 'Enter residential or branch address' : 'Not set'}
              value={profileForm.address}
              onChange={(e) => {
                clearFieldError('address');
                setProfileForm(prev => ({ ...prev, address: e.target.value }));
              }}
              className={`w-full text-xs rounded-xl border p-3 focus:outline-none text-slate-900 transition ${isEditing
                  ? formErrors.address
                    ? 'border-rose-500 ring-1 ring-rose-500 bg-rose-50/40 focus:border-rose-500'
                    : 'border-slate-300 bg-white focus:border-burgundy-800'
                  : 'border-slate-200 bg-slate-50/90 text-slate-700 cursor-default'
                }`}
            />
            {isEditing && formErrors.address && (
              <p className="text-[11px] font-medium text-rose-600 mt-1">{formErrors.address}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
          {!isEditing ? (
            <button
              type="button"
              onClick={handleStartEdit}
              className="inline-flex items-center gap-2 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 px-6 py-2.5 text-xs font-bold text-white shadow-md transition"
            >
              <Edit3 className="w-4 h-4 text-gold-300" />
              <span>Edit</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCancelEdit}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-5 py-2.5 text-xs font-bold text-slate-700 transition"
              >
                <X className="w-4 h-4" />
                <span>Cancel</span>
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`inline-flex items-center gap-2 rounded-xl bg-burgundy-900 hover:bg-burgundy-800 px-6 py-2.5 text-xs font-bold text-white shadow-md transition ${saving ? 'opacity-70 cursor-not-allowed' : ''
                  }`}
              >
                <CheckCircle className="w-4 h-4 text-gold-300" />
                <span>{saving ? 'Saving...' : 'Save Profile Settings'}</span>
              </button>
            </>
          )}
        </div>
      </form>

      {/* Employee Documents Card (Read-Only for Self) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-burgundy-50 text-burgundy-900 border border-burgundy-200">
              <FileText className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-900 font-corporate">
                My Documents ({myDocs.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Documents uploaded to your employee profile by Admin
              </p>
            </div>
          </div>
        </div>

        {loadingMyDocs ? (
          <div className="py-6 text-center text-xs text-slate-500">Loading your documents...</div>
        ) : myDocs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400 italic">
            No documents have been uploaded to your profile yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
            {myDocs.map((doc) => (
              <div key={doc.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{doc.docName || doc.fileName}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {doc.fileName} • {doc.size || '—'} • {doc.uploadDate ? formatDate(doc.uploadDate) : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleViewMyDoc(doc)}
                    className="inline-flex items-center gap-1 rounded-lg border border-burgundy-200 bg-burgundy-50 hover:bg-burgundy-100 px-2.5 py-1.5 text-[11px] font-bold text-burgundy-900 transition cursor-pointer"
                    title="View Document"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadMyDoc(doc)}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 transition cursor-pointer"
                    title="Download Document"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <DocumentPreviewModal
        previewDoc={previewDoc}
        loading={previewLoading}
        onClose={handleClosePreview}
        onDownload={() => previewDoc && handleDownloadMyDoc(previewDoc)}
      />
    </div>
  );
};
