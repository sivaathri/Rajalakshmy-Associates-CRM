-- Clears all CRM business & HR data while keeping the `users` table untouched
SET FOREIGN_KEY_CHECKS = 0;

TRUNCATE TABLE `new_database`;
TRUNCATE TABLE `old_database`;
TRUNCATE TABLE `customers`;
TRUNCATE TABLE `customer_documents`;
TRUNCATE TABLE `customer_services`;
TRUNCATE TABLE `calls`;
TRUNCATE TABLE `assign_leads`;
TRUNCATE TABLE `bank_logins`;
TRUNCATE TABLE `attendance`;
TRUNCATE TABLE `attendance_regularizations`;
TRUNCATE TABLE `leaves`;
TRUNCATE TABLE `advance_amounts`;
TRUNCATE TABLE `resignations`;
TRUNCATE TABLE `performance_cases`;
-- Optional: uncomment the next line only if you also want to clear declared company holidays
-- TRUNCATE TABLE `holidays`;

SET FOREIGN_KEY_CHECKS = 1;
