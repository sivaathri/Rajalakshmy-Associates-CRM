const { query } = require('../config/db');
const { getNextSequentialId, clean10Digits } = require('../utils/idGenerator');

const leadModel = {
  async getAll() {
    return query(`SELECT * FROM assign_leads ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM assign_leads WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('assign_leads', 'LEAD');

    // Preserve databaseId; only set customerId if already an official RA-CUST-* customer
    let resolvedDatabaseId = item.databaseId || item.sourceCustomerId || null;
    let resolvedCustomerId = null;

    if (item.customerId && String(item.customerId).startsWith('RA-CUST-')) {
      const custRows = await query(
        `SELECT id, customerId, databaseId FROM customers WHERE (id = ? OR customerId = ?) AND isCustomer = 1 LIMIT 1`,
        [item.customerId, item.customerId]
      ).catch(() => []);
      if (custRows[0]) {
        resolvedCustomerId = custRows[0].customerId || custRows[0].id;
        resolvedDatabaseId = resolvedDatabaseId || custRows[0].databaseId || null;
      }
    } else if (item.customerId && !resolvedDatabaseId) {
      resolvedDatabaseId = item.customerId;
    }

    if (!resolvedCustomerId && item.mobile) {
      const mob10 = clean10Digits(item.mobile);
      if (mob10 && mob10.length === 10) {
        const allCust = await query(`SELECT id, customerId, databaseId FROM customers WHERE isCustomer = 1`).catch(() => []);
        const matched = allCust.find(c => clean10Digits(c.mobile) === mob10);
        if (matched) {
          resolvedCustomerId = matched.customerId || matched.id;
          resolvedDatabaseId = resolvedDatabaseId || matched.databaseId || null;
        }
      }
    }

    await query(
      `INSERT INTO assign_leads (
        id, databaseId, customerId, customerName, mobile, mobile10, email, city, business,
        databaseType, customerType, source, referenceFrom, requiredService, estimatedAmount, remarks,
        assignmentType, docCollectionAssigneeId, docCollectionAssigneeName, docCollectionAssignedById,
        docCollectionAssignedByName, docCollectionAssignedAt, docCollectionStatus, docCollectionNote,
        assignedToId, assignedToName, assignedToRole, assignedById, assignedByName, assignedAt,
        originalRmId, originalRmName, originalRmRole, originalRmMobile, actionedBy, actionedByName, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        resolvedDatabaseId || null,
        resolvedCustomerId || null,
        item.customerName || null,
        item.mobile || null,
        clean10Digits(item.mobile) || null,
        item.email || null,
        item.city || null,
        item.business || null,
        item.databaseType || null,
        item.customerType || null,
        item.source || null,
        item.referenceFrom || null,
        item.requiredService || null,
        Number(item.estimatedAmount) || 0,
        item.remarks || null,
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
        item.assignedToRole || null,
        item.assignedById || item.assignedBy || null,
        item.assignedByName || null,
        item.assignedAt || (() => { const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000); return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`; })(),
        item.originalRmId || null,
        item.originalRmName || null,
        item.originalRmRole || null,
        item.originalRmMobile || null,
        item.actionedBy || null,
        item.actionedByName || null,
        item.status || 'New'
      ]
    );
    return this.getById(id);
  },

  async update(id, fields) {
    const allowed = [
      'customerId', 'databaseId', 'customerName', 'mobile', 'email', 'city', 'business',
      'databaseType', 'customerType', 'source', 'referenceFrom', 'requiredService', 'estimatedAmount',
      'remarks', 'assignmentType', 'docCollectionAssigneeId', 'docCollectionAssigneeName',
      'docCollectionAssignedById', 'docCollectionAssignedByName', 'docCollectionAssignedAt',
      'docCollectionStatus', 'docCollectionNote', 'docCollectedBy', 'docCollectedById',
      'docCollectedAt', 'docCollectionCompletionNote', 'assignedToId', 'assignedToName', 'assignedToRole',
      'assignedById', 'assignedByName', 'assignedAt', 'originalRmId', 'originalRmName',
      'originalRmRole', 'originalRmMobile', 'actionedBy', 'actionedByName', 'status'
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
      await query(`UPDATE assign_leads SET ${updates.join(', ')} WHERE id = ?`, values);
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM assign_leads WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = leadModel;
