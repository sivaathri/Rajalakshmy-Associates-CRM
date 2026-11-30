// Baseline configuration and core system accounts for Rajalakshmy Associates CRM
// All mock business data (customers, leads, logins, calls, activities) has been removed.
// Real data is stored directly in the MySQL database (rajalakshmy_crm).

export const INITIAL_EMPLOYEES = [
  {
    id: "EMP001",
    name: "Rajesh Kannan",
    role: "Admin",
    title: "Managing Director & Principal Partner",
    department: "Executive Management",
    email: "rajesh.kannan@rajalakshmy.com",
    mobile: "+91 9840111001",
    location: "Chennai Head Office",
    status: "Active",
    avatar: ""
  },
  {
    id: "EMP002",
    name: "Priya Swaminathan",
    role: "Manager",
    title: "General Operations Manager",
    department: "Operations & Administration",
    email: "priya.s@rajalakshmy.com",
    mobile: "+91 9840222002",
    location: "Chennai Head Office",
    status: "Active",
    avatar: ""
  },
  {
    id: "EMP003",
    name: "Karthik Sundaram",
    role: "Ops",
    title: "CRM Database & Ops Executive",
    department: "CRM Operations",
    email: "karthik.s@rajalakshmy.com",
    mobile: "+91 9840333003",
    location: "Chennai Central",
    status: "Active",
    avatar: ""
  },
  {
    id: "EMP004",
    name: "Ananya Subramanian",
    role: "RM",
    title: "Senior Relationship Manager",
    department: "Telecalling & Client Relations",
    email: "ananya.sub@rajalakshmy.com",
    mobile: "+91 9840444004",
    location: "Chennai Branch",
    status: "Active",
    avatar: ""
  },
  {
    id: "EMP005",
    name: "Murugan Velu",
    role: "Sales Manager",
    title: "Field Sales Manager (TN & PY)",
    department: "Business Development",
    email: "murugan.v@rajalakshmy.com",
    mobile: "+91 9840555005",
    location: "Coimbatore Hub",
    status: "Active",
    avatar: ""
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
