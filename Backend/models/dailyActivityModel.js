const { query } = require('../config/db');
const { getNextDatabaseId, clean10Digits, withIdLock } = require('../utils/idGenerator');

const dailyActivityModel = {
  // Query records directly from new_database table
  async getAll() {
    return query(`
      SELECT *, 
        id AS databaseId,
        NULL AS customerId,
        name AS customerName, 
        CONCAT('New Database - ', IF(customerType = 'unknown', 'Unknown', 'Known')) AS classifiedTo 
      FROM new_database 
      ORDER BY createdAt DESC
    `);
  },

  // Save field activities exclusively into new_database table with sequential DB-X IDs starting from 1
  async create(act) {
    const m10 = clean10Digits(act.mobile);
    if (m10 && m10.length === 10) {
      const [newDup, oldDup, custDup] = await Promise.all([
        query(`SELECT id, name FROM new_database WHERE mobile10 = ? LIMIT 1`, [m10]).catch(() => []),
        query(`SELECT id, name FROM old_database WHERE mobile10 = ? LIMIT 1`, [m10]).catch(() => []),
        query(`SELECT id, name FROM customers WHERE mobile10 = ? LIMIT 1`, [m10]).catch(() => [])
      ]);
      const existing = newDup[0] || oldDup[0] || custDup[0];
      if (existing) {
        const err = new Error(`Mobile number already exists in database (${existing.name || existing.id}).`);
        err.statusCode = 409;
        throw err;
      }
    }

    const id = await withIdLock('DB', async () => {
      const nextId = await getNextDatabaseId();
      const now = new Date();
      const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const istToday = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
      const dateStr = act.submissionDate || act.date || istToday;
      const timeStr = act.submissionTime || act.submittedAt || now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

      const custType = (act.customerType === 'unknown') ? 'unknown' : 'known';
      const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';
      const customerName = act.customerName || act.name || (custType === 'unknown' ? 'Unknown / Lead' : 'Customer');

      await query(
        `INSERT INTO new_database (
          id, name, mobile, mobile10, business, customerType, contactType,
          source, referenceFrom, location,
          submittedBy, submittedByName, submissionDate, submissionTime
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          nextId,
          customerName,
          act.mobile || '',
          clean10Digits(act.mobile) || null,
          act.business || null,
          custType,
          contactTypeLabel,
          act.source || 'Activities',
          act.referenceFrom || null,
          act.location || act.city || null,
          act.submittedBy || 'admin',
          act.submittedByName || 'Admin',
          dateStr,
          timeStr
        ]
      );
      return nextId;
    });

    const rows = await query(`
      SELECT *, 
        id AS databaseId,
        NULL AS customerId,
        name AS customerName, 
        CONCAT('New Database - ', IF(customerType = 'unknown', 'Unknown', 'Known')) AS classifiedTo 
      FROM new_database 
      WHERE id = ?
    `, [id]);
    return rows[0];
  },

  async createBulk(items = [], defaults = {}) {
    if (!Array.isArray(items) || items.length === 0) return [];

    const insertedIds = await withIdLock('DB', async () => {
      // Fetch existing 10-digit mobiles across all tables so duplicates are skipped atomically
      const [newMobs, oldMobs, custMobs] = await Promise.all([
        query(`SELECT mobile10 FROM new_database WHERE mobile10 IS NOT NULL`).catch(() => []),
        query(`SELECT mobile10 FROM old_database WHERE mobile10 IS NOT NULL`).catch(() => []),
        query(`SELECT mobile10 FROM customers WHERE mobile10 IS NOT NULL`).catch(() => [])
      ]);
      const existingMobiles = new Set();
      [...newMobs, ...oldMobs, ...custMobs].forEach((r) => {
        if (r.mobile10) existingMobiles.add(String(r.mobile10));
      });

      const firstId = await getNextDatabaseId();
      let nextNum = Number(String(firstId).split('-').pop()) || 1;

      const now = new Date();
      const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
      const defaultDate = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
      const defaultTime = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

      const rowsToInsert = [];
      const ids = [];

      for (const act of items) {
        const m10 = clean10Digits(act.mobile);
        if (m10 && m10.length === 10) {
          if (existingMobiles.has(m10)) continue;
          existingMobiles.add(m10);
        }

        const id = `DB-${nextNum++}`;
        ids.push(id);

        const custType = (act.customerType === 'unknown') ? 'unknown' : 'known';
        const contactTypeLabel = custType === 'unknown' ? 'Unknown Contact' : 'Known Contact';
        const customerName = act.customerName || act.name || (custType === 'unknown' ? 'Unknown / Lead' : 'Customer');

        rowsToInsert.push([
          id,
          customerName,
          act.mobile || '',
          m10 || null,
          act.business || null,
          custType,
          contactTypeLabel,
          act.source || 'Open Source',
          act.referenceFrom || null,
          act.location || act.city || null,
          act.submittedBy || defaults.submittedBy || 'admin',
          act.submittedByName || defaults.submittedByName || 'Admin',
          act.submissionDate || act.date || defaultDate,
          act.submissionTime || act.submittedAt || defaultTime
        ]);
      }

      if (rowsToInsert.length === 0) return [];

      const chunkSize = 250;
      for (let i = 0; i < rowsToInsert.length; i += chunkSize) {
        const chunk = rowsToInsert.slice(i, i + chunkSize);
        const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
        const flatParams = chunk.flat();
        await query(
          `INSERT INTO new_database (
            id, name, mobile, mobile10, business, customerType, contactType,
            source, referenceFrom, location,
            submittedBy, submittedByName, submissionDate, submissionTime
          ) VALUES ${placeholders}`,
          flatParams
        );
      }

      return ids;
    });

    if (!insertedIds || insertedIds.length === 0) return [];

    const idPlaceholders = insertedIds.map(() => '?').join(', ');
    return query(
      `SELECT *, 
        id AS databaseId,
        NULL AS customerId,
        name AS customerName, 
        CONCAT('New Database - ', IF(customerType = 'unknown', 'Unknown', 'Known')) AS classifiedTo 
      FROM new_database 
      WHERE id IN (${idPlaceholders})
      ORDER BY createdAt DESC`,
      insertedIds
    );
  },

  async findExistingMobiles(mobiles = []) {
    const cleanSet = new Set(
      (Array.isArray(mobiles) ? mobiles : [])
        .map(m => clean10Digits(m))
        .filter(m => m && m.length === 10)
    );
    if (cleanSet.size === 0) return [];

    const [newMobs, oldMobs, custMobs] = await Promise.all([
      query(`SELECT mobile10 FROM new_database WHERE mobile10 IS NOT NULL`).catch(() => []),
      query(`SELECT mobile10 FROM old_database WHERE mobile10 IS NOT NULL`).catch(() => []),
      query(`SELECT mobile10, altMobile FROM customers`).catch(() => [])
    ]);

    const dbMobiles = new Set();
    newMobs.forEach(r => r.mobile10 && dbMobiles.add(String(r.mobile10)));
    oldMobs.forEach(r => r.mobile10 && dbMobiles.add(String(r.mobile10)));
    custMobs.forEach(r => {
      if (r.mobile10) dbMobiles.add(String(r.mobile10));
      const alt10 = clean10Digits(r.altMobile);
      if (alt10 && alt10.length === 10) dbMobiles.add(alt10);
    });

    return Array.from(cleanSet).filter(m => dbMobiles.has(m));
  }
};

module.exports = dailyActivityModel;
