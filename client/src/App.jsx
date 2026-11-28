import { Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import ProtectedRoute from "./components/ProtectedRoute";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import ForgotPassword from "./pages/ForgotPassword";
import Dashboard from "./pages/Dashboard";
import AdminDashboard from "./pages/AdminDashboard";
import ManagerDashboard from "./pages/ManagerDashboard";
import EmployeeDashboard from "./pages/EmployeeDashboard";
import AuditLogPage from "./pages/AuditLogPage";
import TeamsPage from "./pages/TeamsPage";
import ProfilePage from "./pages/ProfilePage";
import PasswordGeneratorPage from "./pages/PasswordGeneratorPage";
import VerificationSuccess from "./pages/VerificationSuccess";
import NotFound from "./pages/NotFound";
import { getDashboardPath } from "./config/credentialConfig";

/**
 * RoleDashboardRedirect — Redirects /dashboard to the correct
 * role-based dashboard path using the authenticated user's role
 * as retrieved from the backend database.
 *
 * The role used here is the one fetched from GET /api/auth/me,
 * NOT from localStorage, URL, or any client-side source.
 */
function RoleDashboardRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getDashboardPath(user.role)} replace />;
}

function AppContent() {
  const { theme } = useTheme();

  return (
    <div className={theme === "dark" ? "dark" : "light"}>
      <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-vault-dark dark:text-gray-100">
        <Routes>
          {/* Public routes */}
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ForgotPassword />} />
          <Route path="/verification-success" element={<VerificationSuccess />} />

          {/* ── Role-Based Dashboard Routes ── */}
          {/* /dashboard redirects to the correct role-based path */}
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <RoleDashboardRedirect />
              </ProtectedRoute>
            }
          />

          {/*
           * ═══ STRICT ROLE-BASED DASHBOARD ACCESS ═══
           *
           * Each dashboard path is accessible ONLY to its specific role.
           * A developer cannot access /dashboard/admin by typing the URL.
           * A manager cannot access /dashboard/super-admin.
           *
           * If a user tries to access another role's dashboard,
           * ProtectedRoute redirects them to their own dashboard.
           *
           * The frontend role check is for UI routing only —
           * the backend enforces real authorization on all API calls.
           */}

          {/* Super Admin Dashboard redirect to Admin Dashboard */}
          <Route
            path="/dashboard/super-admin"
            element={<Navigate to="/dashboard/admin" replace />}
          />

          {/* Admin Dashboard — Admin only */}
          <Route
            path="/dashboard/admin"
            element={
              <ProtectedRoute roles={["admin", "super_admin"]}>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />

          {/* Admin Credential Vault — Admin only */}
          <Route
            path="/admin/credentials"
            element={
              <ProtectedRoute roles={["admin", "super_admin"]}>
                <Dashboard />
              </ProtectedRoute>
            }
          />

          {/* Manager Dashboard — Manager only */}
          <Route
            path="/dashboard/manager"
            element={
              <ProtectedRoute roles={["manager"]}>
                <ManagerDashboard />
              </ProtectedRoute>
            }
          />

          {/* Developer Dashboard redirect to Employee Dashboard */}
          <Route
            path="/dashboard/developer"
            element={<Navigate to="/dashboard/employee" replace />}
          />

          {/* Employee Dashboard — Employee only */}
          <Route
            path="/dashboard/employee"
            element={
              <ProtectedRoute roles={["employee", "developer"]}>
                <EmployeeDashboard />
              </ProtectedRoute>
            }
          />

          {/* ── Profile — all authenticated users ── */}
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <ProfilePage />
              </ProtectedRoute>
            }
          />

          {/* ── Password Generator — all authenticated users ── */}
          <Route
            path="/password-generator"
            element={
              <ProtectedRoute>
                <PasswordGeneratorPage />
              </ProtectedRoute>
            }
          />

          {/* ── Admin routes — super_admin and admin ── */}
          <Route
            path="/admin/teams"
            element={
              <ProtectedRoute roles={["super_admin", "admin"]}>
                <TeamsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/admin/audit-log"
            element={
              <ProtectedRoute roles={["super_admin", "admin"]}>
                <AuditLogPage />
              </ProtectedRoute>
            }
          />

          {/* Catch-all */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </div>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
