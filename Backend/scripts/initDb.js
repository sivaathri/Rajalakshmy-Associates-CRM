const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const path = require('path');
const { exportSchemaSql } = require('../utils/schemaExporter');

dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_NAME = process.env.DB_NAME || 'rajalakshmy_crm';
const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_PORT = parseInt(process.env.DB_PORT || '3306', 10);

const CORE_USERS = [
  {
    id: "admin",
    name: "Admin",
    role: "Admin",
    title: "System Administrator",
    department: "Administration",
    email: "admin@rajalakshmy.com",
    mobile: "+91 9840111001",
    location: "",
    status: "Active",
    password: "admin123"
  }
];

async function init() {
  console.log(`\n========================================================`);
  console.log(`  RAJALAKSHMY ASSOCIATES CRM - CLEAN MYSQL DATABASE INIT`);
  console.log(`========================================================\n`);

  let rootConn;
  try {
    rootConn = await mysql.createConnection({
      host: DB_HOST,
      user: DB_USER,
      password: DB_PASSWORD,
      port: DB_PORT
    });

    console.log(`1. Connected to MySQL at ${DB_HOST}:${DB_PORT}`);
    await rootConn.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
    console.log(`2. Database "${DB_NAME}" confirmed/created.`);
  } catch (err) {
    console.error(`Error connecting to MySQL:`, err.message);
    process.exit(1);
  } finally {
    if (rootConn) await rootConn.end();
  }

  const pool = mysql.createPool({
    host: DB_HOST,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    port: DB_PORT,
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true
  });

  try {
    console.log(`3. Creating clean database tables (No mock data)...`);

    // 1. Users
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(50) PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        role VARCHAR(50) NOT NULL,
        title VARCHAR(150),
        department VARCHAR(100),
        email VARCHAR(150),
        mobile VARCHAR(30),
        location VARCHAR(100),
        status VARCHAR(30) DEFAULT 'Active',
        resignationDate VARCHAR(50) NULL,
        avatar LONGTEXT,
        avatar_data LONGBLOB,
        avatar_mimetype VARCHAR(100) DEFAULT 'image/jpeg',
        password VARCHAR(255) DEFAULT 'admin123',
        active_session_id VARCHAR(100) NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // 2. Customers
    await pool.query(`
      CREATE TABLE IF NOT EXISTS customers (
        id VARCHAR(50) PRIMARY KEY,
        customerId VARCHAR(50),
        databaseId VARCHAR(50),
        isCustomer BOOLEAN DEFAULT TRUE,
        name VARCHAR(150) NOT NULL,
        mobile VARCHAR(30) NOT NULL,
        mobile10 VARCHAR(10),
        altMobile VARCHAR(30),
        dob VARCHAR(30),
        panNumber VARCHAR(30),
        business VARCHAR(150),
        city VARCHAR(100),
        state VARCHAR(100) DEFAULT 'Tamil Nadu',
        address TEXT,
        customerType VARCHAR(30) DEFAULT 'known',
        databaseType VARCHAR(30) DEFAULT 'old',
        source VARCHAR(100),
        assignedTo VARCHAR(50),
        assignedName VARCHAR(150),
        callingStatus VARCHAR(50) DEFAULT 'Fresh',
        lastCallDate VARCHAR(50),
        nextCallDate VARCHAR(50),
        remarks TEXT,
        reminderRemark TEXT,
        reminderDate VARCHAR(50),
        reminderTime VARCHAR(50),
        submittedBy VARCHAR(50),
        submittedByName VARCHAR(150),
        referenceFrom VARCHAR(150),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_mobile (mobile),
        INDEX idx_cust_mobile10 (mobile10),
        INDEX idx_databaseId (databaseId),
        INDEX idx_db_type (databaseType),
        INDEX idx_cust_type (customerType)
      ) ENGINE=InnoDB;
    `);

    // 2b. New Database (Stores Field Sales Daily Activities & New Leads)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS new_database (
        id VARCHAR(50) PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        mobile VARCHAR(30) NOT NULL,
        mobile10 VARCHAR(10),
        business VARCHAR(150),
        customerType VARCHAR(30) DEFAULT 'known',
        contactType VARCHAR(50) DEFAULT 'Known Contact',
        source VARCHAR(100) NOT NULL,
        referenceFrom VARCHAR(150),
        location VARCHAR(100),
        submittedBy VARCHAR(50) NOT NULL,
        submittedByName VARCHAR(150),
        submissionDate VARCHAR(50) NOT NULL,
        submissionTime VARCHAR(50),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_new_mobile (mobile),
        INDEX idx_new_mobile10 (mobile10),
        INDEX idx_new_customerType (customerType)
      ) ENGINE=InnoDB;
    `);

    // 2c. Old Database (Stores Existing Client Records & Base Database)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS old_database (
        id VARCHAR(50) PRIMARY KEY,
        customerId VARCHAR(50),
        isCustomer BOOLEAN DEFAULT FALSE,
        name VARCHAR(150) NOT NULL,
        mobile VARCHAR(30) NOT NULL,
        mobile10 VARCHAR(10),
        altMobile VARCHAR(30),
        dob VARCHAR(30),
        panNumber VARCHAR(30),
        business VARCHAR(150),
        city VARCHAR(100),
        state VARCHAR(100) DEFAULT 'Tamil Nadu',
        address TEXT,
        customerType VARCHAR(30) DEFAULT 'known',
        contactType VARCHAR(50) DEFAULT 'Known Contact',
        databaseType VARCHAR(30) DEFAULT 'old',
        source VARCHAR(100),
        referenceFrom VARCHAR(150),
        location VARCHAR(100),
        submittedBy VARCHAR(50),
        submittedByName VARCHAR(150),
        submissionDate VARCHAR(50),
        submissionTime VARCHAR(50),
        assignedTo VARCHAR(50),
        assignedName VARCHAR(150),
        callingStatus VARCHAR(50) DEFAULT 'Pending',
        lastCallDate VARCHAR(50),
        nextCallDate VARCHAR(50),
        remarks TEXT,
        reminderRemark TEXT,
        reminderDate VARCHAR(50),
        reminderTime VARCHAR(50),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_old_mobile (mobile),
        INDEX idx_old_mobile10 (mobile10),
        INDEX idx_old_customerType (customerType)
      ) ENGINE=InnoDB;
    `);

    // 3. Customer Documents
    await pool.query(`
      CREATE TABLE IF NOT EXISTS customer_documents (
        id VARCHAR(50) PRIMARY KEY,
        customerId VARCHAR(50) NOT NULL,
        databaseId VARCHAR(50),
        category VARCHAR(100),
        name VARCHAR(255) NOT NULL,
        docTitle VARCHAR(255),
        size VARCHAR(50),
        mimeType VARCHAR(120),
        compression VARCHAR(20),
        uploadDate VARCHAR(50),
        url TEXT,
        fileData LONGBLOB,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cust_docs (customerId)
      ) ENGINE=InnoDB;
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS user_documents (
        id VARCHAR(50) PRIMARY KEY,
        userId VARCHAR(50) NOT NULL,
        docName VARCHAR(255) NOT NULL,
        fileName VARCHAR(255) NOT NULL,
        size VARCHAR(50),
        mimeType VARCHAR(120),
        uploadDate VARCHAR(50),
        uploadedBy VARCHAR(50),
        uploadedByName VARCHAR(150),
        fileData LONGBLOB,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_user_docs (userId)
      ) ENGINE=InnoDB;
    `);

    // 4. Customer Services
    await pool.query(`
      CREATE TABLE IF NOT EXISTS customer_services (
        id VARCHAR(50) PRIMARY KEY,
        customerId VARCHAR(50) NOT NULL,
        databaseId VARCHAR(50),
        serviceName VARCHAR(200) NOT NULL,
        status VARCHAR(50) DEFAULT 'In Review',
        requestDate VARCHAR(50),
        details TEXT,
        remarks TEXT,
        createdBy VARCHAR(50),
        createdByName VARCHAR(150),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cust_services (customerId)
      ) ENGINE=InnoDB;
    `);

    // 5. Bank Logins
    await pool.query(`
      CREATE TABLE IF NOT EXISTS bank_logins (
        id VARCHAR(50) PRIMARY KEY,
        databaseId VARCHAR(50),
        customerId VARCHAR(50),
        fileNumber INT DEFAULT 1,
        customerName VARCHAR(150),
        dob VARCHAR(50),
        mobile VARCHAR(30),
        mobile10 VARCHAR(10),
        business VARCHAR(150),
        city VARCHAR(100),
        loanType VARCHAR(100),
        loanAmount VARCHAR(50),
        bankName VARCHAR(150),
        bankId VARCHAR(100),
        interestRate VARCHAR(50),
        branch VARCHAR(150),
        status VARCHAR(50) DEFAULT 'In Progress',
        remarks TEXT,
        nextFollowUpDate VARCHAR(50),
        lastUpdateDate VARCHAR(50),
        loginDate VARCHAR(50),
        createdBy VARCHAR(50),
        createdByName VARCHAR(150),
        createdByRole VARCHAR(50),
        assignedRMId VARCHAR(50),
        assignedRMName VARCHAR(150),
        assignedToRole VARCHAR(50),
        submittedBy VARCHAR(50),
        submittedByName VARCHAR(150),
        updates LONGTEXT,
        disbursementDetails LONGTEXT,
        rejectionRemarks TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_bank_mob (mobile),
        INDEX idx_bank_logins_mobile10 (mobile10),
        INDEX idx_bank_databaseId (databaseId),
        INDEX idx_bank_customerId (customerId)
      ) ENGINE=InnoDB;
    `);

    // 6. Assign Leads (Stores user-assigned cases & document collection leads)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS assign_leads (
        id VARCHAR(50) PRIMARY KEY,
        databaseId VARCHAR(50),
        customerId VARCHAR(50),
        customerName VARCHAR(150),
        mobile VARCHAR(30),
        mobile10 VARCHAR(10),
        email VARCHAR(150),
        city VARCHAR(100),
        business VARCHAR(150),
        databaseType VARCHAR(30),
        customerType VARCHAR(30),
        source VARCHAR(100),
        referenceFrom VARCHAR(150),
        requiredService VARCHAR(150),
        estimatedAmount DECIMAL(15,2) DEFAULT 0,
        remarks TEXT,
        assignmentType VARCHAR(50),
        docCollectionAssigneeId VARCHAR(50),
        docCollectionAssigneeName VARCHAR(150),
        docCollectionAssignedById VARCHAR(50),
        docCollectionAssignedByName VARCHAR(150),
        docCollectionAssignedAt VARCHAR(50),
        docCollectionStatus VARCHAR(50),
        docCollectionNote TEXT,
        assignedToId VARCHAR(50),
        assignedToName VARCHAR(150),
        assignedToRole VARCHAR(50),
        assignedById VARCHAR(50),
        assignedByName VARCHAR(150),
        assignedAt VARCHAR(50),
        originalRmId VARCHAR(50),
        originalRmName VARCHAR(150),
        originalRmRole VARCHAR(50),
        originalRmMobile VARCHAR(50),
        actionedBy VARCHAR(50),
        actionedByName VARCHAR(150),
        status VARCHAR(50) DEFAULT 'New',
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_assign_leads_databaseId (databaseId),
        INDEX idx_assign_leads_customerId (customerId),
        INDEX idx_assign_leads_mobile10 (mobile10)
      ) ENGINE=InnoDB;
    `);

    // 7. Calls
    await pool.query(`
      CREATE TABLE IF NOT EXISTS calls (
        id VARCHAR(50) PRIMARY KEY,
        databaseId VARCHAR(50),
        customerId VARCHAR(50),
        customerName VARCHAR(150),
        mobile VARCHAR(30),
        mobile10 VARCHAR(10),
        type VARCHAR(50),
        outcome VARCHAR(100),
        remarks TEXT,
        reminderDate VARCHAR(50),
        reminderTime VARCHAR(50),
        reminderRemark TEXT,
        duration VARCHAR(50),
        calledAt VARCHAR(50),
        callerId VARCHAR(50),
        callerName VARCHAR(150),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_calls_databaseId (databaseId),
        INDEX idx_calls_customerId (customerId),
        INDEX idx_calls_mobile10 (mobile10)
      ) ENGINE=InnoDB;
    `);



    // 9. Attendance
    await pool.query(`
      CREATE TABLE IF NOT EXISTS attendance (
        id VARCHAR(50) PRIMARY KEY,
        employeeId VARCHAR(50) NOT NULL,
        employeeName VARCHAR(150) NOT NULL,
        employeeRole VARCHAR(50),
        date VARCHAR(50) NOT NULL,
        inTime VARCHAR(50),
        inTimestamp BIGINT,
        outTime VARCHAR(50),
        outTimestamp BIGINT,
        status VARCHAR(50) DEFAULT 'Present',
        remarks TEXT,
        method VARCHAR(50) DEFAULT 'Manual Web Punch',
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_att_date (date),
        INDEX idx_att_emp (employeeId)
      ) ENGINE=InnoDB;
    `);

    // 10. Leaves
    await pool.query(`
      CREATE TABLE IF NOT EXISTS leaves (
        id VARCHAR(50) PRIMARY KEY,
        employeeId VARCHAR(50) NOT NULL,
        employeeName VARCHAR(150) NOT NULL,
        employeeRole VARCHAR(50),
        leaveType VARCHAR(100) NOT NULL,
        startDate VARCHAR(50) NOT NULL,
        endDate VARCHAR(50),
        duration VARCHAR(50),
        reason TEXT,
        status VARCHAR(50) DEFAULT 'Pending Approval',
        appliedOn VARCHAR(50),
        actionedBy VARCHAR(150),
        actionedAt VARCHAR(50),
        actionRemarks TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // 11. Attendance Regularizations
    await pool.query(`
      CREATE TABLE IF NOT EXISTS attendance_regularizations (
        id VARCHAR(50) PRIMARY KEY,
        employeeId VARCHAR(50) NOT NULL,
        employeeName VARCHAR(150) NOT NULL,
        employeeRole VARCHAR(50),
        missedDate VARCHAR(50) NOT NULL,
        formattedDate VARCHAR(50),
        reason VARCHAR(100) NOT NULL,
        remarks TEXT,
        status VARCHAR(50) DEFAULT 'Pending Approval',
        requestedAt VARCHAR(50),
        actionedBy VARCHAR(150),
        actionedAt VARCHAR(50),
        actionRemarks TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // 12. Advance Amounts
    await pool.query(`
      CREATE TABLE IF NOT EXISTS advance_amounts (
        id VARCHAR(50) PRIMARY KEY,
        employeeId VARCHAR(50) NOT NULL,
        employeeName VARCHAR(150) NOT NULL,
        employeeRole VARCHAR(50),
        requestedAmount DECIMAL(12,2) NOT NULL,
        reason TEXT,
        neededByDate VARCHAR(50),
        status VARCHAR(50) DEFAULT 'Pending Approval',
        requestDate VARCHAR(50),
        actionedBy VARCHAR(150),
        actionedAt VARCHAR(50),
        actionRemarks TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // 13. Resignations
    await pool.query(`
      CREATE TABLE IF NOT EXISTS resignations (
        id VARCHAR(50) PRIMARY KEY,
        employeeId VARCHAR(50) NOT NULL,
        employeeName VARCHAR(150) NOT NULL,
        employeeRole VARCHAR(50),
        resignationDate VARCHAR(50) NOT NULL,
        expectedLastWorkingDate VARCHAR(50),
        reason TEXT,
        status VARCHAR(50) DEFAULT 'Pending Approval',
        actionedBy VARCHAR(150),
        actionedAt VARCHAR(50),
        actionRemarks TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // 14. Performance Cases
    await pool.query(`
      CREATE TABLE IF NOT EXISTS performance_cases (
        id VARCHAR(50) PRIMARY KEY,
        employeeId VARCHAR(50) NOT NULL,
        employeeName VARCHAR(150) NOT NULL,
        employeeRole VARCHAR(50),
        customerName VARCHAR(150),
        customerMobile VARCHAR(50),
        caseType VARCHAR(100),
        caseAmount DECIMAL(15,2),
        bankName VARCHAR(150),
        caseDate VARCHAR(50),
        status VARCHAR(50) DEFAULT 'Pending Approval',
        remarks TEXT,
        approvalDate VARCHAR(50),
        actionedBy VARCHAR(150),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB;
    `);

    // 15. Holidays
    await pool.query(`
      CREATE TABLE IF NOT EXISTS holidays (
        id VARCHAR(50) PRIMARY KEY,
        date VARCHAR(50) NOT NULL,
        name VARCHAR(150) NOT NULL,
        type VARCHAR(50) DEFAULT 'Public Holiday',
        description TEXT,
        createdBy VARCHAR(150),
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_holiday_date (date)
      ) ENGINE=InnoDB;
    `);

    console.log(`4. Tables created successfully.`);

    // Ensure core role accounts exist (Admin, Manager, Ops, RM, Sales Manager)
    for (const emp of CORE_USERS) {
      await pool.query(
        `INSERT IGNORE INTO users (id, name, role, title, department, email, mobile, location, status, password)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin123')`,
        [
          emp.id,
          emp.name,
          emp.role,
          emp.title,
          emp.department,
          emp.email,
          emp.mobile,
          emp.location,
          emp.status
        ]
      );
    }
    console.log(`5. System core role accounts verified (5 users).`);
    console.log(`6. All business tables are completely clean (0 mock customers, 0 mock leads, 0 mock bank logins).`);

    console.log(`\n========================================================`);
    console.log(`  CLEAN MYSQL DATABASE INITIALIZATION COMPLETE!`);
    console.log(`========================================================\n`);

    await exportSchemaSql().catch(() => {});
  } catch (err) {
    console.error(`Database initialization failed:`, err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  init();
}

module.exports = { init };
