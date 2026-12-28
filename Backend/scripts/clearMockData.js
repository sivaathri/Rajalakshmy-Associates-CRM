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
  if (process.env.NODE_ENV === 'production' && !process.argv.includes('--confirm-clear')) {
    throw new Error('Refusing to clear data in production without --confirm-clear flag.');
  }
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

  const conn = await pool.getConnection();
  try {
    await conn.query('SET FOREIGN_KEY_CHECKS = 0;');

    const tablesToClear = [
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
      'notifications',
      'user_documents'
    ];

    for (const table of tablesToClear) {
      await conn.query(`TRUNCATE TABLE \`${table}\`;`);
      console.log(`   ✓ Cleared table: ${table} (0 records)`);
    }

    await conn.query(`DELETE FROM users WHERE id NOT IN ('admin', 'EMP001', 'EMP002', 'EMP003', 'EMP004', 'EMP005');`);
    console.log(`   ✓ Cleaned users table: kept root admin and core role accounts`);

    console.log(`\n========================================================`);
    console.log(`  ALL MOCK DATA HAS BEEN REMOVED FROM MYSQL SUCCESSFULLY!`);
    console.log(`========================================================\n`);
  } catch (err) {
    console.error('Error clearing mock data:', err);
    process.exitCode = 1;
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1;').catch(() => {});
    conn.release();
    await pool.end();
  }
}

if (require.main === module) {
  clearMockData();
}

module.exports = { clearMockData };
