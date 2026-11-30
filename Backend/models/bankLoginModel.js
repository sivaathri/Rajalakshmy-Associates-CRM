const { query } = require('../config/db');

const bankLoginModel = {
  async getAll() {
    return query(`SELECT * FROM bank_logins ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM bank_logins WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = item.id || `LOGIN-${Date.now().toString().slice(-4)}`;
    await query(
      `INSERT INTO bank_logins (id, customerId, customerName, mobile, loanType, loanAmount, bankName, branch, status, remarks, nextFollowUpDate, loginDate, createdBy, createdByName, assignedRMId, assignedRMName, submittedBy)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        item.customerId || null,
        item.customerName || null,
        item.mobile || null,
        item.loanType || null,
        item.loanAmount || null,
        item.bankName || null,
        item.branch || null,
        item.status || 'In Progress',
        item.remarks || null,
        item.nextFollowUpDate || null,
        item.loginDate || new Date().toISOString().split('T')[0],
        item.createdBy || null,
        item.createdByName || null,
        item.assignedRMId || null,
        item.assignedRMName || null,
        item.submittedBy || null
      ]
    );
    return this.getById(id);
  },

  async update(id, fields) {
    const allowed = [
      'customerName', 'mobile', 'loanType', 'loanAmount', 'bankName', 'branch',
      'status', 'remarks', 'nextFollowUpDate', 'loginDate', 'assignedRMId', 'assignedRMName'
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
      await query(`UPDATE bank_logins SET ${updates.join(', ')} WHERE id = ?`, values);
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM bank_logins WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = bankLoginModel;
