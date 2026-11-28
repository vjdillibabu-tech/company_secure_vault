const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const dotenv = require("dotenv");
const connectDB = require("./config/db");
const healthRoute = require("./routes/health");
const authRoute = require("./routes/auth");
const teamRoute = require("./routes/team");
const credentialRoute = require("./routes/credential");
const auditLogRoute = require("./routes/auditLog");
const dashboardRoute = require("./routes/dashboard");
const departmentRoute = require("./routes/department");
const verifyRoute = require("./routes/verify");
const passwordRevealRoute = require("./routes/passwordReveal");
const accessReviewRoute = require("./routes/accessReview");
const bcrypt = require("bcryptjs");
const path = require("path");
const { User, Team, Credential, AuditLog, AccessRequest, Department } = require("./models");

// Load environment variables (supports running from root or server directory)
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// --------------- CORS Configuration ---------------
const defaultOrigins = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
];

const envOrigins = [process.env.CLIENT_URL, process.env.CORS_ORIGIN]
  .filter(Boolean)
  .flatMap((val) => val.split(","))
  .map((url) => url.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = [...new Set([...defaultOrigins, ...envOrigins])];

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. mobile apps, curl, server-to-server)
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.trim().replace(/\/+$/, "");
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }
      // Reject unapproved origins safely (no Access-Control-Allow-Origin header)
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  })
);
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));
app.use(cookieParser());

// --------------- Routes ---------------
app.use("/api/health", healthRoute);
app.use("/api/auth", authRoute);
app.use("/api/teams", teamRoute);
app.use("/api/credentials", credentialRoute);
app.use("/api/audit-logs", auditLogRoute);
app.use("/api/dashboard", dashboardRoute);
app.use("/api/departments", departmentRoute);
app.use("/api/verify", verifyRoute);
app.use("/api/auth/password-reveal", passwordRevealRoute);
app.use("/api/access-reviews", accessReviewRoute);

// --------------- Start server ---------------
const startServer = async () => {
  await connectDB();

  // Ensure all collections exist in MongoDB (visible in Compass/Atlas)
  await Promise.all([
    User.createCollection(),
    Team.createCollection(),
    Credential.createCollection(),
    AuditLog.createCollection(),
    AccessRequest.createCollection(),
    Department.createCollection(),
  ]);
  console.log("📦 Collections initialized: users, teams, credentials, auditlogs, accessrequests, departments");

  // Auto-seed a super_admin account in in-memory mode (for dev/testing)
  const seedEmail = process.env.SEED_ADMIN_EMAIL || "admin@testvault.com";
  const seedPassword = process.env.SEED_ADMIN_PASSWORD || "Admin123!";
  const existingAdmin = await User.findOne({ email: seedEmail });
  if (!existingAdmin) {
    const salt = await bcrypt.genSalt(12);
    const hashedPassword = await bcrypt.hash(seedPassword, salt);
    await User.create({
      name: "Super Admin",
      username: "super_admin",
      email: seedEmail,
      password: hashedPassword,
      role: "super_admin",
      status: "active",
    });
    console.log(`🌱 Seeded super_admin: ${seedEmail}`);
  } else {
    console.log(`ℹ️  Admin account exists: ${seedEmail} (role: ${existingAdmin.role})`);
  }

  const server = app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n❌ Port ${PORT} is already in use by another process.`);
      console.error(`   Run: netstat -ano | findstr :${PORT}  to find the conflicting PID.`);
      console.error(`   Then: taskkill /PID <pid> /F  to free the port.\n`);
    } else {
      console.error("❌ Server error:", err.message);
    }
    process.exit(1);
  });
};

startServer();

module.exports = app;
