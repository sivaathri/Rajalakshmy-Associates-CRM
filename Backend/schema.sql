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
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `department` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `location` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'Active',
  `avatar` longtext COLLATE utf8mb4_unicode_ci,
  `password` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT 'password123',
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `avatar_data` longblob,
  `avatar_mimetype` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'image/jpeg',
  `active_session_id` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `customers`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `customers` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `databaseId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isCustomer` tinyint(1) DEFAULT '1',
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile10` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `altMobile` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dob` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `panNumber` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `city` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'Tamil Nadu',
  `address` text COLLATE utf8mb4_unicode_ci,
  `customerType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'known',
  `databaseType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'old',
  `source` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedTo` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `callingStatus` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Fresh',
  `lastCallDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nextCallDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `reminderRemark` text COLLATE utf8mb4_unicode_ci,
  `reminderDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reminderTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `submittedBy` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submittedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referenceFrom` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionStatus` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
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
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile10` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'known',
  `contactType` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Known Contact',
  `source` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `referenceFrom` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `location` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submittedBy` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `submittedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submissionDate` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `submissionTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `docCollectionStatus` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_mobile` (`mobile`),
  KEY `idx_customerType` (`customerType`),
  KEY `idx_new_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `old_database`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `old_database` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isCustomer` tinyint(1) DEFAULT '0',
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mobile10` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `altMobile` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dob` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `panNumber` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `city` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT 'Tamil Nadu',
  `address` text COLLATE utf8mb4_unicode_ci,
  `customerType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'known',
  `contactType` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Known Contact',
  `databaseType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT 'old',
  `source` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referenceFrom` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `location` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submittedBy` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submittedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submissionDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submissionTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedTo` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `callingStatus` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending',
  `lastCallDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `nextCallDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `reminderRemark` text COLLATE utf8mb4_unicode_ci,
  `reminderDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reminderTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `docCollectionStatus` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_old_mobile` (`mobile`),
  KEY `idx_old_customerType` (`customerType`),
  KEY `idx_old_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `customer_documents`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `customer_documents` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `databaseId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `category` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `docTitle` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `size` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mimeType` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `compression` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `uploadDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `url` text COLLATE utf8mb4_unicode_ci,
  `fileData` longblob,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cust_docs` (`customerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `customer_services`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `customer_services` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `databaseId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `serviceName` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `details` text COLLATE utf8mb4_unicode_ci,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `createdBy` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_cust_services` (`customerId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `bank_logins`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `bank_logins` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `databaseId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile10` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `loanType` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `loanAmount` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `bankName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `branch` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'In Progress',
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `nextFollowUpDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `loginDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdBy` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedRMId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedRMName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submittedBy` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `fileNumber` int DEFAULT '1',
  `bankId` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `interestRate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `dob` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `city` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lastUpdateDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdByRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedToRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `submittedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `updates` longtext COLLATE utf8mb4_unicode_ci,
  `disbursementDetails` longtext COLLATE utf8mb4_unicode_ci,
  `rejectionRemarks` text COLLATE utf8mb4_unicode_ci,
  `address` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  KEY `idx_bank_mob` (`mobile`),
  KEY `idx_bank_logins_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `assign_leads`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `assign_leads` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `databaseId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile10` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `city` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `business` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignmentType` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionAssigneeId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionAssigneeName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionAssignedById` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionAssignedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionAssignedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionStatus` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `docCollectionNote` text COLLATE utf8mb4_unicode_ci,
  `assignedToId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedToName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedById` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `assignedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `originalRmId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `originalRmName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `originalRmMobile` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'New',
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `databaseType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referenceFrom` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `requiredService` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `estimatedAmount` decimal(15,2) DEFAULT '0.00',
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `assignedToRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `originalRmRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedBy` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedByName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_assign_leads_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `calls`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `calls` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `databaseId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `mobile10` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `type` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outcome` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `reminderDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reminderTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reminderRemark` text COLLATE utf8mb4_unicode_ci,
  `duration` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `calledAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `callerId` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `callerName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_calls_mobile10` (`mobile10`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `attendance`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attendance` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `date` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `inTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `inTimestamp` bigint DEFAULT NULL,
  `outTime` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `outTimestamp` bigint DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Present',
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `method` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Manual Web Punch',
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_att_date` (`date`),
  KEY `idx_att_emp` (`employeeId`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `leaves`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `leaves` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `leaveType` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `startDate` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `endDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `duration` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending Approval',
  `appliedOn` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionRemarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `attendance_regularizations`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `attendance_regularizations` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `missedDate` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `formattedDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending Approval',
  `requestedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionRemarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `advance_amounts`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `advance_amounts` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `requestedAmount` decimal(12,2) NOT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci,
  `neededByDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending Approval',
  `requestDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionRemarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `approvalType` varchar(30) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `approvedAmount` decimal(12,2) DEFAULT NULL,
  `paymentStatus` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending Payout',
  `paymentMode` varchar(60) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `paymentReference` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `paymentRemarks` text COLLATE utf8mb4_unicode_ci,
  `paidBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `paidAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `resignations`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `resignations` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `resignationDate` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expectedLastWorkingDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` text COLLATE utf8mb4_unicode_ci,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending Approval',
  `actionedBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedAt` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionRemarks` text COLLATE utf8mb4_unicode_ci,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `performance_cases`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `performance_cases` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeId` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeName` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `employeeRole` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerMobile` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `caseType` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `caseAmount` decimal(15,2) DEFAULT NULL,
  `bankName` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `caseDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Pending Approval',
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `approvalDate` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `actionedBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `holidays`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `holidays` (
  `id` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `date` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT 'Public Holiday',
  `description` text COLLATE utf8mb4_unicode_ci,
  `createdBy` varchar(150) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `createdAt` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_holiday_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------
-- Table structure for `notifications`
-- --------------------------------------------------------
CREATE TABLE IF NOT EXISTS `notifications` (
  `id` varchar(160) COLLATE utf8mb4_unicode_ci NOT NULL,
  `userId` varchar(60) COLLATE utf8mb4_unicode_ci NOT NULL,
  `notifKey` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'info',
  `category` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'General',
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `message` text COLLATE utf8mb4_unicode_ci,
  `link` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customerId` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `priority` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'medium',
  `entityType` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `entityId` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `isRead` tinyint(1) NOT NULL DEFAULT '0',
  `readAt` datetime DEFAULT NULL,
  `isDismissed` tinyint(1) NOT NULL DEFAULT '0',
  `createdAt` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_user_notif_key` (`userId`,`notifKey`),
  KEY `idx_notif_user_created` (`userId`,`createdAt`),
  KEY `idx_notif_user_read` (`userId`,`isRead`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default Admin Account (no mock data)
INSERT IGNORE INTO `users` (`id`, `name`, `role`, `title`, `department`, `email`, `mobile`, `location`, `status`, `password`)
VALUES ('admin', 'Admin', 'Admin', 'System Administrator', 'Administration', 'admin@rajalakshmy.com', '+91 9840111001', 'Chennai Head Office', 'Active', 'admin123');

SET FOREIGN_KEY_CHECKS = 1;
