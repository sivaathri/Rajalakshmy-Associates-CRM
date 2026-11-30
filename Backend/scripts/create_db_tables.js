const { query } = require('../config/db');

async function createDatabaseTables() {
  console.log('Creating old_database and new_database tables...');

  // 1. Create new_database table
  await query(`
    CREATE TABLE IF NOT EXISTS new_database (
      id VARCHAR(50) PRIMARY KEY,
      name VARCHAR(150) NOT NULL,
      mobile VARCHAR(30) NOT NULL,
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
      INDEX idx_new_customerType (customerType)
    ) ENGINE=InnoDB;
  `);
  console.log('Table "new_database" created or confirmed.');

  // 2. Create old_database table
  await query(`
    CREATE TABLE IF NOT EXISTS old_database (
      id VARCHAR(50) PRIMARY KEY,
      customerId VARCHAR(50),
      isCustomer BOOLEAN DEFAULT FALSE,
      name VARCHAR(150) NOT NULL,
      mobile VARCHAR(30) NOT NULL,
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
      INDEX idx_old_customerType (customerType)
    ) ENGINE=InnoDB;
  `);
  console.log('Table "old_database" created or confirmed.');

  console.log('Migration completed successfully.');
  process.exit(0);
}

createDatabaseTables().catch(err => {
  console.error('Error creating database tables:', err);
  process.exit(1);
});
