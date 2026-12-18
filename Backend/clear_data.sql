-- Rajalakshmy Associates CRM - Clear Business & HR Data
-- Synchronized with Backend/schema.sql (keeps the `users` table untouched)

USE `rajalakshmy_crm`;

SET FOREIGN_KEY_CHECKS = 0;

-- Customer & Database tables
TRUNCATE TABLE `customers`;
TRUNCATE TABLE `new_database`;
TRUNCATE TABLE `old_database`;
TRUNCATE TABLE `customer_documents`;
TRUNCATE TABLE `customer_services`;

-- Operational / Sales tables
TRUNCATE TABLE `bank_logins`;
TRUNCATE TABLE `assign_leads`;
TRUNCATE TABLE `calls`;

-- HR / Attendance / Payroll tables
TRUNCATE TABLE `attendance`;
TRUNCATE TABLE `leaves`;
TRUNCATE TABLE `attendance_regularizations`;
TRUNCATE TABLE `advance_amounts`;
TRUNCATE TABLE `resignations`;
TRUNCATE TABLE `performance_cases`;
TRUNCATE TABLE `holidays`;
TRUNCATE TABLE `user_documents`;

-- System Notifications
TRUNCATE TABLE `notifications`;

-- Optional: uncomment below to clear all staff accounts except root `admin`
-- DELETE FROM `users` WHERE `id` != 'admin';
-- UPDATE `users` SET `active_session_id` = NULL;

SET FOREIGN_KEY_CHECKS = 1;
