const userModel = require('../models/userModel');
const customerModel = require('../models/customerModel');
const bankLoginModel = require('../models/bankLoginModel');
const leadModel = require('../models/leadModel');
const callModel = require('../models/callModel');
const dailyActivityModel = require('../models/dailyActivityModel');
const attendanceModel = require('../models/attendanceModel');
const leaveModel = require('../models/leaveModel');
const regularizationModel = require('../models/regularizationModel');
const advanceModel = require('../models/advanceModel');
const resignationModel = require('../models/resignationModel');
const performanceModel = require('../models/performanceModel');
const holidayModel = require('../models/holidayModel');
const notificationModel = require('../models/notificationModel');

const { query } = require('../config/db');

const parseJsonSafe = (val, fallback) => {
  if (Array.isArray(val) || (val && typeof val === 'object')) return val;
  if (typeof val === 'string' && val.trim()) {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return fallback;
};

const initController = {
  async getInitialState(req, res) {
    try {
      const user = req.user;
      const roleLower = String(user?.role || '').toLowerCase().trim();
      const isAdminOrOps = roleLower === 'admin' || roleLower === 'ops' || roleLower === 'operations';
      const isGlobalOrManager = ['admin', 'ops', 'operations', 'manager'].includes(roleLower);
      const isPrivilegedUsers = ['admin', 'manager'].includes(roleLower);
      const isBankGlobal = ['admin', 'ops', 'operations', 'manager', 'managing director'].includes(roleLower);
      const isOps = roleLower === 'ops' || roleLower === 'operations';
      const isAdminOrManager = roleLower === 'admin' || roleLower === 'manager';

      const INIT_ROW_LIMIT = Math.max(1, Math.min(50000, parseInt(process.env.INIT_ROW_LIMIT || '5000', 10) || 5000));
      const [
        employees,
        customers,
        bankLogins,
        leads,
        calls,
        dailyActivities,
        attendance,
        leaves,
        regularizations,
        advanceAmounts,
        resignations,
        performanceCases,
        holidays,
        notifications
      ] = await Promise.all([
        userModel.getAll()
          .then(list => (
            isPrivilegedUsers
              ? list
              : (list || []).map(u => (
                  String(u.id) === String(user?.id)
                    ? u
                    : {
                        id: u.id,
                        name: u.name,
                        role: u.role,
                        title: u.title,
                        department: u.department,
                        status: u.status
                      }
                ))
          )),
        customerModel.getAll(user?.id, user?.role, user?.name),
        (user && !isBankGlobal
          ? query(`SELECT * FROM bank_logins WHERE assignedRMId = ? OR createdBy = ? OR submittedBy = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id, user.id, user.id])
              .then(rows => rows.map(row => ({
                ...row,
                loginId: row.id,
                fileNumber: Number(row.fileNumber || 1),
                updates: parseJsonSafe(row.updates, []),
                disbursementDetails: parseJsonSafe(row.disbursementDetails, null)
              })))
          : bankLoginModel.getAll()
        ),
        (user && !isGlobalOrManager
          ? query(`SELECT * FROM assign_leads WHERE assignedToId = ? OR docCollectionAssigneeId = ? OR assignedById = ? OR originalRmId = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id, user.id, user.id, user.id])
          : leadModel.getAll()
        ),
        callModel.getAll(user?.id, user?.role),
        (isOps
          ? Promise.resolve([])
          : (user && !isAdminOrManager
              ? query(`SELECT *, name AS customerName, CONCAT('Master Database - ', IF(customerType = 'unknown', 'Unknown', 'Known')) AS classifiedTo FROM new_database WHERE submittedBy = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id])
              : dailyActivityModel.getAll()
            )
        ),
        (user && !isGlobalOrManager ? attendanceModel.getByEmployee(user.id) : attendanceModel.getAll()),
        (user && !isAdminOrManager
          ? query(`SELECT * FROM leaves WHERE employeeId = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id])
          : leaveModel.getAll()
        ),
        (user && !isAdminOrManager
          ? query(`SELECT * FROM attendance_regularizations WHERE employeeId = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id])
          : regularizationModel.getAll()
        ),
        (user && !isAdminOrManager && !isOps
          ? query(`SELECT * FROM advance_amounts WHERE employeeId = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id])
          : user && isOps
          ? query(`SELECT * FROM advance_amounts WHERE employeeId = ? OR status = 'Approved' ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id])
          : advanceModel.getAll()
        ),
        (user && !isAdminOrManager ? resignationModel.getByEmployee(user.id) : resignationModel.getAll()),
        (user && !isAdminOrOps && !isAdminOrManager
          ? query(`SELECT * FROM performance_cases WHERE employeeId = ? ORDER BY createdAt DESC LIMIT ${INIT_ROW_LIMIT}`, [user.id])
          : performanceModel.getAll()
        ),
        holidayModel.getAll(),
        (user?.id ? notificationModel.syncForUser(user) : Promise.resolve([])).catch(() => [])
      ]);

      return res.json({
        success: true,
        data: {
          employees,
          customers,
          bankLogins,
          leads,
          calls,
          dailyActivities,
          attendance,
          leaves,
          regularizations,
          advanceAmounts,
          resignations,
          performanceCases,
          holidays,
          notifications
        }
      });
    } catch (error) {
      console.error('[Init State Error]', error);
      return res.status(503).json({
        success: false,
        message: 'Service temporarily unavailable while loading workspace data. Please retry.'
      });
    }
  }
};

module.exports = initController;
