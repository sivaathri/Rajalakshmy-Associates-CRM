const bcrypt = require('bcryptjs');
const { query } = require('../config/db');
const { getNextSequentialId, withIdLock } = require('../utils/idGenerator');

let userDocsTableReady = false;
let usersResignationColPromise = null;

const ensureUsersResignationColumn = async () => {
  if (!usersResignationColPromise) {
    usersResignationColPromise = (async () => {
      const cols = await query(`SHOW COLUMNS FROM users LIKE 'resignationDate'`);
      if (!cols || cols.length === 0) {
        await query(`ALTER TABLE users ADD COLUMN resignationDate VARCHAR(50) NULL AFTER status`).catch((err) => {
          if (err?.code !== 'ER_DUP_FIELDNAME') throw err;
        });
      }
    })().catch((err) => {
      usersResignationColPromise = null;
      throw err;
    });
  }
  return usersResignationColPromise;
};

const ensureUserDocsTable = async () => {
  if (userDocsTableReady) return;
  await query(`
    CREATE TABLE IF NOT EXISTS user_documents (
      id VARCHAR(50) PRIMARY KEY,
      userId VARCHAR(50) NOT NULL,
      docName VARCHAR(255) NOT NULL,
      fileName VARCHAR(255) NOT NULL,
      size VARCHAR(50),
      mimeType VARCHAR(120),
      uploadDate VARCHAR(50),
      uploadedBy VARCHAR(50),
      uploadedByName VARCHAR(150),
      fileData LONGBLOB,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user_docs (userId)
    ) ENGINE=InnoDB
  `);
  userDocsTableReady = true;
};

const BCRYPT_HASH_RE = /^\$2[aby]\$\d{2}\$.{53}$/;
const hashPassword = async (plain) => {
  const s = typeof plain === 'string' ? plain.trim() : '';
  if (!s) return null;
  return BCRYPT_HASH_RE.test(s) ? s : bcrypt.hash(s, 10);
};

const normalizeUserAvatar = (row) => {
  if (!row) return row;
  let avatar = row.avatar || null;
  if (!avatar && row.avatar_data) {
    const mime = row.avatar_mimetype || 'image/jpeg';
    const base64 = Buffer.isBuffer(row.avatar_data)
      ? row.avatar_data.toString('base64')
      : Buffer.from(row.avatar_data).toString('base64');
    avatar = `data:${mime};base64,${base64}`;
  }
  return { ...row, avatar };
};

const userModel = {
  async getAll() {
    await ensureUsersResignationColumn();
    const rows = await query(`
      SELECT id, name, role, title, department, email, mobile, location, dob, address, status, resignationDate, avatar, avatar_mimetype,
             IF(avatar_data IS NOT NULL, 1, 0) as has_binary_avatar,
             createdAt, updatedAt
      FROM users
      ORDER BY id ASC
    `);
    return rows.map(normalizeUserAvatar);
  },

  async getById(id) {
    await ensureUsersResignationColumn();
    const rows = await query(`
      SELECT id, name, role, title, department, email, mobile, location, dob, address, status, resignationDate, avatar, avatar_mimetype,
             IF(avatar_data IS NOT NULL, 1, 0) as has_binary_avatar,
             createdAt, updatedAt
      FROM users
      WHERE id = ?
      LIMIT 1
    `, [id]);
    return rows[0] ? normalizeUserAvatar(rows[0]) : null;
  },

  async getAvatar(id) {
    const rows = await query(`
      SELECT id, avatar_data, avatar_mimetype, avatar
      FROM users
      WHERE id = ?
      LIMIT 1
    `, [id]);
    return rows[0] || null;
  },

  async getByCredentials(employeeId) {
    const q = (employeeId || '').trim().toLowerCase();
    if (!q) return null;
    const rows = await query(
      `SELECT * FROM users WHERE LOWER(id) = ? LIMIT 1`,
      [q]
    );
    return rows[0] ? normalizeUserAvatar(rows[0]) : null;
  },

  async create(user) {
    await ensureUsersResignationColumn();
    const { validateAvatarDataUrl } = require('../utils/uploadValidation');
    let avatarBuffer = null;
    let avatarMime = 'image/jpeg';
    let avatarDataUrl = null;

    if (user.avatar) {
      const parsed = validateAvatarDataUrl(user.avatar);
      if (!parsed.ok) {
        throw new Error(parsed.message);
      }
      avatarMime = parsed.mimeType;
      avatarBuffer = parsed.buffer;
      avatarDataUrl = parsed.dataUrl;
    }

    const hashedPassword = await hashPassword(user.password);
    if (!hashedPassword) {
      throw new Error('Password is required.');
    }

    const statusVal = user.status || 'Active';
    const resignationDateVal = statusVal === 'Inactive' && user.resignationDate
      ? String(user.resignationDate).trim()
      : null;

    const sql = `
      INSERT INTO users (id, name, role, title, department, email, mobile, location, status, resignationDate, avatar, avatar_data, avatar_mimetype, password)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    await query(sql, [
      user.id,
      user.name,
      user.role,
      user.title || null,
      user.department || null,
      user.email || null,
      user.mobile || null,
      user.location || null,
      statusVal,
      resignationDateVal,
      avatarDataUrl,
      avatarBuffer,
      avatarBuffer ? avatarMime : null,
      hashedPassword
    ]);
    return this.getById(user.id);
  },

  async updateAvatar(id, buffer, mimetype, dataUrl) {
    await query(
      `UPDATE users SET avatar_data = ?, avatar_mimetype = ?, avatar = ? WHERE id = ?`,
      [buffer, mimetype || null, dataUrl || null, id]
    );
    return this.getById(id);
  },

  async update(id, fields, { allowPrivileged = false } = {}) {
    await ensureUsersResignationColumn();
    const selfAllowed = ['name', 'mobile', 'dob', 'address', 'password'];
    const adminAllowed = ['role', 'title', 'department', 'email', 'location', 'status', 'resignationDate'];
    const allowed = allowPrivileged ? [...selfAllowed, ...adminAllowed] : selfAllowed;
    const updates = [];
    const values = [];

    for (const key of Object.keys(fields)) {
      if (!allowed.includes(key)) continue;
      if (key === 'password') {
        const cleanPwd = typeof fields.password === 'string' ? fields.password.trim() : '';
        if (!cleanPwd) continue;
        const hashed = await hashPassword(cleanPwd);
        if (!hashed) continue;
        updates.push('password = ?');
        values.push(hashed);
        continue;
      }
      if (key === 'resignationDate') {
        const cleanDate = fields.status === 'Active'
          ? null
          : (fields.resignationDate ? String(fields.resignationDate).trim() : null);
        updates.push('resignationDate = ?');
        values.push(cleanDate);
        continue;
      }
      updates.push(`${key} = ?`);
      values.push(fields[key]);
    }
    if (allowPrivileged && fields.status === 'Active' && fields.resignationDate === undefined) {
      updates.push('resignationDate = NULL');
    }

    // Handle avatar image update into MySQL binary BLOB & data URL
    if (fields.avatar !== undefined) {
      const { validateAvatarDataUrl } = require('../utils/uploadValidation');
      const avatarVal = fields.avatar;
      if (!avatarVal) {
        // Clearing avatar
        updates.push('avatar = NULL');
        updates.push('avatar_data = NULL');
        updates.push('avatar_mimetype = NULL');
      } else {
        const parsed = validateAvatarDataUrl(avatarVal);
        if (!parsed.ok) {
          throw new Error(parsed.message);
        }
        updates.push('avatar = ?');
        values.push(parsed.dataUrl);
        updates.push('avatar_data = ?');
        values.push(parsed.buffer);
        updates.push('avatar_mimetype = ?');
        values.push(parsed.mimeType);
      }
    }

    if (updates.length > 0) {
      values.push(id);
      await query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
    }
    const updatedUser = await this.getById(id);
    // Propagate employee display name changes to denormalized owner columns
    if (fields.name !== undefined && updatedUser?.name) {
      const newName = String(updatedUser.name).trim();
      const targetId = updatedUser.id || id;
      if (newName) {
        await Promise.all([
          query(`UPDATE customers SET assignedName = ? WHERE assignedTo = ?`, [newName, targetId]).catch(() => {}),
          query(`UPDATE old_database SET assignedName = ? WHERE assignedTo = ?`, [newName, targetId]).catch(() => {}),
          query(`UPDATE bank_logins SET assignedRMName = ? WHERE assignedRMId = ?`, [newName, targetId]).catch(() => {}),
          query(`UPDATE assign_leads SET assignedToName = ? WHERE assignedToId = ?`, [newName, targetId]).catch(() => {}),
          query(`UPDATE assign_leads SET docCollectionAssigneeName = ? WHERE docCollectionAssigneeId = ?`, [newName, targetId]).catch(() => {})
        ]);
      }
    }
    return updatedUser;
  },

  async delete(id) {
    await query(`DELETE FROM users WHERE id = ?`, [id]);
    return true;
  },

  async getDocuments(userId) {
    await ensureUserDocsTable();
    const rows = await query(
      `SELECT id, userId, docName, fileName, size, mimeType, uploadDate, uploadedBy, uploadedByName, createdAt,
              (fileData IS NOT NULL AND OCTET_LENGTH(fileData) > 0) AS hasFile
       FROM user_documents
       WHERE userId = ?
       ORDER BY createdAt DESC`,
      [userId]
    );
    return (rows || []).map(r => ({ ...r, hasFile: Boolean(r.hasFile) }));
  },

  async addDocument(userId, meta = {}, file = null) {
    await ensureUserDocsTable();
    const now = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const uploadDate = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
    const bytes = file?.size || (file?.buffer ? file.buffer.length : 0);
    const sizeLabel = bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

    const docId = await withIdLock('user_documents', async () => {
      const nextId = await getNextSequentialId('user_documents', 'UDOC');
      await query(
        `INSERT INTO user_documents (id, userId, docName, fileName, size, mimeType, uploadDate, uploadedBy, uploadedByName, fileData)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nextId,
          userId,
          String(meta.docName || file?.originalname || 'Document').trim(),
          String(file?.originalname || meta.fileName || 'document').trim(),
          sizeLabel,
          meta.mimeType || file?.mimetype || 'application/octet-stream',
          uploadDate,
          meta.uploadedBy || null,
          meta.uploadedByName || null,
          file?.buffer || null
        ]
      );
      return nextId;
    });

    const rows = await query(
      `SELECT id, userId, docName, fileName, size, mimeType, uploadDate, uploadedBy, uploadedByName, createdAt,
              (fileData IS NOT NULL AND OCTET_LENGTH(fileData) > 0) AS hasFile
       FROM user_documents
       WHERE id = ? LIMIT 1`,
      [docId]
    );
    return rows[0] ? { ...rows[0], hasFile: Boolean(rows[0].hasFile) } : null;
  },

  async getDocumentFile(userId, docId) {
    await ensureUserDocsTable();
    const rows = await query(
      `SELECT id, userId, docName, fileName, mimeType, fileData
       FROM user_documents
       WHERE id = ? AND userId = ? LIMIT 1`,
      [docId, userId]
    );
    return rows[0] || null;
  },

  async deleteDocument(userId, docId) {
    await ensureUserDocsTable();
    const res = await query(`DELETE FROM user_documents WHERE id = ? AND userId = ?`, [docId, userId]);
    return Boolean(res && res.affectedRows > 0);
  },

  async ensureDefaultAdmin() {
    try {
      const rows = await query(`SELECT id FROM users LIMIT 1`);
      if (!rows || rows.length === 0) {
        const defaultAdminPwd = process.env.DEFAULT_ADMIN_PASSWORD || 'admin123';
        const hashedAdminPwd = await hashPassword(defaultAdminPwd);
        await query(
          `INSERT INTO users (id, name, role, title, department, email, mobile, location, status, password)
           VALUES ('admin', 'Admin', 'Admin', 'System Administrator', 'Administration', 'admin@rajalakshmy.com', '+91 9840111001', '', 'Active', ?)`,
          [hashedAdminPwd]
        );
        console.log('[Database] Auto-created default admin user (id: "admin", role: "Admin")');
      }
    } catch (err) {
      console.warn('[Database] ensureDefaultAdmin warning:', err.message);
    }
  }
};

module.exports = userModel;
