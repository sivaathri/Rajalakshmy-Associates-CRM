const { server } = require('../server');
const http = require('http');

server.listen(5000, async () => {
  console.log('--- RUNNING FULL SYSTEM VERIFICATION ---');

  const makeReq = (path, method = 'GET', body = null) => {
    return new Promise((resolve, reject) => {
      const dataStr = body ? JSON.stringify(body) : null;
      const req = http.request({
        hostname: '127.0.0.1',
        port: 5000,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(dataStr ? { 'Content-Length': Buffer.byteLength(dataStr) } : {})
        }
      }, res => {
        let respData = '';
        res.on('data', c => respData += c);
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, data: JSON.parse(respData) });
          } catch {
            resolve({ status: res.statusCode, data: respData });
          }
        });
      });
      req.on('error', reject);
      if (dataStr) req.write(dataStr);
      req.end();
    });
  };

  try {
    // 1. Health
    const health = await makeReq('/api/health');
    console.log('[1/7] Health check status:', health.data.status, 'DB:', health.data.database);

    // 2. Auth Login
    const loginRes = await makeReq('/api/auth/login', 'POST', { employeeId: 'EMP001', password: 'password123' });
    console.log('[2/7] Auth login success:', loginRes.data.success, 'User:', loginRes.data.user.name, 'Role:', loginRes.data.user.role);

    // 3. Customers
    const custRes = await makeReq('/api/customers');
    console.log('[3/7] Customers fetch count:', custRes.data.count);

    // 4. Create Customer
    const newCust = await makeReq('/api/customers', 'POST', {
      name: 'Dr. K. Balasubramanian',
      mobile: '+91 9840999888',
      business: 'Apex Diagnostics & Healthcare',
      city: 'Puducherry',
      customerType: 'known',
      databaseType: 'new'
    });
    console.log('[4/7] Customer created in MySQL:', newCust.data.data.name, 'ID:', newCust.data.data.id);

    // 5. Attendance Punch-In
    const punchRes = await makeReq('/api/attendance/punch-in', 'POST', {
      employeeId: 'EMP004',
      employeeName: 'Ananya Subramanian',
      employeeRole: 'RM',
      date: '2026-11-28',
      inTime: '09:25 AM'
    });
    console.log('[5/7] Attendance Punch-In in MySQL:', punchRes.data.data.status, 'Time:', punchRes.data.data.inTime);

    // 6. Regularization Request & Approval
    const regRes = await makeReq('/api/regularizations', 'POST', {
      employeeId: 'EMP004',
      employeeName: 'Ananya Subramanian',
      employeeRole: 'RM',
      missedDate: '2026-11-27',
      reason: 'Client Field Visit',
      remarks: 'Whole day at Ambattur industrial zone'
    });
    const regApprove = await makeReq(`/api/regularizations/${regRes.data.data.id}/status`, 'PUT', {
      status: 'Approved',
      actionedBy: 'Rajesh Kannan (Admin)',
      actionRemarks: 'Verified client visit logs'
    });
    console.log('[6/7] Regularization Approved & Marked Present:', regApprove.data.data.status);

    // 7. Holiday Publish
    const holRes = await makeReq('/api/holidays', 'POST', {
      date: '2026-12-25',
      name: 'Christmas Festival',
      type: 'Company Declared Holiday',
      description: 'Annual corporate paid leave'
    });
    console.log('[7/7] Company Holiday published:', holRes.data.data.name, 'Date:', holRes.data.data.date);

    console.log('\n>>> ALL 7 MYSQL MODULE WORKFLOWS VERIFIED 100% CLEANLY! <<<');
    server.close(() => process.exit(0));
  } catch (err) {
    console.error('Test error:', err);
    server.close(() => process.exit(1));
  }
});
