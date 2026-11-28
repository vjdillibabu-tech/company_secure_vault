import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { getDashboardPath, getRoleDisplay } from "../config/credentialConfig";
import CompanyVaultLogo from "./CompanyVaultLogo";

// Role badge colors
const ROLE_COLORS = {
  admin: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
  super_admin: "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20",
  manager: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20",
  employee: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
  developer: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20",
};

const ROLE_LABELS = {
  admin: "Admin",
  super_admin: "Admin",
  manager: "Manager",
  employee: "Employee",
  developer: "Employee",
};

function Sidebar({ mobileOpen, onCloseMobile }) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();

  const role = user?.role;
  const dashboardPath = getDashboardPath(role);
  const roleDisplay = getRoleDisplay(role);

  // Check if current path starts with the given prefix
  const isActive = (itemPath) => {
    if (itemPath.includes("?")) {
      const [base, query] = itemPath.split("?");
      return location.pathname === base && location.search.includes(query);
    }
    if (itemPath === "/dashboard/admin") {
      return location.pathname === "/dashboard/admin" && (!location.search || location.search === "?tab=overview");
    }
    if (itemPath === "/dashboard/manager") {
      return location.pathname === "/dashboard/manager" && (!location.search || location.search === "?tab=overview");
    }
    if (itemPath === "/dashboard/employee") {
      return location.pathname === "/dashboard/employee" && (!location.search || location.search === "?tab=overview");
    }
    if (itemPath === dashboardPath && !itemPath.startsWith("/dashboard/admin") && !itemPath.startsWith("/dashboard/employee")) {
      return location.pathname.startsWith("/dashboard");
    }
    return location.pathname === itemPath;
  };

  // Build nav items based on user's role
  const navItems = [];

  const isAdmin = role === "super_admin" || role === "admin";
  const isEmployee = role === "employee" || role === "developer";

  if (isAdmin) {
    // Admin Dashboard / Overview
    navItems.push({
      path: "/dashboard/admin",
      label: "Admin Center",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    });

    // Credential Vault
    navItems.push({
      path: "/admin/credentials",
      label: "Credential Vault",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
        </svg>
      ),
    });

    // Departments Management
    navItems.push({
      path: "/dashboard/admin?tab=departments",
      label: "Departments",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
        </svg>
      ),
    });

    // Access Requests Management
    navItems.push({
      path: "/dashboard/admin?tab=requests",
      label: "Access Requests",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
    });

    // Audit Log
    navItems.push({
      path: "/admin/audit-log",
      label: "Audit Log",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    });

    // Password Generator
    navItems.push({
      path: "/password-generator",
      label: "Password Generator",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      ),
    });
  } else if (isEmployee) {
    // Employee Navigation
    navItems.push({
      path: "/dashboard/employee",
      label: "Dashboard",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/employee?tab=vault",
      label: "My Credentials",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/employee?tab=requests",
      label: "Access Requests",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/password-generator",
      label: "Password Generator",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/employee?tab=alerts",
      label: "Expiry & Alerts",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/employee?tab=activity",
      label: "My Activity",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    });
  } else if (role === "manager") {
    // Manager Enterprise Navigation
    navItems.push({
      path: "/dashboard/manager",
      label: "Department Overview",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/manager?tab=vault",
      label: "Credential Vault",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/manager?tab=employees",
      label: "Employees",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/manager?tab=requests",
      label: "Access Requests",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/manager?tab=sharing",
      label: "Password Sharing",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/dashboard/manager?tab=security",
      label: "Security Monitoring",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      ),
    });

    navItems.push({
      path: "/password-generator",
      label: "Password Generator",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      ),
    });
  } else {
    // Non-Admin / Generic: Credential Vault
    navItems.push({
      path: dashboardPath,
      label: "Credential Vault",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
        </svg>
      ),
    });

    // Password Generator
    navItems.push({
      path: "/password-generator",
      label: "Password Generator",
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
        </svg>
      ),
    });
  }

  // Profile — all users
  navItems.push({
    path: "/profile",
    label: "Profile",
    icon: (
      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
  });

  const badgeClass = ROLE_COLORS[role] || ROLE_COLORS.employee;
  const badgeLabel = ROLE_LABELS[role] || role;

  return (
    <aside className={`fixed left-0 top-0 bottom-0 w-72 max-w-[85vw] lg:w-64 bg-white dark:bg-vault-card border-r border-gray-200 dark:border-vault-border flex flex-col z-40 transition-transform duration-300 ease-in-out shadow-2xl lg:shadow-none overflow-y-auto scrollbar-thin ${
      mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
    }`}>
      {/* Brand Logo Header */}
      <div className="p-5 sm:p-6 border-b border-gray-200 dark:border-vault-border flex items-center justify-between shrink-0">
        <Link to="/" onClick={onCloseMobile} className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded-xl">
          <CompanyVaultLogo size="sm" showSubtitle={true} />
        </Link>
        <button
          onClick={onCloseMobile}
          className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-vault-border/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 transition-colors"
          title="Close sidebar"
          aria-label="Close navigation"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {/* Role indicator */}
      <div className="px-4 pt-4 pb-2 shrink-0">
        <div className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl ${roleDisplay.bgColor} border ${roleDisplay.borderColor}`}>
          <span className="text-xl shrink-0">{roleDisplay.icon}</span>
          <div className="min-w-0">
            <p className={`text-xs font-bold truncate ${roleDisplay.color}`}>{roleDisplay.label} Dashboard</p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 truncate">Role-based access active</p>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
        <p className="text-[10px] font-semibold text-gray-400 dark:text-gray-600 uppercase tracking-widest mb-3 px-3">
          Menu
        </p>
        {navItems.map((item) => (
          <Link
            key={item.path}
            to={item.path}
            onClick={onCloseMobile}
            className={`flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
              isActive(item.path)
                ? "bg-primary-500/10 text-primary-600 dark:text-primary-400 border border-primary-500/20 shadow-sm"
                : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-vault-border/30"
            }`}
          >
            <span className="shrink-0">{item.icon}</span>
            <span className="truncate">{item.label}</span>
          </Link>
        ))}
      </nav>

      {/* Theme toggle */}
      <div className="px-4 pb-2 shrink-0">
        <button
          onClick={toggleTheme}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-sm text-gray-500 dark:text-gray-400 border border-gray-200 dark:border-vault-border hover:text-primary-600 dark:hover:text-primary-400 hover:border-primary-500/30 hover:bg-primary-500/5 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
          title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        >
          {theme === "dark" ? (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
              Light Mode
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
              Dark Mode
            </>
          )}
        </button>
      </div>

      {/* User section */}
      <div className="p-4 border-t border-gray-200 dark:border-vault-border shrink-0">
        <Link
          to="/profile"
          onClick={onCloseMobile}
          className="flex items-center gap-3 mb-3 px-1 rounded-xl hover:bg-gray-100 dark:hover:bg-vault-border/30 py-2 -mx-1 transition-all cursor-pointer min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
        >
          {user?.profilePicture ? (
            <img
              src={user.profilePicture}
              alt={user.name}
              className="w-9 h-9 rounded-full object-cover border-2 border-primary-500/20 shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary-500/20 to-primary-700/20 border border-primary-500/10 flex items-center justify-center text-sm font-bold text-primary-600 dark:text-primary-400 shrink-0">
              {user?.name?.charAt(0)?.toUpperCase() || "?"}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{user?.name || "User"}</p>
            <p className="text-xs text-gray-400 dark:text-gray-500 truncate">{user?.email}</p>
          </div>
          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0 ${badgeClass}`}>
            {badgeLabel}
          </span>
        </Link>
        <button
          onClick={async () => {
            await logout();
            window.location.href = "/login";
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 min-h-[44px] rounded-xl text-sm text-gray-500 border border-gray-200 dark:border-vault-border hover:text-red-500 dark:hover:text-red-400 hover:border-red-500/30 hover:bg-red-500/5 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          Sign Out
        </button>
      </div>
    </aside>
  );
}

/**
 * SidebarLayout — wraps page content with the sidebar.
 * All authenticated pages should use this layout.
 */
function SidebarLayout({ children }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-screen bg-gray-50/50 dark:bg-vault-dark flex flex-col lg:flex-row">
      {/* Mobile Top Header (hidden on lg: screens) */}
      <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-white/95 dark:bg-vault-card/95 backdrop-blur-md border-b border-gray-200 dark:border-vault-border sticky top-0 z-20">
        <Link to="/" className="focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 rounded-lg">
          <CompanyVaultLogo size="sm" showSubtitle={false} />
        </Link>
        <button
          onClick={() => setMobileOpen(!mobileOpen)}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-gray-200 dark:border-vault-border text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-vault-border/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 transition-colors"
          aria-label="Toggle navigation"
          aria-expanded={mobileOpen}
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            {mobileOpen ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            )}
          </svg>
        </button>
      </div>

      {/* Backdrop for mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden backdrop-blur-sm transition-opacity"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar (drawer on mobile, fixed on desktop lg) */}
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      {/* Main content wrapper */}
      <main className="flex-1 lg:ml-64 min-w-0 max-w-full overflow-x-hidden">
        {children}
      </main>
    </div>
  );
}

export { Sidebar, SidebarLayout };
export default SidebarLayout;
