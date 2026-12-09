const { query } = require('../config/db');
const { getNextSequentialId } = require('../utils/idGenerator');

const advanceModel = {
  async getAll() {
    return query(`SELECT * FROM advance_amounts ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM advance_amounts WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await getNextSequentialId('advance_amounts', 'ADV');
    await query(
      `INSERT INTO advance_amounts (id, employeeId, employeeName, employeeRole, requestedAmount, reason, neededByDate, status, requestDate)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
      [
        id,
        item.employeeId,
        item.employeeName,
        item.employeeRole || null,
        item.requestedAmount,
        item.reason || null,
        item.neededByDate || null,
        item.requestDate || new Date().toISOString().split('T')[0]
      ]
    );
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks, approvalType, approvedAmount }) {
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error('Advance request not found');
    }
    const reqAmt = Number(existing.requestedAmount || 0);
    let finalType = approvalType || 'Full';
    let finalApprovedAmt = reqAmt;
    let finalPayStatus = 'Pending Payout';

    if (status === 'Approved') {
      if (finalType === 'Partial') {
        const parsed = Number(approvedAmount);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error('Partial approved amount must be greater than 0');
        }
        if (parsed > reqAmt) {
          throw new Error(`Approved amount cannot exceed requested amount (₹${reqAmt})`);
        }
        if (parsed === reqAmt) {
          throw new Error(`Partial approved amount must be less than requested amount (₹${reqAmt}). Use Full approval instead.`);
        }
        finalApprovedAmt = Math.round(parsed * 100) / 100;
      } else {
        finalType = 'Full';
        finalApprovedAmt = reqAmt;
      }
    } else if (status === 'Rejected') {
      finalType = null;
      finalApprovedAmt = 0;
      finalPayStatus = 'Cancelled';
    }

    await query(
      `UPDATE advance_amounts
       SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ?,
           approvalType = ?, approvedAmount = ?, paymentStatus = ?
       WHERE id = ?`,
      [
        status,
        actionedBy || 'Admin',
        new Date().toISOString(),
        actionRemarks || null,
        finalType,
        finalApprovedAmt,
        finalPayStatus,
        id
      ]
    );
    return this.getById(id);
  },

  async recordPayout(id, { paymentMode, paymentReference, paymentRemarks, paidBy }) {
    const existing = await this.getById(id);
    if (!existing) {
      throw new Error('Advance request not found');
    }
    if (existing.status !== 'Approved') {
      throw new Error('Only Approved advance requests can be disbursed');
    }
    await query(
      `UPDATE advance_amounts
       SET paymentStatus = 'Paid', paymentMode = ?, paymentReference = ?, paymentRemarks = ?, paidBy = ?, paidAt = ?
       WHERE id = ?`,
      [
        paymentMode,
        paymentReference || null,
        paymentRemarks || null,
        paidBy || 'Ops',
        new Date().toISOString(),
        id
      ]
    );
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM advance_amounts WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = advanceModel;
