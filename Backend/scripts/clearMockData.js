const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_NAME = process.env.DB_NAME || 'rajalakshmy_crm';
const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_PORT = parseInt(process.env.DB_PORT || '3306', 10);

async function clearMockData() {
  console.log(`\n========================================================`);
  console.log(`  REMOVING ALL MOCK DATA FROM MYSQL DATABASE "${DB_NAME}"`);
  console.log(`========================================================\n`);

  const pool = mysql.createPool({
    host: DB_HOST,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    port: DB_PORT,
    dateStrings: true
  });

  try {
    // Disable foreign key checks if any
    await pool.query('SET FOREIGN_KEY_CHECKS = 0;');

    // Truncate all mock data tables
    const tablesToClear = [
      'customers',
      'customer_documents',
      'customer_services',
      'bank_logins',
      'assign_leads',
      'calls',
      'daily_activities',
      'attendance',
      'leaves',
      'attendance_regularizations',
      'advance_amounts',
      'resignations',
      'performance_cases',
      'holidays'
    ];

    for (const table of tablesToClear) {
      await pool.query(`TRUNCATE TABLE \`${table}\`;`);
      console.log(`   ✓ Cleared table: ${table} (0 records)`);
    }

    // Keep only core system login accounts, remove all mock/fake employees
    await pool.query(`DELETE FROM users WHERE id NOT IN ('EMP001', 'EMP002', 'EMP003', 'EMP004', 'EMP005');`);
    console.log(`   ✓ Cleaned users table: kept only 5 core role accounts (EMP001 Admin, EMP002 Manager, EMP003 Ops, EMP004 RM, EMP005 Sales Manager)`);

    await pool.query('SET FOREIGN_KEY_CHECKS = 1;');

    console.log(`\n========================================================`);
    console.log(`  ALL MOCK DATA HAS BEEN REMOVED FROM MYSQL SUCCESSFULLY!`);
    console.log(`  Your database is now clean and ready for real data.`);
    console.log(`========================================================\n`);
  } catch (err) {
    console.error('Error clearing mock data:', err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  clearMockData();
}

module.exports = { clearMockData };
