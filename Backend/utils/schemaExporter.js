const fs = require('fs');
const path = require('path');
const { query, pool } = require('../config/db');

const PREFERRED_TABLE_ORDER = [
  'users',
  'customers',
  'new_database',
  'old_database',
  'customer_documents',
  'customer_services',
  'bank_logins',
  'assign_leads',
  'calls',
  'attendance',
  'leaves',
  'attendance_regularizations',
  'advance_amounts',
  'resignations',
  'performance_cases',
  'holidays',
  'notifications'
];

/**
 * Exports the active MySQL database DDL (`CREATE DATABASE`, all `CREATE TABLE IF NOT EXISTS`,
 * and default admin seed) into Backend/schema.sql whenever schema initialization or upgrades run.
 */
async function exportSchemaSql(outputPath = path.join(__dirname, '../schema.sql')) {
  const dbName = process.env.DB_NAME || 'rajalakshmy_crm';
  const rawTables = await query('SHOW TABLES');
  const tableNames = rawTables.map(row => Object.values(row)[0]).filter(Boolean);

  const orderedTables = [
    ...PREFERRED_TABLE_ORDER.filter(t => tableNames.includes(t)),
    ...tableNames.filter(t => !PREFERRED_TABLE_ORDER.includes(t)).sort()
  ];

  const blocks = [];
  for (const table of orderedTables) {
    const res = await query(`SHOW CREATE TABLE \`${table}\``);
    let createSql = res?.[0]?.['Create Table'] || '';
    if (!createSql) continue;

    createSql = createSql
      .replace(/^CREATE TABLE `/i, 'CREATE TABLE IF NOT EXISTS `')
      .replace(/\s+AUTO_INCREMENT=\d+/gi, '');

    blocks.push(`-- --------------------------------------------------------\n-- Table structure for \`${table}\`\n-- --------------------------------------------------------\n${createSql};`);
  }

  const header = [
    `-- Rajalakshmy Associates CRM - MySQL Database Schema`,
    `-- Database: \`${dbName}\``,
    `-- Auto-synchronized by Backend/utils/schemaExporter.js (schemaUpgrade / initDb)`,
    ``,
    `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
    `USE \`${dbName}\`;`,
    ``,
    `SET FOREIGN_KEY_CHECKS = 0;`,
    ``
  ].join('\n');

  const footer = [
    ``,
    `-- Default Admin Account (no mock data)`,
    `INSERT IGNORE INTO \`users\` (\`id\`, \`name\`, \`role\`, \`title\`, \`department\`, \`email\`, \`mobile\`, \`location\`, \`status\`, \`password\`)`,
    `VALUES ('admin', 'Admin', 'Admin', 'System Administrator', 'Administration', 'admin@rajalakshmy.com', '+91 9840111001', 'Chennai Head Office', 'Active', 'admin123');`,
    ``,
    `SET FOREIGN_KEY_CHECKS = 1;`,
    ``
  ].join('\n');

  const fullSql = `${header}\n${blocks.join('\n\n')}\n${footer}`;

  // Skip writing if identical so file timestamps don't churn unnecessarily
  try {
    if (fs.existsSync(outputPath) && fs.readFileSync(outputPath, 'utf8') === fullSql) {
      return { updated: false, path: outputPath, tableCount: orderedTables.length };
    }
  } catch {}

  fs.writeFileSync(outputPath, fullSql, 'utf8');
  console.log(`[Schema Exporter] Updated ${path.basename(outputPath)} (${orderedTables.length} tables)`);
  return { updated: true, path: outputPath, tableCount: orderedTables.length };
}

if (require.main === module) {
  exportSchemaSql()
    .then((res) => {
      console.log(`Generated schema.sql (${res.tableCount} tables) at ${res.path}`);
      return pool.end();
    })
    .catch(async (err) => {
      console.error('Failed to generate schema.sql:', err.message);
      await pool.end().catch(() => {});
      process.exit(1);
    });
}

module.exports = { exportSchemaSql };
