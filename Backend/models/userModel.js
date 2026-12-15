const bcrypt = require('bcryptjs');
const { query } = require('../config/db');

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
    const rows = await query(`
      SELECT id, name, role, title, department, email, mobile, location, dob, address, status, avatar, avatar_mimetype,
             IF(avatar_data IS NOT NULL, 1, 0) as has_binary_avatar,
             createdAt, updatedAt
      FROM users
      ORDER BY id ASC
    `);
    return rows.map(normalizeUserAvatar);
  },

  async getById(id) {
    const rows = await query(`
      SELECT id, name, role, title, department, email, mobile, location, dob, address, status, avatar, avatar_mimetype,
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

  async getByCredentials(identifier) {
    const q = (identifier || '').trim().toLowerCase();
    const rows = await query(
      `SELECT * FROM users WHERE LOWER(id) = ? OR LOWER(email) = ? OR LOWER(name) = ? LIMIT 1`,
      [q, q, q]
    );
    return rows[0] ? normalizeUserAvatar(rows[0]) : null;
  },

  async create(user) {
    let avatarBuffer = null;
    let avatarMime = 'image/jpeg';
    let avatarDataUrl = user.avatar || null;

    if (avatarDataUrl && typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('data:image/')) {
      const match = avatarDataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (match) {
        avatarMime = match[1];
        avatarBuffer = Buffer.from(match[2], 'base64');
      }
    }

    const hashedPassword = await hashPassword(user.password);
    if (!hashedPassword) {
      throw new Error('Password is required.');
    }

    const sql = `
      INSERT INTO users (id, name, role, title, department, email, mobile, location, status, avatar, avatar_data, avatar_mimetype, password)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      user.status || 'Active',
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
    const selfAllowed = ['name', 'mobile', 'dob', 'address', 'password'];
    const adminAllowed = ['role', 'title', 'department', 'email', 'location', 'status'];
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
      updates.push(`${key} = ?`);
      values.push(fields[key]);
    }

    // Handle avatar image update into MySQL binary BLOB & data URL
    if (fields.avatar !== undefined) {
      const avatarVal = fields.avatar;
      if (typeof avatarVal === 'string' && avatarVal.startsWith('data:image/')) {
        const match = avatarVal.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (match) {
          const mime = match[1];
          const buffer = Buffer.from(match[2], 'base64');
          updates.push('avatar = ?');
          values.push(avatarVal);
          updates.push('avatar_data = ?');
          values.push(buffer);
          updates.push('avatar_mimetype = ?');
          values.push(mime);
        } else {
          updates.push('avatar = ?');
          values.push(avatarVal);
        }
      } else if (!avatarVal) {
        // Clearing avatar
        updates.push('avatar = NULL');
        updates.push('avatar_data = NULL');
        updates.push('avatar_mimetype = NULL');
      }
    }

    if (updates.length > 0) {
      values.push(id);
      await query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM users WHERE id = ?`, [id]);
    return true;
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
