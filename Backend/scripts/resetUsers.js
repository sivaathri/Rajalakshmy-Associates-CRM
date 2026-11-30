const { query } = require('../config/db');

async function resetUsers() {
  console.log('Resetting users table: removing all mock users...');
  await query('DELETE FROM users');
  console.log('All mock users deleted.');

  const defaultAdmin = {
    id: 'admin',
    name: 'Admin',
    role: 'Admin',
    title: 'System Administrator',
    department: 'Administration',
    email: 'admin@rajalakshmy.com',
    mobile: '+91 9840111001',
    location: 'Chennai Head Office',
    status: 'Active',
    password: 'admin123'
  };

  await query(
    `INSERT INTO users (id, name, role, title, department, email, mobile, location, status, password)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      defaultAdmin.id,
      defaultAdmin.name,
      defaultAdmin.role,
      defaultAdmin.title,
      defaultAdmin.department,
      defaultAdmin.email,
      defaultAdmin.mobile,
      defaultAdmin.location,
      defaultAdmin.status,
      defaultAdmin.password
    ]
  );

  console.log('Default admin user auto-created:');
  const rows = await query('SELECT id, name, role, email, status, password FROM users');
  console.table(rows);
}

if (require.main === module) {
  resetUsers()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Failed to reset users:', err);
      process.exit(1);
    });
}

module.exports = { resetUsers };
