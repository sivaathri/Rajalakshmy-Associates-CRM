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

const initController = {
  async getInitialState(req, res) {
    try {
      const user = req.user;
      const isStaff = user && user.role !== 'Admin' && user.role !== 'Ops';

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
        userModel.getAll(),
        customerModel.getAll(user?.id, user?.role, user?.name),
        isStaff ? query(`SELECT * FROM bank_logins WHERE assignedRMId = ? OR createdBy = ? OR submittedBy = ? ORDER BY createdAt DESC`, [user.id, user.id, user.id]) : bankLoginModel.getAll(),
        isStaff ? query(`SELECT * FROM assign_leads WHERE assignedToId = ? OR docCollectionAssigneeId = ? OR assignedById = ? OR originalRmId = ? ORDER BY createdAt DESC`, [user.id, user.id, user.id, user.id]) : leadModel.getAll(),
        callModel.getAll(user?.id, user?.role),
        isStaff ? query(`SELECT * FROM new_database WHERE submittedBy = ? ORDER BY createdAt DESC`, [user.id]) : dailyActivityModel.getAll(),
        isStaff ? attendanceModel.getByEmployee(user.id) : attendanceModel.getAll(),
        isStaff ? query(`SELECT * FROM leaves WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]) : leaveModel.getAll(),
        isStaff ? query(`SELECT * FROM attendance_regularizations WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]) : regularizationModel.getAll(),
        isStaff ? query(`SELECT * FROM advance_amounts WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]) : advanceModel.getAll(),
        isStaff ? query(`SELECT * FROM resignations WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]) : resignationModel.getAll(),
        isStaff ? query(`SELECT * FROM performance_cases WHERE employeeId = ? ORDER BY createdAt DESC`, [user.id]) : performanceModel.getAll(),
        holidayModel.getAll(),
        user?.id ? notificationModel.syncForUser(user) : Promise.resolve([])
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
      return res.status(500).json({ success: false, message: error.message });
    }
  }
};

module.exports = initController;
