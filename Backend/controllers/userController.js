const userModel = require('../models/userModel');
const { emitScoped } = require('../socket/socketHandler');

const emitUserScoped = (eventName, userSafe) => {
  if (!userSafe || !userSafe.id) return;
  emitScoped({ roles: ['admin', 'manager'], userIds: [userSafe.id] }, eventName, userSafe);
  emitScoped(
    { roles: ['ops', 'operations', 'rm', 'sales manager'] },
    eventName,
    {
      id: userSafe.id,
      name: userSafe.name,
      role: userSafe.role,
      title: userSafe.title,
      department: userSafe.department,
      status: userSafe.status
    }
  );
};
const { parsePagination, paginateRows, matchesTextQuery } = require('../utils/pagination');

const clean10Mobile = (val) => String(val || '').replace(/\D/g, '').slice(-10);
const isValidEmployeeName = (val) => /^[A-Za-z][A-Za-z\s._-]*$/.test(String(val || '').trim());

const userController = {
  async getAll(req, res) {
    try {
      if (!req.user) {
        return res.status(401).json({ success: false, message: 'Authentication required' });
      }
      let users = await userModel.getAll();
      const roleLower = String(req.user.role || '').toLowerCase();
      const isPrivileged = ['admin', 'manager'].includes(roleLower);
      const { search, role, status } = req.query || {};
      if (role && role !== 'All') {
        users = users.filter(u => u.role === role);
      }
      if (status && status !== 'All') {
        users = users.filter(u => (u.status || 'Active') === status);
      }
      if (!isPrivileged) {
        if (search) {
          users = users.filter(u => matchesTextQuery(u, search, ['id', 'name', 'role', 'title', 'department', 'status']));
        }
        // Non-privileged roles (RM, Sales Manager, Ops) only receive minimal non-PII directory for other users — keep full safe profile for self
        const minimal = users.map(u => (
          String(u.id) === String(req.user.id)
            ? u
            : {
                id: u.id,
                name: u.name,
                role: u.role,
                title: u.title,
                department: u.department,
                status: u.status
              }
        ));
        return res.json(paginateRows(minimal, parsePagination(req)));
      }
      if (search) {
        users = users.filter(u => matchesTextQuery(u, search, ['id', 'name', 'role', 'email', 'mobile', 'department', 'location']));
      }
      return res.json(paginateRows(users, parsePagination(req)));
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getById(req, res) {
    try {
      const user = await userModel.getById(req.params.id);
      if (!user) return res.status(404).json({ success: false, message: 'User not found' });
      const { password, active_session_id: _, ...userSafe } = user;
      return res.json({ success: true, data: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getAvatar(req, res) {
    try {
      const user = await userModel.getAvatar(req.params.id);
      if (!user || (!user.avatar_data && !user.avatar)) {
        return res.status(404).json({ success: false, message: 'No avatar found for user' });
      }

      const { validateAvatarDataUrl } = require('../utils/uploadValidation');

      if (user.avatar_data) {
        const mime = String(user.avatar_mimetype || 'image/jpeg').toLowerCase();
        if (mime.includes('svg') || mime.includes('html') || mime.includes('xml')) {
          return res.status(403).json({ success: false, message: 'Unsupported avatar content type' });
        }
        res.setHeader('Content-Type', mime);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Cache-Control', 'private, max-age=3600');
        return res.send(user.avatar_data);
      }

      if (typeof user.avatar === 'string' && user.avatar.startsWith('data:image/')) {
        const parsed = validateAvatarDataUrl(user.avatar);
        if (parsed.ok && parsed.buffer) {
          res.setHeader('Content-Type', parsed.mimeType);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
          res.setHeader('Cache-Control', 'private, max-age=3600');
          return res.send(parsed.buffer);
        }
      }

      return res.status(404).json({ success: false, message: 'Avatar image could not be loaded' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async uploadAvatar(req, res) {
    try {
      const { id } = req.params;
      const { avatar } = req.body || {};
      const { validateAvatarDataUrl } = require('../utils/uploadValidation');

      if (avatar === undefined) {
        return res.status(400).json({ success: false, message: 'avatar payload is required.' });
      }

      let buffer = null;
      let mimetype = null;
      let dataUrl = null;

      if (avatar !== '' && avatar !== null) {
        const parsed = validateAvatarDataUrl(avatar);
        if (!parsed.ok) {
          return res.status(400).json({ success: false, message: parsed.message });
        }
        buffer = parsed.buffer;
        mimetype = parsed.mimeType;
        dataUrl = parsed.dataUrl;
      }

      const updatedUser = await userModel.updateAvatar(id, buffer, mimetype, dataUrl);
      if (!updatedUser) return res.status(404).json({ success: false, message: 'User not found' });

      const { password: _, ...userSafe } = updatedUser;
      emitUserScoped('user:updated', userSafe);
      return res.json({
        success: true,
        message: 'Profile image saved in database as binary successfully',
        data: userSafe
      });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async create(req, res) {
    try {
      const { id, name, mobile, password } = req.body || {};
      const cleanId = String(id || '').trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9_-]{2,14}$/.test(cleanId)) {
        return res.status(400).json({
          success: false,
          message: 'Employee ID must be 3–15 characters, start with a letter, and contain only letters, numbers, hyphens, or underscores.'
        });
      }
      if (!isValidEmployeeName(name)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid alphabetic employee name.' });
      }
      if (!password || String(password).trim().length < 6) {
        return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
      }
      if (/\s/.test(String(password))) {
        return res.status(400).json({ success: false, message: 'Password cannot contain spaces.' });
      }
      const mob10 = clean10Mobile(mobile);
      if (mob10.length === 10) {
        const existingUsers = await userModel.getAll();
        const dup = existingUsers.find(u => clean10Mobile(u.mobile) === mob10);
        if (dup) {
          return res.status(409).json({
            success: false,
            message: `Mobile number is already registered to ${dup.name} (${dup.id}).`
          });
        }
      }
      const user = await userModel.create({ ...req.body, id: cleanId });
      const { password: _, ...userSafe } = user;
      emitUserScoped('user:created', userSafe);
      return res.status(201).json({ success: true, message: 'User account created', data: userSafe });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ success: false, message: 'An employee with this ID already exists.' });
      }
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async update(req, res) {
    try {
      const callerRole = String(req.user?.role || '').trim().toLowerCase();
      const isAdminCaller = callerRole === 'admin';
      const body = req.body || {};

      const privilegedFields = ['role', 'status', 'resignationDate', 'title', 'department', 'email', 'location'];
      if (!isAdminCaller) {
        const attemptedPrivileged = privilegedFields.filter(f => body[f] !== undefined);
        if (attemptedPrivileged.length > 0) {
          return res.status(403).json({
            success: false,
            message: 'Forbidden: only Admin can modify role, status, resignationDate, title, department, email, or location.'
          });
        }
      }

      const selfAllowedFields = ['name', 'mobile', 'dob', 'address', 'password', 'avatar'];
      const filteredBody = isAdminCaller
        ? body
        : Object.fromEntries(
            selfAllowedFields
              .filter(k => body[k] !== undefined)
              .map(k => [k, body[k]])
          );

      if (filteredBody.avatar !== undefined && filteredBody.avatar !== '' && filteredBody.avatar !== null) {
        const { validateAvatarDataUrl } = require('../utils/uploadValidation');
        const parsedAvatar = validateAvatarDataUrl(filteredBody.avatar);
        if (!parsedAvatar.ok) {
          return res.status(400).json({ success: false, message: parsedAvatar.message });
        }
        filteredBody.avatar = parsedAvatar.dataUrl;
      }

      const { name, mobile, password } = filteredBody;
      if (name !== undefined && !isValidEmployeeName(name)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid alphabetic employee name.' });
      }
      if (password !== undefined && String(password).trim() !== '' && String(password).trim().length < 6) {
        return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
      }
      if (password !== undefined && String(password) !== '' && /\s/.test(String(password))) {
        return res.status(400).json({ success: false, message: 'Password cannot contain spaces.' });
      }
      const paramIdNorm = String(req.params.id || '').trim().toLowerCase();
      if (mobile !== undefined) {
        const mob10 = clean10Mobile(mobile);
        if (mob10.length === 10) {
          const existingUsers = await userModel.getAll();
          const dup = existingUsers.find(
            u => String(u.id || '').trim().toLowerCase() !== paramIdNorm && clean10Mobile(u.mobile) === mob10
          );
          if (dup) {
            return res.status(409).json({
              success: false,
              message: `Mobile number is already registered to ${dup.name} (${dup.id}).`
            });
          }
        }
      }
      if (isAdminCaller) {
        const target = await userModel.getById(req.params.id);
        if (!target) {
          return res.status(404).json({ success: false, message: 'User not found' });
        }
        const targetIdNorm = String(target.id || paramIdNorm).trim().toLowerCase();
        const callerIdNorm = String(req.user?.id || '').trim().toLowerCase();
        const isSelfTarget = targetIdNorm === callerIdNorm;
        const targetIsAdmin = String(target.role || '').trim().toLowerCase() === 'admin';

        if (isSelfTarget && filteredBody.status === 'Inactive') {
          return res.status(400).json({ success: false, message: 'You cannot deactivate your own account.' });
        }
        if (isSelfTarget && filteredBody.role !== undefined && String(filteredBody.role).trim().toLowerCase() !== 'admin') {
          return res.status(400).json({ success: false, message: 'You cannot remove your own Admin role.' });
        }
        if (
          targetIsAdmin &&
          (filteredBody.status === 'Inactive' ||
            (filteredBody.role !== undefined && String(filteredBody.role).trim().toLowerCase() !== 'admin'))
        ) {
          const allUsers = await userModel.getAll();
          const otherActiveAdmins = allUsers.filter(
            u =>
              String(u.id || '').trim().toLowerCase() !== targetIdNorm &&
              String(u.role || '').trim().toLowerCase() === 'admin' &&
              String(u.status || 'Active').trim().toLowerCase() !== 'inactive'
          );
          if (otherActiveAdmins.length === 0) {
            return res.status(400).json({
              success: false,
              message: 'Cannot deactivate or demote the last active Admin account.'
            });
          }
        }
      }

      const user = await userModel.update(req.params.id, filteredBody, { allowPrivileged: isAdminCaller });
      const { password: _, ...userSafe } = user;
      emitUserScoped('user:updated', userSafe);
      return res.json({ success: true, message: 'User updated successfully', data: userSafe });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async delete(req, res) {
    try {
      const targetIdNorm = String(req.params.id || '').trim().toLowerCase();
      const callerIdNorm = String(req.user?.id || '').trim().toLowerCase();
      if (targetIdNorm === callerIdNorm) {
        return res.status(400).json({ success: false, message: 'You cannot delete your own account.' });
      }
      const target = await userModel.getById(req.params.id);
      if (!target) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      if (String(target.role || '').trim().toLowerCase() === 'admin') {
        return res.status(403).json({ success: false, message: 'Admin accounts cannot be deleted.' });
      }
      // Block deletion if employee still owns linked records
      const { query } = require('../config/db');
      const [custRows, blRows, leadRows] = await Promise.all([
        query(`SELECT COUNT(*) AS cnt FROM customers WHERE assignedTo = ?`, [target.id]).catch(() => [{ cnt: 0 }]),
        query(`SELECT COUNT(*) AS cnt FROM bank_logins WHERE assignedRMId = ?`, [target.id]).catch(() => [{ cnt: 0 }]),
        query(`SELECT COUNT(*) AS cnt FROM assign_leads WHERE assignedToId = ? OR docCollectionAssigneeId = ?`, [target.id, target.id]).catch(() => [{ cnt: 0 }])
      ]);
      const custCnt = Number(custRows?.[0]?.cnt || 0);
      const blCnt = Number(blRows?.[0]?.cnt || 0);
      const leadCnt = Number(leadRows?.[0]?.cnt || 0);
      if (custCnt > 0 || blCnt > 0 || leadCnt > 0) {
        const parts = [];
        if (custCnt > 0) parts.push(`${custCnt} customer(s)`);
        if (blCnt > 0) parts.push(`${blCnt} bank login(s)`);
        if (leadCnt > 0) parts.push(`${leadCnt} assigned lead(s)`);
        return res.status(409).json({
          success: false,
          message: `Cannot delete ${target.name} (${target.id}) because they still own ${parts.join(', ')}. Reassign active records or set the user to Inactive instead.`
        });
      }
      await userModel.delete(req.params.id);
      emitScoped(
        { roles: ['admin', 'manager', 'ops', 'operations', 'rm', 'sales manager'] },
        'user:deleted',
        { id: req.params.id }
      );
      return res.json({ success: true, message: 'User account deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async getDocuments(req, res) {
    try {
      const target = await userModel.getById(req.params.id);
      if (!target) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      const docs = await userModel.getDocuments(req.params.id);
      return res.json({ success: true, data: docs });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async uploadDocument(req, res) {
    try {
      const target = await userModel.getById(req.params.id);
      if (!target) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      const docName = String(req.body?.docName || '').trim();
      if (!docName || !/[A-Za-z0-9]/.test(docName)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid document name.' });
      }
      if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
        return res.status(400).json({ success: false, message: 'Please select a document file to upload.' });
      }
      const { validateDocumentPayload } = require('../utils/uploadValidation');
      const check = validateDocumentPayload({
        mimeType: req.file.mimetype,
        fileName: req.file.originalname,
        buffer: req.file.buffer
      });
      if (!check.ok) {
        return res.status(400).json({ success: false, message: check.message });
      }
      const saved = await userModel.addDocument(
        req.params.id,
        {
          docName,
          mimeType: check.mimeType,
          uploadedBy: req.user?.id || '',
          uploadedByName: req.user?.name || ''
        },
        req.file
      );
      return res.status(201).json({ success: true, message: 'Employee document uploaded', data: saved });
    } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
    }
  },

  async getDocumentFile(req, res) {
    try {
      const doc = await userModel.getDocumentFile(req.params.id, req.params.docId);
      if (!doc || !doc.fileData) {
        return res.status(404).json({ success: false, message: 'Document file not found' });
      }
      const { SAFE_INLINE_MIMES } = require('../utils/uploadValidation');
      const mime = String(doc.mimeType || 'application/octet-stream').toLowerCase();
      const safeName = String(doc.fileName || doc.docName || 'document').replace(/["\r\n]/g, '_');
      const disposition = SAFE_INLINE_MIMES.has(mime) ? 'inline' : 'attachment';
      res.setHeader('Content-Type', mime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'private, no-store');
      const actionLabel = req.query.download === '1' ? 'DOWNLOAD' : 'VIEW';
      console.info(JSON.stringify({
        audit: 'DOCUMENT_ACCESS',
        scope: 'employee',
        action: actionLabel,
        userId: req.user?.id || null,
        role: req.user?.role || null,
        targetUserId: req.params.id,
        documentId: req.params.docId,
        fileName: safeName,
        timestamp: new Date().toISOString()
      }));
      res.setHeader('Content-Disposition', `${disposition}; filename="${safeName}"`);
      return res.send(doc.fileData);
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  },

  async deleteDocument(req, res) {
    try {
      const deleted = await userModel.deleteDocument(req.params.id, req.params.docId);
      if (!deleted) {
        return res.status(404).json({ success: false, message: 'Document not found' });
      }
      return res.json({ success: true, message: 'Document deleted' });
    } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = userController;
