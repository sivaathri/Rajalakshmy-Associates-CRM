const { query } = require('../config/db');
const { exportSchemaSql } = require('./schemaExporter');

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

async function tableExists(dbName, tableName) {
  const rows = await query(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1`,
    [dbName, tableName]
  );
  return rows.length > 0;
}

async function ensureIndex(dbName, tableName, indexName, columnName) {
  const rows = await query(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [dbName, tableName, indexName]
  );
  if (rows.length === 0) {
    await query(`ALTER TABLE \`${tableName}\` ADD INDEX \`${indexName}\` (\`${columnName}\`)`);
    console.log(`[Schema Upgrade] Added index "${indexName}" on "${tableName}(${columnName})"`);
  }
}

async function backfillMobile10(tableName) {
  const rows = await query(
    `SELECT id, mobile FROM \`${tableName}\` WHERE (mobile10 IS NULL OR mobile10 = '') AND mobile IS NOT NULL AND mobile != ''`
  ).catch(() => []);
  for (const r of rows) {
    const digits = String(r.mobile || '').replace(/\D/g, '');
    const m10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (m10) {
      await query(`UPDATE \`${tableName}\` SET mobile10 = ? WHERE id = ?`, [m10, r.id]).catch(() => {});
    }
  }
}

async function ensureSchemaUpgrades() {
  const dbName = process.env.DB_NAME || 'rajalakshmy_crm';
  try {
    // 0. Rename legacy `leads` table to `assign_leads` if present, and remove non-assigned 'self' rows
    const hasLegacyLeads = await tableExists(dbName, 'leads');
    const hasAssignLeads = await tableExists(dbName, 'assign_leads');
    if (hasLegacyLeads && !hasAssignLeads) {
      await query(`RENAME TABLE \`leads\` TO \`assign_leads\``);
      console.log('[Schema Upgrade] Renamed table "leads" -> "assign_leads"');
    }
    if (hasLegacyLeads || hasAssignLeads) {
      await query(`DELETE FROM \`assign_leads\` WHERE assignmentType = 'self'`).catch(() => {});
    }

    // 1. Ensure databaseId mapping column across customers, calls, assign_leads, bank_logins, docs, services
    await ensureColumn(dbName, 'users', 'active_session_id', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'customers', 'databaseId', 'VARCHAR(50) NULL AFTER customerId');
    await ensureColumn(dbName, 'customers', 'docCollectionStatus', 'VARCHAR(80) NULL');
    await ensureColumn(dbName, 'old_database', 'docCollectionStatus', 'VARCHAR(80) NULL');
    await ensureColumn(dbName, 'new_database', 'docCollectionStatus', 'VARCHAR(80) NULL');
    await ensureColumn(dbName, 'calls', 'databaseId', 'VARCHAR(50) NULL AFTER id');
    await ensureColumn(dbName, 'assign_leads', 'databaseId', 'VARCHAR(50) NULL AFTER id');
    await ensureColumn(dbName, 'bank_logins', 'databaseId', 'VARCHAR(50) NULL AFTER id');
    await ensureColumn(dbName, 'customer_documents', 'databaseId', 'VARCHAR(50) NULL AFTER customerId');
    await ensureColumn(dbName, 'customer_documents', 'mimeType', 'VARCHAR(120) NULL AFTER size');
    await ensureColumn(dbName, 'customer_documents', 'compression', 'VARCHAR(20) NULL AFTER mimeType');
    await ensureColumn(dbName, 'customer_documents', 'fileData', 'LONGBLOB NULL AFTER url');
    await ensureColumn(dbName, 'customer_services', 'databaseId', 'VARCHAR(50) NULL AFTER customerId');
    await ensureColumn(dbName, 'customer_services', 'status', "VARCHAR(50) DEFAULT 'In Review' AFTER serviceName");
    await ensureColumn(dbName, 'customer_services', 'requestDate', 'VARCHAR(50) NULL AFTER status');

    // 2. Ensure bank_logins full persistence columns
    await ensureColumn(dbName, 'bank_logins', 'fileNumber', 'INT DEFAULT 1');
    await ensureColumn(dbName, 'bank_logins', 'bankId', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'bank_logins', 'interestRate', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'dob', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'business', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'bank_logins', 'city', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'bank_logins', 'address', 'TEXT NULL');
    await ensureColumn(dbName, 'bank_logins', 'lastUpdateDate', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'createdByRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'assignedToRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'submittedByName', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'bank_logins', 'updates', 'LONGTEXT NULL');
    await ensureColumn(dbName, 'bank_logins', 'disbursementDetails', 'LONGTEXT NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectionRemarks', 'TEXT NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectedById', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectedByName', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectedByRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectedDate', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'bank_logins', 'rejectedTime', 'VARCHAR(50) NULL');

    // 3. Ensure assign_leads extra columns for user-assigned lead tracking
    await ensureColumn(dbName, 'assign_leads', 'databaseType', 'VARCHAR(30) NULL');
    await ensureColumn(dbName, 'assign_leads', 'customerType', 'VARCHAR(30) NULL');
    await ensureColumn(dbName, 'assign_leads', 'source', 'VARCHAR(100) NULL');
    await ensureColumn(dbName, 'assign_leads', 'referenceFrom', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'assign_leads', 'requiredService', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'assign_leads', 'estimatedAmount', 'DECIMAL(15,2) DEFAULT 0');
    await ensureColumn(dbName, 'assign_leads', 'remarks', 'TEXT NULL');
    await ensureColumn(dbName, 'assign_leads', 'assignedToRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'assign_leads', 'originalRmRole', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'assign_leads', 'actionedBy', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'assign_leads', 'actionedByName', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'assign_leads', 'docCollectedBy', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'assign_leads', 'docCollectedById', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'assign_leads', 'docCollectedAt', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'assign_leads', 'docCollectionCompletionNote', 'TEXT NULL');

    // 3b. Ensure users table has dob, address, and resignationDate columns
    await ensureColumn(dbName, 'users', 'dob', 'VARCHAR(50) NULL');
    await ensureColumn(dbName, 'users', 'address', 'TEXT NULL');
    await ensureColumn(dbName, 'users', 'resignationDate', 'VARCHAR(50) NULL AFTER status');

    // 3c. Ensure customers & old_database persist actionedBy / lastActionedBy call attribution
    for (const tbl of ['customers', 'old_database']) {
      await ensureColumn(dbName, tbl, 'actionedBy', 'VARCHAR(50) NULL');
      await ensureColumn(dbName, tbl, 'actionedByName', 'VARCHAR(150) NULL');
      await ensureColumn(dbName, tbl, 'lastActionedBy', 'VARCHAR(50) NULL');
      await ensureColumn(dbName, tbl, 'lastActionedByName', 'VARCHAR(150) NULL');
    }

    // 3d. Ensure leaves table persists daysCount, isHalfDay, halfDaySession, and requestedAt
    await ensureColumn(dbName, 'leaves', 'daysCount', 'DECIMAL(5,2) NULL');
    await ensureColumn(dbName, 'leaves', 'isHalfDay', 'TINYINT(1) DEFAULT 0');
    await ensureColumn(dbName, 'leaves', 'halfDaySession', 'VARCHAR(40) NULL');
    await ensureColumn(dbName, 'leaves', 'requestedAt', 'VARCHAR(60) NULL');

    // 4. Add normalized & indexed mobile10 column for sub-millisecond duplicate checks across 10+ lakh rows
    await ensureColumn(dbName, 'new_database', 'mobile10', 'VARCHAR(10) NULL AFTER mobile');
    await ensureColumn(dbName, 'old_database', 'mobile10', 'VARCHAR(10) NULL AFTER mobile');
    await ensureColumn(dbName, 'customers', 'mobile10', 'VARCHAR(10) NULL AFTER mobile');
    await ensureColumn(dbName, 'assign_leads', 'mobile10', 'VARCHAR(10) NULL AFTER mobile');
    await ensureColumn(dbName, 'bank_logins', 'mobile10', 'VARCHAR(10) NULL AFTER mobile');
    await ensureColumn(dbName, 'calls', 'mobile10', 'VARCHAR(10) NULL AFTER mobile');

    await ensureIndex(dbName, 'new_database', 'idx_new_mobile10', 'mobile10');
    await ensureIndex(dbName, 'old_database', 'idx_old_mobile10', 'mobile10');
    await ensureIndex(dbName, 'customers', 'idx_cust_mobile10', 'mobile10');
    await ensureIndex(dbName, 'assign_leads', 'idx_assign_leads_mobile10', 'mobile10');
    await ensureIndex(dbName, 'bank_logins', 'idx_bank_logins_mobile10', 'mobile10');
    await ensureIndex(dbName, 'calls', 'idx_calls_mobile10', 'mobile10');

    await Promise.all([
      backfillMobile10('new_database'),
      backfillMobile10('old_database'),
      backfillMobile10('customers'),
      backfillMobile10('assign_leads'),
      backfillMobile10('bank_logins'),
      backfillMobile10('calls')
    ]);

    // 5. Restore original database submitter on customers when converted from new_database / old_database
    for (const srcTable of ['new_database', 'old_database']) {
      await query(
        `UPDATE customers c
         INNER JOIN \`${srcTable}\` s ON (c.databaseId = s.id OR (c.mobile10 IS NOT NULL AND c.mobile10 != '' AND c.mobile10 = s.mobile10))
         SET c.submittedBy = s.submittedBy, c.submittedByName = s.submittedByName
         WHERE s.submittedBy IS NOT NULL AND s.submittedBy != '' AND (c.submittedBy IS NULL OR c.submittedBy != s.submittedBy)`
      ).catch(() => {});
    }

    // 6. Create per-user persistent notifications table
    await query(`
      CREATE TABLE IF NOT EXISTS \`notifications\` (
        \`id\` VARCHAR(160) NOT NULL PRIMARY KEY,
        \`userId\` VARCHAR(60) NOT NULL,
        \`notifKey\` VARCHAR(160) NULL,
        \`type\` VARCHAR(50) NOT NULL DEFAULT 'info',
        \`category\` VARCHAR(80) NOT NULL DEFAULT 'General',
        \`title\` VARCHAR(255) NOT NULL,
        \`message\` TEXT NULL,
        \`link\` VARCHAR(255) NULL,
        \`customerId\` VARCHAR(100) NULL,
        \`priority\` VARCHAR(20) NOT NULL DEFAULT 'medium',
        \`entityType\` VARCHAR(50) NULL,
        \`entityId\` VARCHAR(100) NULL,
        \`isRead\` TINYINT(1) NOT NULL DEFAULT 0,
        \`readAt\` DATETIME NULL,
        \`isDismissed\` TINYINT(1) NOT NULL DEFAULT 0,
        \`createdAt\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY \`uniq_user_notif_key\` (\`userId\`, \`notifKey\`),
        INDEX \`idx_notif_user_created\` (\`userId\`, \`createdAt\`),
        INDEX \`idx_notif_user_read\` (\`userId\`, \`isRead\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await ensureColumn(dbName, 'notifications', 'isDismissed', 'TINYINT(1) NOT NULL DEFAULT 0 AFTER readAt');

    // 7. Ensure advance_amounts supports Full/Partial approval and Ops payout tracking
    await ensureColumn(dbName, 'advance_amounts', 'approvalType', 'VARCHAR(30) NULL');
    await ensureColumn(dbName, 'advance_amounts', 'approvedAmount', 'DECIMAL(12,2) NULL');
    await ensureColumn(dbName, 'advance_amounts', 'paymentStatus', "VARCHAR(40) DEFAULT 'Pending Payout'");
    await ensureColumn(dbName, 'advance_amounts', 'paymentMode', 'VARCHAR(60) NULL');
    await ensureColumn(dbName, 'advance_amounts', 'paymentReference', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'advance_amounts', 'paymentRemarks', 'TEXT NULL');
    await ensureColumn(dbName, 'advance_amounts', 'paidBy', 'VARCHAR(150) NULL');
    await ensureColumn(dbName, 'advance_amounts', 'paidAt', 'VARCHAR(50) NULL');

    await exportSchemaSql().catch((err) => {
      console.warn('[Schema Upgrade] Could not auto-update schema.sql:', err.message);
    });
  } catch (err) {
    console.warn('[Schema Upgrade] Warning during schema check:', err.message);
  }
}

module.exports = { ensureSchemaUpgrades };
