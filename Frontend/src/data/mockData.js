// Baseline configuration and core system accounts for Rajalakshmy Associates CRM
// All mock business data (customers, leads, logins, calls, activities) has been removed.
// Real data is stored directly in the MySQL database (rajalakshmy_crm).

export const INITIAL_EMPLOYEES = [
  {
    id: "admin",
    name: "Admin",
    role: "Admin",
    title: "System Administrator",
    department: "Administration",
    email: "admin@rajalakshmy.com",
    mobile: "+91 9840111001",
    location: "Chennai Head Office",
    status: "Active",
    avatar: "",
    password: "admin123"
  }
];

// Clean empty collections - No mock data
export const INITIAL_CUSTOMERS = [];
export const INITIAL_CALL_HISTORY = [];
export const INITIAL_DAILY_ACTIVITIES = [];
export const INITIAL_PERFORMANCE_CASES = [];
export const INITIAL_RESIGNATIONS = [];
export const INITIAL_ADVANCE_AMOUNTS = [];
export const INITIAL_ATTENDANCE = [];
export const INITIAL_WEBSITE_ENQUIRIES = [];
export const INITIAL_LEADS = [];
export const INITIAL_BANK_LOGINS = [];
export const INITIAL_LEAVES = [];
export const INITIAL_HOLIDAYS = [];
