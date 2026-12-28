const { query } = require('../config/db');
const { getNextSequentialId, withIdLock } = require('../utils/idGenerator');

const mapHoliday = (row) => {
  if (!row) return null;
  return {
    ...row,
    notes: row.notes || row.description || '',
    declaredBy: row.declaredBy || row.createdBy || 'Admin'
  };
};

const holidayModel = {
  async getAll() {
    const rows = await query(`SELECT * FROM holidays ORDER BY date ASC`);
    return rows.map(mapHoliday);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM holidays WHERE id = ? LIMIT 1`, [id]);
    return mapHoliday(rows[0] || null);
  },

  async create(item) {
    const notesVal = item.description || item.notes || null;
    const creatorVal = item.createdBy || item.declaredBy || 'Admin';

    const id = await withIdLock('HOL', async () => {
      const existing = await query(`SELECT id, name FROM holidays WHERE date = ? LIMIT 1`, [item.date]);
      if (existing.length > 0) {
        const [y, m, d] = String(item.date || '').split('-');
        const displayDate = (y && m && d && y.length === 4) ? `${d}-${m}-${y}` : item.date;
        const err = new Error(`A holiday ("${existing[0].name}") already exists on ${displayDate}.`);
        err.statusCode = 409;
        throw err;
      }

      const nextId = await getNextSequentialId('holidays', 'HOL');
      await query(
        `INSERT INTO holidays (id, date, name, type, description, createdBy)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          nextId,
          item.date,
          item.name,
          item.type || 'Company Declared Holiday',
          notesVal,
          creatorVal
        ]
      );
      return nextId;
    });
    return this.getById(id);
  },

  async delete(id) {
    const result = await query(`DELETE FROM holidays WHERE id = ?`, [id]);
    return Boolean(result && result.affectedRows > 0);
  }
};

module.exports = holidayModel;
