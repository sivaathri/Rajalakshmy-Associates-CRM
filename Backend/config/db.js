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
  decimalNumbers: true
};

const pool = mysql.createPool(dbConfig);

const query = async (sql, params = []) => {
  const [results] = await pool.execute(sql, params);
  return results;
};

const testConnection = async () => {
  try {
    const connection = await pool.getConnection();
    try {
      const [packetRows] = await connection.query(`SELECT @@max_allowed_packet AS maxPacket`);
      const maxPacket = Number(packetRows?.[0]?.maxPacket || 0);
      if (maxPacket > 0 && maxPacket < 33554432) {
        await connection.query(`SET GLOBAL max_allowed_packet = 67108864`).catch(() => {});
        // Destroy old socket so subsequent pool connections inherit the updated global packet size
        connection.destroy();
        console.log(`[Database] MySQL connected successfully to database "${dbConfig.database}" on ${dbConfig.host}:${dbConfig.port}`);
        return true;
      }
    } catch (pktErr) {
      // Ignore privilege errors on managed hosts
    }
    console.log(`[Database] MySQL connected successfully to database "${dbConfig.database}" on ${dbConfig.host}:${dbConfig.port}`);
    connection.release();
    return true;
  } catch (error) {
    console.error(`[Database] MySQL Connection Failed: ${error.message}`);
    return false;
  }
};

module.exports = {
  pool,
  query,
  testConnection,
  dbConfig
};
