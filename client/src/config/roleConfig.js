/**
 * ────────────────────────────────────────────────────────────────
 * Role Configuration — Single Source of Truth
 * ────────────────────────────────────────────────────────────────
 * Supports 3 primary roles:
 * 1. Admin   — Full company security, system control, user & department management.
 * 2. Manager — Department-level credential administration & employee access approvals.
 * 3. Employee— Daily work credentials & requesting access to restricted resources.
 * ────────────────────────────────────────────────────────────────
 */

const ROLES = [
  {
    value: "admin",
    label: "Admin",
    icon: "🛡️",
    accessLevel: "FULL",
    accessLevelLabel: "Full Access",
    badgeColor: "from-purple-500 to-indigo-600",
    badgeBg: "bg-purple-500/10 border-purple-500/30 text-purple-600 dark:text-purple-400",
    accentColor: "#8b5cf6",
    responsibility: "Full company security, system control & user management.",
    vaultAccess: "Complete access to all company credentials & departments.",
    allowSelfRegistration: false,
    canDo: [
      "Manage all users and employees",
      "Create and manage departments",
      "Assign Managers and Employees",
      "Add, edit and delete company credentials",
      "Manage role-based permissions",
      "Assign credentials to departments and employees",
      "Approve or reject access requests",
      "View all company audit logs",
      "Monitor company security activities",
    ],
    cannotDo: ["Cannot self-register (must be assigned by an existing Admin)"],
    dashboardPath: "/dashboard/admin",
    dashboardLabel: "Admin Dashboard",
  },
  {
    value: "manager",
    label: "Manager",
    icon: "👨‍💼",
    accessLevel: "DEPARTMENT",
    accessLevelLabel: "Department Access",
    badgeColor: "from-blue-500 to-cyan-600",
    badgeBg: "bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400",
    accentColor: "#0284c7",
    responsibility: "Department-level credentials & employee access approvals.",
    vaultAccess: "Department-scoped access; strictly restricted from other departments.",
    allowSelfRegistration: true,
    canDo: [
      "View department employees",
      "Manage department credentials",
      "Add and update authorized credentials",
      "Assign credentials to department employees",
      "Review employee access requests",
      "Approve or reject department-level requests",
      "View department activity logs",
    ],
    cannotDo: [
      "Manage Admins or modify other departments' credentials",
      "Access company-wide audit logs",
      "Change company security policies",
    ],
    dashboardPath: "/dashboard/manager",
    dashboardLabel: "Manager Dashboard",
  },
  {
    value: "employee",
    label: "Employee",
    icon: "👤",
    accessLevel: "LIMITED",
    accessLevelLabel: "Limited Access",
    badgeColor: "from-slate-500 to-gray-600",
    badgeBg: "bg-slate-500/10 border-slate-500/30 text-slate-600 dark:text-slate-400",
    accentColor: "#64748b",
    responsibility: "Assigned daily work credentials & access requests.",
    vaultAccess: "Limited to assigned credentials and authorized department resources.",
    allowSelfRegistration: true,
    canDo: [
      "View assigned credentials",
      "Search available credentials",
      "Request access to restricted credentials",
      "View or copy passwords only when authorized (Zero-Trust OTP)",
      "View their own access history",
      "Update their personal profile",
    ],
    cannotDo: [
      "Manage company users or roles",
      "Modify restricted credentials",
      "Approve access requests",
      "Access unassigned company credentials",
    ],
    dashboardPath: "/dashboard/employee",
    dashboardLabel: "Employee Dashboard",
  },
];

/**
 * Get a role config by its value (e.g. "admin", "manager", "employee")
 * Handles legacy aliases ("super_admin" -> "admin", "developer" -> "employee")
 */
export const getRoleByValue = (value) => {
  if (value === "super_admin") return ROLES.find((r) => r.value === "admin") || null;
  if (value === "developer") return ROLES.find((r) => r.value === "employee") || null;
  return ROLES.find((r) => r.value === value) || null;
};

/**
 * Get all role values as a flat array
 */
export const ROLE_VALUES = ROLES.map((r) => r.value);

export default ROLES;
