const { query } = require('../config/db');

const idQueues = new Map();

function withIdLock(key, fn) {
  const k = String(key || 'default');
  const prev = idQueues.get(k) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => fn());
  idQueues.set(k, next);
  next.finally(() => {
    if (idQueues.get(k) === next) {
      idQueues.delete(k);
    }
  });
  return next;
}

/**
 * Generates sequential IDs starting from 1 (e.g., CALL-1, DB-1, RA-CUST-1, LOGIN-1)
 * using numeric CAST so IDs scale cleanly past 1,00,000+ records without collisions.
 */
async function getNextSequentialId(tableName, prefix, extraChecks = []) {
  const queries = [
    { table: tableName, column: 'id' },
    ...extraChecks
  ];

  let maxNum = 0;
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = `^${escapedPrefix}-[0-9]+$`;

  for (const check of queries) {
    try {
      const col = check.column || 'id';
      const rows = await query(
        `SELECT COALESCE(MAX(CAST(SUBSTRING_INDEX(\`${col}\`, '-', -1) AS UNSIGNED)), 0) AS maxNum
         FROM \`${check.table}\`
         WHERE \`${col}\` REGEXP ?`,
        [pattern]
      );
      const val = Number(rows?.[0]?.maxNum || 0);
      if (val > maxNum) {
        maxNum = val;
      }
    } catch {
      // Ignore if optional column or table is not present
    }
  }

  return `${prefix}-${maxNum + 1}`;
}

async function getNextDatabaseId() {
  return getNextSequentialId('new_database', 'DB', [
    { table: 'old_database', column: 'id' },
    { table: 'customers', column: 'databaseId' }
  ]);
}

async function getNextCustomerId() {
  return getNextSequentialId('customers', 'RA-CUST', [
    { table: 'customers', column: 'customerId' },
    { table: 'bank_logins', column: 'customerId' },
    { table: 'old_database', column: 'customerId' },
    { table: 'calls', column: 'customerId' },
    { table: 'assign_leads', column: 'customerId' }
  ]);
}

function clean10Digits(val) {
  const digits = String(val || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

module.exports = {
  withIdLock,
  getNextSequentialId,
  getNextDatabaseId,
  getNextCustomerId,
  clean10Digits
};
