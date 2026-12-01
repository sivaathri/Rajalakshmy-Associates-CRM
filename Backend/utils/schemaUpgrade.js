const { query } = require('../config/db');

async function columnExists(dbName, tableName, columnName) {
  const rows = await query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [dbName, tableName, columnName]
  );
  return rows.length > 0;
}

async function ensureColumn(dbName, tableName, columnName, definition) {
  const exists = await columnExists(dbName, tableName, columnName);
  if (!exists) {
    await query(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
    console.log(`[Schema Upgrade] Added column "${columnName}" to "${tableName}"`);
  }
}

async function ensureSchemaUpgrades() {
  const dbName = process.env.DB_NAME || 'rajalakshmy_crm';
  try {
    // 1. Ensure databaseId mapping column across customers, calls, leads, bank_logins, docs, services
    await ensureColumn(dbName, 'users', 'active_session_id', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'customers', 'databaseId', 'VARCHAR(50) NULL AFTER customerId');
    await ensureColumn(dbName, 'calls', 'databaseId', 'VARCHAR(50) NULL AFTER id');
    await ensureColumn(dbName, 'leads', 'databaseId', 'VARCHAR(50) NULL AFTER id');
    await ensureColumn(dbName, 'bank_logins', 'databaseId', 'VARCHAR(50) NULL AFTER id');
    await ensureColumn(dbName, 'customer_documents', 'databaseId', 'VARCHAR(50) NULL AFTER customerId');
    await ensureColumn(dbName, 'customer_services', 'databaseId', 'VARCHAR(50) NULL AFTER customerId');

    // 2. Ensure bank_logins full persistence columns
    await ensureColumn(dbName, 'bank_logins', 'fileNumber', 'INT DEFAULT 1');
    await ensureColumn(dbName, 'bank_logins', 'bankId', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'bank_logins', 'interestRate', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'dob', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'business', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'bank_logins', 'city', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'bank_logins', 'lastUpdateDate', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'createdByRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'assignedToRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'submittedByName', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'bank_logins', 'updates', 'LONGTEXT NULL');
    await ensureColumn(dbName, 'bank_logins', 'disbursementDetails', 'LONGTEXT NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectionRemarks', 'TEXT NULL');

    // 3. Ensure leads extra columns for telecalling/lead persistence
    await ensureColumn(dbName, 'leads', 'databaseType', 'VARCHAR(30) NULL');
    await ensureColumn(dbName, 'leads', 'customerType', 'VARCHAR(30) NULL');
    await ensureColumn(dbName, 'leads', 'source', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'leads', 'referenceFrom', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'leads', 'requiredService', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'leads', 'estimatedAmount', 'DECIMAL(15,2) DEFAULT 0');
    await ensureColumn(dbName, 'leads', 'remarks', 'TEXT NULL');
    await ensureColumn(dbName, 'leads', 'assignedToRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'leads', 'originalRmRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'leads', 'actionedBy', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'leads', 'actionedByName', 'VARCHAR(150) NULL');
  } catch (err) {
    console.warn('[Schema Upgrade] Warning during schema check:', err.message);
  }
}

module.exports = { ensureSchemaUpgrades };
