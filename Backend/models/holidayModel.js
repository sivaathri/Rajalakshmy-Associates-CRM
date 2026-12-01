const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const holidayModel = {
  async getAll() {
    return query(`SELECT * FROM holidays ORDER BY date ASC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM holidays WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('holidays', 'HOL');
    await query(
      `INSERT INTO holidays (id, date, name, type, description, createdBy)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        id,
        item.date,
        item.name,
        item.type || 'Company Declared Holiday',
        item.description || null,
        item.createdBy || 'Admin'
      ]
    );
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM holidays WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = holidayModel;
