const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.join(__dirname, '../.env') });

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'rajalakshmy_crm',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  waitForConnections: true,
  connectionLimit: 30,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 10000,
  dateStrings: true,
  decimalNumbers: true,
  ...(process.env.DB_SSL === 'true'
    ? { ssl: { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } }
    : {})
};

const pool = mysql.createPool(dbConfig);

const query = async (sql, params = []) => {
  const [results] = await pool.execute(sql, params);
  return results;
};

const testConnection = async () => {
  let connection;
  let destroyed = false;
  try {
    connection = await pool.getConnection();
    try {
      const [packetRows] = await connection.query(`SELECT @@max_allowed_packet AS maxPacket`);
      const maxPacket = Number(packetRows?.[0]?.maxPacket || 0);
      if (maxPacket > 0 && maxPacket < 33554432) {
        await connection.query(`SET GLOBAL max_allowed_packet = 67108864`);
        // Destroy old socket only when SET GLOBAL succeeded so subsequent pool connections inherit it
        connection.destroy();
        destroyed = true;
      }
    } catch {
      // Ignore privilege errors on managed hosts
    }
    console.log(`[Database] MySQL connected successfully to database "${dbConfig.database}" on ${dbConfig.host}:${dbConfig.port}`);
    return true;
  } catch (error) {
    console.error(`[Database] MySQL Connection Failed: ${error.message}`);
    return false;
  } finally {
    if (connection && !destroyed) {
      connection.release();
    }
  }
};

module.exports = {
  pool,
  query,
  testConnection,
  dbConfig
};
