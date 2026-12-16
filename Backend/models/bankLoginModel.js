const { query } = require('../config/db');
const { getNextSequentialId, clean10Digits } = require('../utils/idGenerator');
const customerModel = require('./customerModel');

const parseJsonSafe = (val, fallback) => {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try {
      return JSON.parse(val);
    } catch {
      return fallback;
    }
  }
  return fallback;
};

const normalizeBankLogin = (row) => {
  if (!row) return row;
  return {
    ...row,
    loginId: row.id,
    fileNumber: Number(row.fileNumber || 1),
    lastUpdateDate: row.lastUpdateDate || row.loginDate || '',
    updates: parseJsonSafe(row.updates, []),
    disbursementDetails: parseJsonSafe(row.disbursementDetails, null)
  };
};

const bankLoginModel = {
  async getAll() {
    const rows = await query(`SELECT * FROM bank_logins ORDER BY createdAt DESC`);
    return rows.map(normalizeBankLogin);
  },

  async getById(id) {
    const rows = await query(`SELECT * FROM bank_logins WHERE id = ? LIMIT 1`, [id]);
    return rows[0] ? normalizeBankLogin(rows[0]) : null;
  },

  async create(item) {
    // 1. ONLY upon Bank Login: generate official RA-CUST-X (starting from 1) and map with databaseId (DB-X)
    const mapped = await customerModel.mapCustomerWithDatabase({
      ...item,
      isCustomer: true,
      name: item.customerName || item.name
    });
    const officialCustomerId = mapped.customerId;
    const mappedDatabaseId = mapped.databaseId;

    // 2. Generate sequential LOGIN-1, LOGIN-2, ... starting from 1
    const id = await getNextSequentialId('bank_logins', 'LOGIN');

    // 3. Determine sequential fileNumber for this customer
    const mob10 = clean10Digits(item.mobile);
    const allLogins = await query(`SELECT id, customerId, mobile, fileNumber FROM bank_logins`).catch(() => []);
    const custExistingLogins = allLogins.filter(b =>
      (b.customerId && b.customerId === officialCustomerId) ||
      (mob10 && clean10Digits(b.mobile) === mob10)
    );
    const maxFileNum = custExistingLogins.reduce((max, l) => Math.max(max, Number(l.fileNumber || 0)), 0);
    const fileNumber = Math.max(maxFileNum + 1, custExistingLogins.length + 1);

    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const w = new Date(Date.now() + IST_OFFSET_MS);
    const todayStr = `${w.getUTCFullYear()}-${String(w.getUTCMonth() + 1).padStart(2, '0')}-${String(w.getUTCDate()).padStart(2, '0')}`;
    const loginDateStr = item.loginDate && /^\d{4}-\d{2}-\d{2}$/.test(String(item.loginDate).slice(0, 10))
      ? String(item.loginDate).slice(0, 10)
      : todayStr;
    const [ly, lm, ld] = loginDateStr.split('-').map(Number);
    const plus2 = new Date(Date.UTC(ly, lm - 1, ld + 2));
    const defaultNextFollowUp = `${plus2.getUTCFullYear()}-${String(plus2.getUTCMonth() + 1).padStart(2, '0')}-${String(plus2.getUTCDate()).padStart(2, '0')}`;
    const updatesJson = Array.isArray(item.updates)
      ? JSON.stringify(item.updates)
      : JSON.stringify([
          {
            id: `UPD-1`,
            date: item.loginDate || todayStr,
            note: item.notes || `File logged in with ${item.bankName || 'Bank'}`,
            updatedBy: item.createdByName || 'RM'
          }
        ]);

    await query(
      `INSERT INTO bank_logins (
        id, databaseId, customerId, fileNumber, customerName, dob, mobile, mobile10, business, city, address,
        loanType, loanAmount, bankName, bankId, interestRate, branch, status, remarks,
        nextFollowUpDate, lastUpdateDate, loginDate, createdBy, createdByName, createdByRole,
        assignedRMId, assignedRMName, assignedToRole, submittedBy, submittedByName,
        updates, disbursementDetails, rejectionRemarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        mappedDatabaseId || null,
        officialCustomerId,
        fileNumber,
        item.customerName || mapped.customer?.name || null,
        item.dob || null,
        item.mobile || mapped.customer?.mobile || null,
        clean10Digits(item.mobile || mapped.customer?.mobile) || null,
        item.business || mapped.customer?.business || null,
        item.city || mapped.customer?.city || null,
        item.address || mapped.customer?.address || null,
        item.loanType || null,
        item.loanAmount || null,
        item.bankName || null,
        item.bankId || null,
        item.interestRate || null,
        item.branch || null,
        item.status || 'In Progress',
        item.remarks || item.notes || null,
        item.nextFollowUpDate || defaultNextFollowUp,
        item.lastUpdateDate || loginDateStr,
        loginDateStr,
        item.createdBy || null,
        item.createdByName || null,
        item.createdByRole || null,
        item.assignedRMId || null,
        item.assignedRMName || null,
        item.assignedToRole || null,
        item.submittedBy || item.createdBy || null,
        item.submittedByName || item.createdByName || null,
        updatesJson,
        item.disbursementDetails ? JSON.stringify(item.disbursementDetails) : null,
        item.rejectionRemarks || null
      ]
    );

    const loginRecord = await this.getById(id);
    return {
      ...loginRecord,
      mappedCustomer: mapped.customer
    };
  },

  async update(id, fields) {
    const allowed = [
      'customerName', 'dob', 'mobile', 'business', 'city', 'address', 'loanType', 'loanAmount',
      'bankName', 'bankId', 'interestRate', 'branch', 'status', 'remarks',
      'nextFollowUpDate', 'lastUpdateDate', 'loginDate', 'assignedRMId', 'assignedRMName',
      'assignedToRole', 'rejectionRemarks', 'rejectedById', 'rejectedByName', 'rejectedByRole',
      'rejectedDate', 'rejectedTime'
    ];
    const updates = [];
    const values = [];

    for (const key of Object.keys(fields)) {
      if (allowed.includes(key)) {
        updates.push(`${key} = ?`);
        values.push(fields[key]);
      } else if (key === 'updates' && fields.updates !== undefined) {
        updates.push(`updates = ?`);
        values.push(typeof fields.updates === 'string' ? fields.updates : JSON.stringify(fields.updates));
      } else if (key === 'disbursementDetails' && fields.disbursementDetails !== undefined) {
        updates.push(`disbursementDetails = ?`);
        values.push(fields.disbursementDetails ? (typeof fields.disbursementDetails === 'string' ? fields.disbursementDetails : JSON.stringify(fields.disbursementDetails)) : null);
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
