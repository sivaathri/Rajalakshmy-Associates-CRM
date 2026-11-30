const { query } = require('../config/db');

const leadModel = {
  async getAll() {
    return query(`SELECT * FROM leads ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM leads WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = item.id || `LEAD-${Date.now().toString().slice(-4)}`;
    await query(
      `INSERT INTO leads (id, customerId, customerName, mobile, email, city, business, assignmentType, docCollectionAssigneeId, docCollectionAssigneeName, docCollectionAssignedById, docCollectionAssignedByName, docCollectionAssignedAt, docCollectionStatus, docCollectionNote, assignedToId, assignedToName, assignedById, assignedByName, assignedAt, originalRmId, originalRmName, originalRmMobile, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        item.customerId || null,
        item.customerName || null,
        item.mobile || null,
        item.email || null,
        item.city || null,
        item.business || null,
        item.assignmentType || null,
        item.docCollectionAssigneeId || null,
        item.docCollectionAssigneeName || null,
        item.docCollectionAssignedById || null,
        item.docCollectionAssignedByName || null,
        item.docCollectionAssignedAt || null,
        item.docCollectionStatus || 'Pending',
        item.docCollectionNote || null,
        item.assignedToId || null,
        item.assignedToName || null,
        item.assignedById || null,
        item.assignedByName || null,
        item.assignedAt || new Date().toISOString().split('T')[0],
        item.originalRmId || null,
        item.originalRmName || null,
        item.originalRmMobile || null,
        item.status || 'New'
      ]
    );
    return this.getById(id);
  },

  async update(id, fields) {
    const allowed = [
      'customerName', 'mobile', 'email', 'city', 'business', 'assignmentType',
      'docCollectionAssigneeId', 'docCollectionAssigneeName', 'docCollectionAssignedById',
      'docCollectionAssignedByName', 'docCollectionAssignedAt', 'docCollectionStatus',
      'docCollectionNote', 'assignedToId', 'assignedToName', 'assignedById', 'assignedByName',
      'assignedAt', 'status'
    ];
    const updates = [];
    const values = [];

    for (const key of Object.keys(fields)) {
      if (allowed.includes(key)) {
        updates.push(`${key} = ?`);
        values.push(fields[key]);
      }
    }

    if (updates.length > 0) {
      values.push(id);
      await query(`UPDATE leads SET ${updates.join(', ')} WHERE id = ?`, values);
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM leads WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = leadModel;
