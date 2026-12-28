const { query } = require('../config/db');
const { getNextSequentialId, withIdLock } = require('../utils/idGenerator');

const getISTToday = () => {
  const w = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  return `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
};

const advanceModel = {
  async getAll() {
    return query(`SELECT * FROM advance_amounts ORDER BY createdAt DESC`);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM advance_amounts WHERE id = ? LIMIT 1`, [id]);
    return rows[0] || null;
  },

  async create(item) {
    const id = await withIdLock('ADV', async () => {
      const nextId = await getNextSequentialId('advance_amounts', 'ADV');
      await query(
        `INSERT INTO advance_amounts (id, employeeId, employeeName, employeeRole, requestedAmount, reason, neededByDate, status, requestDate)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending Approval', ?)`,
        [
          nextId,
          item.employeeId,
          item.employeeName,
          item.employeeRole || null,
          item.requestedAmount,
          item.reason || null,
          item.neededByDate || null,
          item.requestDate || getISTToday()
        ]
      );
      return nextId;
    });
    return this.getById(id);
  },

  async updateStatus(id, { status, actionedBy, actionRemarks, approvalType, approvedAmount }) {
    if (!['Approved', 'Rejected'].includes(status)) {
      const err = new Error('Status must be Approved or Rejected.');
      err.statusCode = 400;
      throw err;
    }
    const existing = await this.getById(id);
    if (!existing) {
      const err = new Error('Advance request not found');
      err.statusCode = 404;
      throw err;
    }
    if (existing.status !== 'Pending Approval') {
      const err = new Error(`Advance request has already been ${existing.status || 'processed'}.`);
      err.statusCode = 409;
      throw err;
    }
    const reqAmt = Number(existing.requestedAmount || 0);
    let finalType = approvalType;
    let finalApprovedAmt = reqAmt;
    let finalPayStatus = 'Pending Payout';

    if (status === 'Approved') {
      if (finalType === undefined || finalType === null || finalType === '') {
        if (approvedAmount !== undefined && approvedAmount !== null && approvedAmount !== '' && Number(approvedAmount) !== reqAmt) {
          const err = new Error('approvalType is required when approvedAmount differs from requestedAmount.');
          err.statusCode = 400;
          throw err;
        }
        finalType = 'Full';
      }
      if (!['Full', 'Partial'].includes(finalType)) {
        const err = new Error("approvalType must be 'Full' or 'Partial'.");
        err.statusCode = 400;
        throw err;
      }
      if (finalType === 'Partial') {
        const parsed = Number(approvedAmount);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          const err = new Error('Partial approved amount must be greater than 0');
          err.statusCode = 400;
          throw err;
        }
        if (parsed > reqAmt) {
          const err = new Error(`Approved amount cannot exceed requested amount (₹${reqAmt})`);
          err.statusCode = 400;
          throw err;
        }
        if (parsed === reqAmt) {
          const err = new Error(`Partial approved amount must be less than requested amount (₹${reqAmt}). Use Full approval instead.`);
          err.statusCode = 400;
          throw err;
        }
        finalApprovedAmt = Math.round(parsed * 100) / 100;
      } else {
        if (approvedAmount !== undefined && approvedAmount !== null && approvedAmount !== '' && Number(approvedAmount) !== reqAmt) {
          const err = new Error(`Full approval cannot have a different approvedAmount (expected ₹${reqAmt}). Use Partial approval instead.`);
          err.statusCode = 400;
          throw err;
        }
        finalType = 'Full';
        finalApprovedAmt = reqAmt;
      }
    } else if (status === 'Rejected') {
      finalType = null;
      finalApprovedAmt = 0;
      finalPayStatus = 'Cancelled';
    }

    const result = await query(
      `UPDATE advance_amounts
       SET status = ?, actionedBy = ?, actionedAt = ?, actionRemarks = ?,
           approvalType = ?, approvedAmount = ?, paymentStatus = ?
       WHERE id = ? AND status = 'Pending Approval'`,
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
    if (!result || result.affectedRows === 0) {
      const err = new Error('Advance request has already been processed.');
      err.statusCode = 409;
      throw err;
    }
    return this.getById(id);
  },

  async recordPayout(id, { paymentMode, paymentReference, paymentRemarks, paidBy }) {
    const existing = await this.getById(id);
    if (!existing) {
      const err = new Error('Advance request not found');
      err.statusCode = 404;
      throw err;
    }
    if (existing.status !== 'Approved') {
      const err = new Error('Only Approved advance requests can be disbursed.');
      err.statusCode = 409;
      throw err;
    }
    if (existing.paymentStatus === 'Paid') {
      const err = new Error('Advance payout has already been recorded.');
      err.statusCode = 409;
      throw err;
    }
    const result = await query(
      `UPDATE advance_amounts
       SET paymentStatus = 'Paid', paymentMode = ?, paymentReference = ?, paymentRemarks = ?, paidBy = ?, paidAt = ?
       WHERE id = ? AND status = 'Approved' AND (paymentStatus IS NULL OR paymentStatus != 'Paid')`,
      [
        paymentMode,
        paymentReference || null,
        paymentRemarks || null,
        paidBy || 'Ops',
        new Date().toISOString(),
        id
      ]
    );
    if (!result || result.affectedRows === 0) {
      const err = new Error('Advance payout has already been recorded or status changed.');
      err.statusCode = 409;
      throw err;
    }
    return this.getById(id);
  },

  async delete(id) {
    await query(`DELETE FROM advance_amounts WHERE id = ?`, [id]);
    return true;
  }
};

module.exports = advanceModel;
