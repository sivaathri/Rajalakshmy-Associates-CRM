-- Rajalakshmy Associates CRM - MySQL Database Schema
-- Database: `rajalakshmy_crm`
-- Auto-synchronized by Backend/utils/schemaExporter.js (schemaUpgrade / initDb)

CREATE DATABASE IF NOT EXISTS `rajalakshmy_crm` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `rajalakshmy_crm`;

SET FOREIGN_KEY_CHECKS = 0;

-- --------------------------------------------------------
-- Table structure for `users`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id` varchar(50) NOT NULL,
  `name` varchar(150) NOT NULL,
  `role` varchar(50) NOT NULL,
  `title` varchar(150) DEFAULT NULL,
  `department` varchar(100) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `mobile` varchar(30) DEFAULT NULL,
  `location` varchar(100) DEFAULT NULL,
  `status` varchar(30) DEFAULT 'Active',
  `resignationDate` varchar(50) DEFAULT NULL,
  `avatar` longtext DEFAULT NULL,
  `password` varchar(255) DEFAULT 'password123',
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `avatar_data` longblob DEFAULT NULL,
  `avatar_mimetype` varchar(100) DEFAULT 'image/jpeg',
  `active_session_id` varchar(100) DEFAULT NULL,
  `dob` varchar(50) DEFAULT NULL,
  `address` text DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `customers`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `customers` (
  `id` varchar(50) NOT NULL,
  `customerId` varchar(50) DEFAULT NULL,
  `databaseId` varchar(50) DEFAULT NULL,
  `isCustomer` tinyint(1) DEFAULT 1,
  `name` varchar(150) NOT NULL,
  `mobile` varchar(30) NOT NULL,
  `mobile10` varchar(10) DEFAULT NULL,
  `altMobile` varchar(30) DEFAULT NULL,
  `dob` varchar(30) DEFAULT NULL,
  `panNumber` varchar(30) DEFAULT NULL,
  `business` varchar(150) DEFAULT NULL,
  `city` varchar(100) DEFAULT NULL,
  `state` varchar(100) DEFAULT 'Tamil Nadu',
  `address` text DEFAULT NULL,
  `customerType` varchar(30) DEFAULT 'known',
  `databaseType` varchar(30) DEFAULT 'old',
  `source` varchar(100) DEFAULT NULL,
  `assignedTo` varchar(50) DEFAULT NULL,
  `assignedName` varchar(150) DEFAULT NULL,
  `callingStatus` varchar(50) DEFAULT 'Fresh',
  `lastCallDate` varchar(50) DEFAULT NULL,
  `nextCallDate` varchar(50) DEFAULT NULL,
  `remarks` text DEFAULT NULL,
  `reminderRemark` text DEFAULT NULL,
  `reminderDate` varchar(50) DEFAULT NULL,
  `reminderTime` varchar(50) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `submittedBy` varchar(50) DEFAULT NULL,
  `submittedByName` varchar(150) DEFAULT NULL,
  `referenceFrom` varchar(150) DEFAULT NULL,
  `docCollectionStatus` varchar(80) DEFAULT NULL,
  `actionedBy` varchar(50) DEFAULT NULL,
  `actionedByName` varchar(150) DEFAULT NULL,
  `lastActionedBy` varchar(50) DEFAULT NULL,
  `lastActionedByName` varchar(150) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_mobile` (`mobile`),
  KEY `idx_db_type` (`databaseType`),
  KEY `idx_cust_type` (`customerType`),
  KEY `idx_cust_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `new_database`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `new_database` (
  `id` varchar(50) NOT NULL,
  `name` varchar(150) NOT NULL,
  `mobile` varchar(30) NOT NULL,
  `mobile10` varchar(10) DEFAULT NULL,
  `business` varchar(150) DEFAULT NULL,
  `customerType` varchar(30) DEFAULT 'known',
  `contactType` varchar(50) DEFAULT 'Known Contact',
  `source` varchar(100) NOT NULL,
  `referenceFrom` varchar(150) DEFAULT NULL,
  `location` varchar(100) DEFAULT NULL,
  `submittedBy` varchar(50) NOT NULL,
  `submittedByName` varchar(150) DEFAULT NULL,
  `submissionDate` varchar(50) NOT NULL,
  `submissionTime` varchar(50) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `docCollectionStatus` varchar(80) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_mobile` (`mobile`),
  KEY `idx_customerType` (`customerType`),
  KEY `idx_new_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `old_database`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `old_database` (
  `id` varchar(50) NOT NULL,
  `customerId` varchar(50) DEFAULT NULL,
  `isCustomer` tinyint(1) DEFAULT 0,
  `name` varchar(150) NOT NULL,
  `mobile` varchar(30) NOT NULL,
  `mobile10` varchar(10) DEFAULT NULL,
  `altMobile` varchar(30) DEFAULT NULL,
  `dob` varchar(30) DEFAULT NULL,
  `panNumber` varchar(30) DEFAULT NULL,
  `business` varchar(150) DEFAULT NULL,
  `city` varchar(100) DEFAULT NULL,
  `state` varchar(100) DEFAULT 'Tamil Nadu',
  `address` text DEFAULT NULL,
  `customerType` varchar(30) DEFAULT 'known',
  `contactType` varchar(50) DEFAULT 'Known Contact',
  `databaseType` varchar(30) DEFAULT 'old',
  `source` varchar(100) DEFAULT NULL,
  `referenceFrom` varchar(150) DEFAULT NULL,
  `location` varchar(100) DEFAULT NULL,
  `submittedBy` varchar(50) DEFAULT NULL,
  `submittedByName` varchar(150) DEFAULT NULL,
  `submissionDate` varchar(50) DEFAULT NULL,
  `submissionTime` varchar(50) DEFAULT NULL,
  `assignedTo` varchar(50) DEFAULT NULL,
  `assignedName` varchar(150) DEFAULT NULL,
  `callingStatus` varchar(50) DEFAULT 'Pending',
  `lastCallDate` varchar(50) DEFAULT NULL,
  `nextCallDate` varchar(50) DEFAULT NULL,
  `remarks` text DEFAULT NULL,
  `reminderRemark` text DEFAULT NULL,
  `reminderDate` varchar(50) DEFAULT NULL,
  `reminderTime` varchar(50) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `docCollectionStatus` varchar(80) DEFAULT NULL,
  `actionedBy` varchar(50) DEFAULT NULL,
  `actionedByName` varchar(150) DEFAULT NULL,
  `lastActionedBy` varchar(50) DEFAULT NULL,
  `lastActionedByName` varchar(150) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_old_mobile` (`mobile`),
  KEY `idx_old_customerType` (`customerType`),
  KEY `idx_old_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `customer_documents`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `customer_documents` (
  `id` varchar(50) NOT NULL,
  `customerId` varchar(50) NOT NULL,
  `databaseId` varchar(50) DEFAULT NULL,
  `category` varchar(100) DEFAULT NULL,
  `name` varchar(255) NOT NULL,
  `docTitle` varchar(255) DEFAULT NULL,
  `size` varchar(50) DEFAULT NULL,
  `mimeType` varchar(120) DEFAULT NULL,
  `compression` varchar(20) DEFAULT NULL,
  `uploadDate` varchar(50) DEFAULT NULL,
  `url` text DEFAULT NULL,
  `fileData` longblob DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_cust_docs` (`customerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `customer_services`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `customer_services` (
  `id` varchar(50) NOT NULL,
  `customerId` varchar(50) NOT NULL,
  `databaseId` varchar(50) DEFAULT NULL,
  `serviceName` varchar(200) NOT NULL,
  `status` varchar(50) DEFAULT 'In Review',
  `requestDate` varchar(50) DEFAULT NULL,
  `details` text DEFAULT NULL,
  `remarks` text DEFAULT NULL,
  `createdBy` varchar(50) DEFAULT NULL,
  `createdByName` varchar(150) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_cust_services` (`customerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `bank_logins`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `bank_logins` (
  `id` varchar(50) NOT NULL,
  `databaseId` varchar(50) DEFAULT NULL,
  `customerId` varchar(50) DEFAULT NULL,
  `customerName` varchar(150) DEFAULT NULL,
  `mobile` varchar(30) DEFAULT NULL,
  `mobile10` varchar(10) DEFAULT NULL,
  `loanType` varchar(100) DEFAULT NULL,
  `loanAmount` varchar(50) DEFAULT NULL,
  `bankName` varchar(150) DEFAULT NULL,
  `branch` varchar(150) DEFAULT NULL,
  `status` varchar(50) DEFAULT 'In Progress',
  `remarks` text DEFAULT NULL,
  `nextFollowUpDate` varchar(50) DEFAULT NULL,
  `loginDate` varchar(50) DEFAULT NULL,
  `createdBy` varchar(50) DEFAULT NULL,
  `createdByName` varchar(150) DEFAULT NULL,
  `assignedRMId` varchar(50) DEFAULT NULL,
  `assignedRMName` varchar(150) DEFAULT NULL,
  `submittedBy` varchar(50) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `fileNumber` int(11) DEFAULT 1,
  `bankId` varchar(100) DEFAULT NULL,
  `interestRate` varchar(50) DEFAULT NULL,
  `dob` varchar(50) DEFAULT NULL,
  `business` varchar(150) DEFAULT NULL,
  `city` varchar(100) DEFAULT NULL,
  `lastUpdateDate` varchar(50) DEFAULT NULL,
  `createdByRole` varchar(50) DEFAULT NULL,
  `assignedToRole` varchar(50) DEFAULT NULL,
  `submittedByName` varchar(150) DEFAULT NULL,
  `updates` longtext DEFAULT NULL,
  `disbursementDetails` longtext DEFAULT NULL,
  `rejectionRemarks` text DEFAULT NULL,
  `address` text DEFAULT NULL,
  `rejectedById` varchar(50) DEFAULT NULL,
  `rejectedByName` varchar(150) DEFAULT NULL,
  `rejectedByRole` varchar(50) DEFAULT NULL,
  `rejectedDate` varchar(50) DEFAULT NULL,
  `rejectedTime` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_bank_mob` (`mobile`),
  KEY `idx_bank_logins_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `assign_leads`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `assign_leads` (
  `id` varchar(50) NOT NULL,
  `databaseId` varchar(50) DEFAULT NULL,
  `customerId` varchar(50) DEFAULT NULL,
  `customerName` varchar(150) DEFAULT NULL,
  `mobile` varchar(30) DEFAULT NULL,
  `mobile10` varchar(10) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `city` varchar(100) DEFAULT NULL,
  `business` varchar(150) DEFAULT NULL,
  `assignmentType` varchar(50) DEFAULT NULL,
  `docCollectionAssigneeId` varchar(50) DEFAULT NULL,
  `docCollectionAssigneeName` varchar(150) DEFAULT NULL,
  `docCollectionAssignedById` varchar(50) DEFAULT NULL,
  `docCollectionAssignedByName` varchar(150) DEFAULT NULL,
  `docCollectionAssignedAt` varchar(50) DEFAULT NULL,
  `docCollectionStatus` varchar(50) DEFAULT NULL,
  `docCollectionNote` text DEFAULT NULL,
  `assignedToId` varchar(50) DEFAULT NULL,
  `assignedToName` varchar(150) DEFAULT NULL,
  `assignedById` varchar(50) DEFAULT NULL,
  `assignedByName` varchar(150) DEFAULT NULL,
  `assignedAt` varchar(50) DEFAULT NULL,
  `originalRmId` varchar(50) DEFAULT NULL,
  `originalRmName` varchar(150) DEFAULT NULL,
  `originalRmMobile` varchar(50) DEFAULT NULL,
  `status` varchar(50) DEFAULT 'New',
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `databaseType` varchar(30) DEFAULT NULL,
  `customerType` varchar(30) DEFAULT NULL,
  `source` varchar(100) DEFAULT NULL,
  `referenceFrom` varchar(150) DEFAULT NULL,
  `requiredService` varchar(150) DEFAULT NULL,
  `estimatedAmount` decimal(15,2) DEFAULT 0.00,
  `remarks` text DEFAULT NULL,
  `assignedToRole` varchar(50) DEFAULT NULL,
  `originalRmRole` varchar(50) DEFAULT NULL,
  `actionedBy` varchar(50) DEFAULT NULL,
  `actionedByName` varchar(150) DEFAULT NULL,
  `docCollectedBy` varchar(150) DEFAULT NULL,
  `docCollectedById` varchar(50) DEFAULT NULL,
  `docCollectedAt` varchar(50) DEFAULT NULL,
  `docCollectionCompletionNote` text DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_assign_leads_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `calls`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `calls` (
  `id` varchar(50) NOT NULL,
  `databaseId` varchar(50) DEFAULT NULL,
  `customerId` varchar(50) DEFAULT NULL,
  `customerName` varchar(150) DEFAULT NULL,
  `mobile` varchar(30) DEFAULT NULL,
  `mobile10` varchar(10) DEFAULT NULL,
  `type` varchar(50) DEFAULT NULL,
  `outcome` varchar(100) DEFAULT NULL,
  `remarks` text DEFAULT NULL,
  `reminderDate` varchar(50) DEFAULT NULL,
  `reminderTime` varchar(50) DEFAULT NULL,
  `reminderRemark` text DEFAULT NULL,
  `duration` varchar(50) DEFAULT NULL,
  `calledAt` varchar(50) DEFAULT NULL,
  `callerId` varchar(50) DEFAULT NULL,
  `callerName` varchar(150) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_calls_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `attendance`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attendance` (
  `id` varchar(50) NOT NULL,
  `employeeId` varchar(50) NOT NULL,
  `employeeName` varchar(150) NOT NULL,
  `employeeRole` varchar(50) DEFAULT NULL,
  `date` varchar(50) NOT NULL,
  `inTime` varchar(50) DEFAULT NULL,
  `inTimestamp` bigint(20) DEFAULT NULL,
  `outTime` varchar(50) DEFAULT NULL,
  `outTimestamp` bigint(20) DEFAULT NULL,
  `status` varchar(50) DEFAULT 'Present',
  `remarks` text DEFAULT NULL,
  `method` varchar(50) DEFAULT 'Manual Web Punch',
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_att_date` (`date`),
  KEY `idx_att_emp` (`employeeId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `leaves`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `leaves` (
  `id` varchar(50) NOT NULL,
  `employeeId` varchar(50) NOT NULL,
  `employeeName` varchar(150) NOT NULL,
  `employeeRole` varchar(50) DEFAULT NULL,
  `leaveType` varchar(100) NOT NULL,
  `startDate` varchar(50) NOT NULL,
  `endDate` varchar(50) DEFAULT NULL,
  `duration` varchar(50) DEFAULT NULL,
  `reason` text DEFAULT NULL,
  `status` varchar(50) DEFAULT 'Pending Approval',
  `appliedOn` varchar(50) DEFAULT NULL,
  `actionedBy` varchar(150) DEFAULT NULL,
  `actionedAt` varchar(50) DEFAULT NULL,
  `actionRemarks` text DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `daysCount` decimal(5,2) DEFAULT NULL,
  `isHalfDay` tinyint(1) DEFAULT 0,
  `halfDaySession` varchar(40) DEFAULT NULL,
  `requestedAt` varchar(60) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `attendance_regularizations`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attendance_regularizations` (
  `id` varchar(50) NOT NULL,
  `employeeId` varchar(50) NOT NULL,
  `employeeName` varchar(150) NOT NULL,
  `employeeRole` varchar(50) DEFAULT NULL,
  `missedDate` varchar(50) NOT NULL,
  `formattedDate` varchar(50) DEFAULT NULL,
  `reason` varchar(100) NOT NULL,
  `remarks` text DEFAULT NULL,
  `status` varchar(50) DEFAULT 'Pending Approval',
  `requestedAt` varchar(50) DEFAULT NULL,
  `actionedBy` varchar(150) DEFAULT NULL,
  `actionedAt` varchar(50) DEFAULT NULL,
  `actionRemarks` text DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `advance_amounts`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `advance_amounts` (
  `id` varchar(50) NOT NULL,
  `employeeId` varchar(50) NOT NULL,
  `employeeName` varchar(150) NOT NULL,
  `employeeRole` varchar(50) DEFAULT NULL,
  `requestedAmount` decimal(12,2) NOT NULL,
  `reason` text DEFAULT NULL,
  `neededByDate` varchar(50) DEFAULT NULL,
  `status` varchar(50) DEFAULT 'Pending Approval',
  `requestDate` varchar(50) DEFAULT NULL,
  `actionedBy` varchar(150) DEFAULT NULL,
  `actionedAt` varchar(50) DEFAULT NULL,
  `actionRemarks` text DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `approvalType` varchar(30) DEFAULT NULL,
  `approvedAmount` decimal(12,2) DEFAULT NULL,
  `paymentStatus` varchar(40) DEFAULT 'Pending Payout',
  `paymentMode` varchar(60) DEFAULT NULL,
  `paymentReference` varchar(150) DEFAULT NULL,
  `paymentRemarks` text DEFAULT NULL,
  `paidBy` varchar(150) DEFAULT NULL,
  `paidAt` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `resignations`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `resignations` (
  `id` varchar(50) NOT NULL,
  `employeeId` varchar(50) NOT NULL,
  `employeeName` varchar(150) NOT NULL,
  `employeeRole` varchar(50) DEFAULT NULL,
  `resignationDate` varchar(50) NOT NULL,
  `expectedLastWorkingDate` varchar(50) DEFAULT NULL,
  `reason` text DEFAULT NULL,
  `status` varchar(50) DEFAULT 'Pending Approval',
  `actionedBy` varchar(150) DEFAULT NULL,
  `actionedAt` varchar(50) DEFAULT NULL,
  `actionRemarks` text DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `performance_cases`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `performance_cases` (
  `id` varchar(50) NOT NULL,
  `employeeId` varchar(50) NOT NULL,
  `employeeName` varchar(150) NOT NULL,
  `employeeRole` varchar(50) DEFAULT NULL,
  `customerName` varchar(150) DEFAULT NULL,
  `customerMobile` varchar(50) DEFAULT NULL,
  `caseType` varchar(100) DEFAULT NULL,
  `caseAmount` decimal(15,2) DEFAULT NULL,
  `bankName` varchar(150) DEFAULT NULL,
  `caseDate` varchar(50) DEFAULT NULL,
  `status` varchar(50) DEFAULT 'Pending Approval',
  `remarks` text DEFAULT NULL,
  `approvalDate` varchar(50) DEFAULT NULL,
  `actionedBy` varchar(150) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  `updatedAt` datetime DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `holidays`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `holidays` (
  `id` varchar(50) NOT NULL,
  `date` varchar(50) NOT NULL,
  `name` varchar(150) NOT NULL,
  `type` varchar(50) DEFAULT 'Public Holiday',
  `description` text DEFAULT NULL,
  `createdBy` varchar(150) DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_holiday_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `notifications`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` varchar(160) NOT NULL,
  `userId` varchar(60) NOT NULL,
  `notifKey` varchar(160) DEFAULT NULL,
  `type` varchar(50) NOT NULL DEFAULT 'info',
  `category` varchar(80) NOT NULL DEFAULT 'General',
  `title` varchar(255) NOT NULL,
  `message` text DEFAULT NULL,
  `link` varchar(255) DEFAULT NULL,
  `customerId` varchar(100) DEFAULT NULL,
  `priority` varchar(20) NOT NULL DEFAULT 'medium',
  `entityType` varchar(50) DEFAULT NULL,
  `entityId` varchar(100) DEFAULT NULL,
  `isRead` tinyint(1) NOT NULL DEFAULT 0,
  `readAt` datetime DEFAULT NULL,
  `isDismissed` tinyint(1) NOT NULL DEFAULT 0,
  `createdAt` datetime NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_user_notif_key` (`userId`,`notifKey`),
  KEY `idx_notif_user_created` (`userId`,`createdAt`),
  KEY `idx_notif_user_read` (`userId`,`isRead`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `user_documents`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `user_documents` (
  `id` varchar(50) NOT NULL,
  `userId` varchar(50) NOT NULL,
  `docName` varchar(255) NOT NULL,
  `fileName` varchar(255) NOT NULL,
  `size` varchar(50) DEFAULT NULL,
  `mimeType` varchar(120) DEFAULT NULL,
  `uploadDate` varchar(50) DEFAULT NULL,
  `uploadedBy` varchar(50) DEFAULT NULL,
  `uploadedByName` varchar(150) DEFAULT NULL,
  `fileData` longblob DEFAULT NULL,
  `createdAt` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_user_docs` (`userId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default Admin Account (no mock data)
INSERT IGNORE INTO `users` (`id`, `name`, `role`, `title`, `department`, `email`, `mobile`, `location`, `status`, `password`)
VALUES ('admin', 'Admin', 'Admin', 'System Administrator', 'Administration', 'admin@rajalakshmy.com', '+91 9840111001', '', 'Active', 'admin123');

SET FOREIGN_KEY_CHECKS = 1;
