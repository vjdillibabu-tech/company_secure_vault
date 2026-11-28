/**
 * ────────────────────────────────────────────────────────────────
 * Role Permissions — Backend Source of Truth
 * ────────────────────────────────────────────────────────────────
 * Defines what each role can access: credential categories,
 * access levels, environments, and form fields.
 * The frontend fetches this config from the API so that UI
 * and backend stay in sync — no client-side overrides.
 * ────────────────────────────────────────────────────────────────
 */

const adminPermissions = {
  categories: [
    { value: "cloud_aws", label: "Cloud / AWS", icon: "☁️" },
    { value: "database", label: "Database", icon: "🗄️" },
    { value: "server_infrastructure", label: "Server / Infrastructure", icon: "🖥️" },
    { value: "admin_account", label: "Admin Account", icon: "🔐" },
    { value: "domain_dns", label: "Domain / DNS", icon: "🌐" },
    { value: "api_keys", label: "API Keys", icon: "🔑" },
    { value: "development", label: "Development", icon: "💻" },
    { value: "production", label: "Production", icon: "🚀" },
    { value: "company_email", label: "Company Email", icon: "📧" },
    { value: "saas_company_tools", label: "SaaS / Company Tools", icon: "🛠️" },
    { value: "payment_billing", label: "Payment / Billing", icon: "💳" },
    { value: "security_tools", label: "Security Tools", icon: "🔒" },
    { value: "backup", label: "Backup", icon: "📦" },
    { value: "internal_applications", label: "Internal Applications", icon: "🏢" },
    { value: "other", label: "Other", icon: "📱" },
  ],
  accessLevels: [
    { value: "private", label: "Private" },
    { value: "team", label: "Team" },
    { value: "department", label: "Department" },
    { value: "company", label: "Company" },
    { value: "restricted", label: "Restricted" },
  ],
  environments: [
    { value: "development", label: "Development" },
    { value: "testing", label: "Testing" },
    { value: "staging", label: "Staging" },
    { value: "production", label: "Production" },
  ],
  fields: [
    "credentialName", "username", "password", "websiteUrl",
    "category", "environment", "description", "team", "accessLevel", "department",
  ],
  canCreateProduction: true,
  canManageAllCredentials: true,
  requiresTeamSelection: false,
  requiresProjectSelection: false,
};

const employeePermissions = {
  categories: [
    { value: "company_email", label: "Company Email", icon: "📧" },
    { value: "internal_applications", label: "Internal Applications", icon: "🏢" },
    { value: "work_project_tools", label: "Work / Project Tools", icon: "📊" },
    { value: "productivity_tools", label: "Productivity Tools", icon: "📋" },
    { value: "assigned_saas_tools", label: "Assigned SaaS Tools", icon: "🛠️" },
    { value: "shared_work_resources", label: "Shared Work Resources", icon: "📁" },
    { value: "assigned_websites", label: "Assigned Websites", icon: "🌐" },
    { value: "personal_work_api_key", label: "Personal Work API Key", icon: "🔑" },
  ],
  accessLevels: [
    { value: "private", label: "Private" },
    { value: "shared_with_team", label: "Shared with Team" },
  ],
  environments: [],
  fields: [
    "credentialName", "username", "password", "websiteUrl",
    "category", "project", "description",
  ],
  canCreateProduction: false,
  canManageAllCredentials: false,
  requiresTeamSelection: false,
  requiresProjectSelection: false,
  restrictedCategories: [
    "production", "server_infrastructure", "database",
    "admin_account", "cloud_aws", "security_tools",
  ],
};

const ROLE_PERMISSIONS = {
  admin: adminPermissions,
  super_admin: adminPermissions, // Alias for backward compatibility
  manager: {
    categories: [
      { value: "project_management", label: "Project Management Tools", icon: "📊" },
      { value: "development_tools", label: "Development Tools", icon: "💻" },
      { value: "testing_staging", label: "Testing / Staging Tools", icon: "🧪" },
      { value: "team_email", label: "Team Email / Shared Accounts", icon: "📧" },
      { value: "team_saas", label: "Team SaaS Tools", icon: "🛠️" },
      { value: "team_api_keys", label: "Team API Keys", icon: "🔑" },
      { value: "internal_team_apps", label: "Internal Team Applications", icon: "🏢" },
      { value: "shared_project_resources", label: "Shared Project Resources", icon: "📁" },
      { value: "assigned_team_database", label: "Assigned Team Database", icon: "🗄️" },
      { value: "assigned_team_services", label: "Assigned Team Services", icon: "🌐" },
    ],
    accessLevels: [
      { value: "department", label: "Department" },
      { value: "manager_only", label: "Manager Only" },
      { value: "team_members", label: "Team Members" },
      { value: "selected_employees", label: "Selected Employees" },
    ],
    environments: [
      { value: "development", label: "Development" },
      { value: "testing", label: "Testing" },
      { value: "staging", label: "Staging" },
    ],
    fields: [
      "credentialName", "username", "password", "websiteUrl",
      "category", "team", "accessLevel", "project", "environment", "description", "department",
    ],
    canCreateProduction: false,
    canManageAllCredentials: false,
    requiresTeamSelection: false,
    requiresProjectSelection: false,
  },
  developer: employeePermissions, // Alias for backward compatibility
  employee: employeePermissions,
};

/**
 * Get allowed category values for a given role
 */
function getAllowedCategories(role) {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return [];
  return perms.categories.map((c) => c.value);
}

/**
 * Get allowed access level values for a given role
 */
function getAllowedAccessLevels(role) {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return [];
  return perms.accessLevels.map((a) => a.value);
}

/**
 * Check if a role can create a credential in a given category
 */
function canCreateInCategory(role, category) {
  const allowed = getAllowedCategories(role);
  return allowed.includes(category);
}

/**
 * Check if a role can create production credentials
 */
function canCreateProductionCredential(role) {
  const perms = ROLE_PERMISSIONS[role];
  return perms?.canCreateProduction ?? false;
}

module.exports = {
  ROLE_PERMISSIONS,
  getAllowedCategories,
  getAllowedAccessLevels,
  canCreateInCategory,
  canCreateProductionCredential,
};
