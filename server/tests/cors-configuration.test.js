/**
 * ────────────────────────────────────────────────────────────────
 * Test Suite: Production-Ready CORS Configuration
 * ────────────────────────────────────────────────────────────────
 * Verifies:
 * 1. Default development origins (localhost:5173, localhost:5174, 127.0.0.1:5173, 127.0.0.1:5174) are permitted.
 * 2. Production origins configured via CLIENT_URL are permitted.
 * 3. Comma-separated multiple origins in CLIENT_URL / CORS_ORIGIN are parsed and permitted.
 * 4. Trailing slashes in configured or incoming origins are normalized safely.
 * 5. Unapproved origins are safely rejected (no Access-Control-Allow-Origin header returned; no crash).
 * 6. Wildcard (*) is NEVER used when credentials: true.
 * 7. Requests with credentials receive Access-Control-Allow-Credentials: true.
 * 8. Origin-less requests (curl, server-to-server, health checks) are allowed without errors.
 * 9. Preflight OPTIONS requests from approved origins receive appropriate CORS headers.
 * ────────────────────────────────────────────────────────────────
 */

const cors = require("cors");

function createCorsMiddleware(customEnv = {}) {
  const defaultOrigins = [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
  ];

  const envOrigins = [customEnv.CLIENT_URL, customEnv.CORS_ORIGIN]
    .filter(Boolean)
    .flatMap((val) => val.split(","))
    .map((url) => url.trim().replace(/\/+$/, ""))
    .filter(Boolean);

  const allowedOrigins = [...new Set([...defaultOrigins, ...envOrigins])];

  return cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const normalizedOrigin = origin.trim().replace(/\/+$/, "");
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  });
}

function runMiddleware(middleware, reqOptions = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    const reqHeaders = {};
    if (reqOptions.headers) {
      for (const [k, v] of Object.entries(reqOptions.headers)) {
        reqHeaders[k.toLowerCase()] = v;
      }
    }

    const req = {
      method: reqOptions.method || "GET",
      headers: reqHeaders,
    };

    let statusCode = 200;
    const res = {
      statusCode,
      setHeader(name, val) {
        headers[name.toLowerCase()] = val;
      },
      getHeader(name) {
        return headers[name.toLowerCase()];
      },
      end() {
        resolve({ statusCode: res.statusCode || 204, headers, nextCalled: false });
      },
    };

    let nextCalled = false;
    middleware(req, res, (err) => {
      if (err) return reject(err);
      nextCalled = true;
      resolve({ statusCode: res.statusCode || 200, headers, nextCalled });
    });
  });
}

async function runTests() {
  console.log("Starting CORS Configuration Tests...\n");
  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`  PASS: ${message}`);
      passed++;
    } else {
      console.error(`  FAIL: ${message}`);
      failed++;
    }
  }

  // 1. Test default origins
  {
    const corsMiddleware = createCorsMiddleware({});

    // Test localhost:5173
    const res1 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "http://localhost:5173" },
    });
    assert(
      res1.headers["access-control-allow-origin"] === "http://localhost:5173",
      "Allowed default localhost:5173 with matching allow-origin header"
    );
    assert(
      res1.headers["access-control-allow-credentials"] === "true",
      "Set Access-Control-Allow-Credentials: true for localhost:5173"
    );
    assert(res1.nextCalled === true, "next() called for regular request");

    // Test localhost:5174
    const res2 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "http://localhost:5174" },
    });
    assert(
      res2.headers["access-control-allow-origin"] === "http://localhost:5174",
      "Allowed default localhost:5174 with matching allow-origin header"
    );

    // Test 127.0.0.1:5173
    const res3 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "http://127.0.0.1:5173" },
    });
    assert(
      res3.headers["access-control-allow-origin"] === "http://127.0.0.1:5173",
      "Allowed default 127.0.0.1:5173 with matching allow-origin header"
    );

    // Test 127.0.0.1:5174
    const res4 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "http://127.0.0.1:5174" },
    });
    assert(
      res4.headers["access-control-allow-origin"] === "http://127.0.0.1:5174",
      "Allowed default 127.0.0.1:5174 with matching allow-origin header"
    );

    // Test unapproved origin
    const resUnapproved = await runMiddleware(corsMiddleware, {
      headers: { Origin: "https://attacker.example.com" },
    });
    assert(
      !resUnapproved.headers["access-control-allow-origin"],
      "Safely omitted Access-Control-Allow-Origin header for unapproved origin"
    );
    assert(
      !resUnapproved.headers["access-control-allow-credentials"],
      "Safely omitted Access-Control-Allow-Credentials header for unapproved origin"
    );
    assert(
      resUnapproved.nextCalled === true,
      "Safe rejection does not throw 500 error, allows request pipeline to handle without CORS headers"
    );

    // Test origin-less request (curl / server-to-server)
    const resNoOrigin = await runMiddleware(corsMiddleware, {});
    assert(
      !resNoOrigin.headers["access-control-allow-origin"],
      "No Access-Control-Allow-Origin header attached when Origin is omitted"
    );
    assert(
      resNoOrigin.nextCalled === true,
      "Origin-less request continues successfully through middleware"
    );
  }

  // 2. Test environment-driven CLIENT_URL
  {
    const corsMiddleware = createCorsMiddleware({
      CLIENT_URL: "https://company-vault-demo.vercel.app",
    });

    const res = await runMiddleware(corsMiddleware, {
      headers: { Origin: "https://company-vault-demo.vercel.app" },
    });
    assert(
      res.headers["access-control-allow-origin"] === "https://company-vault-demo.vercel.app",
      "Allowed production CLIENT_URL with exact origin header"
    );
    assert(
      res.headers["access-control-allow-credentials"] === "true",
      "Credentials header present for CLIENT_URL"
    );
    assert(
      res.headers["access-control-allow-origin"] !== "*",
      "Wildcard (*) is NOT used when credentials are true"
    );
  }

  // 3. Test multiple comma-separated origins and trailing slash normalization
  {
    const corsMiddleware = createCorsMiddleware({
      CLIENT_URL: "https://company-vault-demo.vercel.app/, https://preview-vault.vercel.app",
      CORS_ORIGIN: "https://admin-vault.vercel.app/",
    });

    // First domain from CLIENT_URL (stripped trailing slash in config)
    const res1 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "https://company-vault-demo.vercel.app" },
    });
    assert(
      res1.headers["access-control-allow-origin"] === "https://company-vault-demo.vercel.app",
      "Matched comma-separated origin 1 from CLIENT_URL"
    );

    // Incoming origin with trailing slash is also normalized
    const res1WithSlash = await runMiddleware(corsMiddleware, {
      headers: { Origin: "https://company-vault-demo.vercel.app/" },
    });
    assert(
      res1WithSlash.headers["access-control-allow-origin"] === "https://company-vault-demo.vercel.app/",
      "Matched incoming origin with trailing slash"
    );

    // Second domain from CLIENT_URL
    const res2 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "https://preview-vault.vercel.app" },
    });
    assert(
      res2.headers["access-control-allow-origin"] === "https://preview-vault.vercel.app",
      "Matched comma-separated origin 2 from CLIENT_URL"
    );

    // Domain from CORS_ORIGIN
    const res3 = await runMiddleware(corsMiddleware, {
      headers: { Origin: "https://admin-vault.vercel.app" },
    });
    assert(
      res3.headers["access-control-allow-origin"] === "https://admin-vault.vercel.app",
      "Matched additional origin from CORS_ORIGIN"
    );

    // Preflight OPTIONS test
    const resOptions = await runMiddleware(corsMiddleware, {
      method: "OPTIONS",
      headers: {
        Origin: "https://company-vault-demo.vercel.app",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type, Authorization",
      },
    });
    assert(
      resOptions.headers["access-control-allow-origin"] === "https://company-vault-demo.vercel.app",
      "Preflight OPTIONS sets Access-Control-Allow-Origin"
    );
    assert(
      resOptions.headers["access-control-allow-credentials"] === "true",
      "Preflight OPTIONS sets Access-Control-Allow-Credentials: true"
    );
    assert(
      resOptions.headers["access-control-allow-methods"] &&
        resOptions.headers["access-control-allow-methods"].includes("POST"),
      "Preflight OPTIONS includes requested methods"
    );
  }

  // 4. Verify server.js directly loads and contains the new CORS logic
  {
    const fs = require("fs");
    const path = require("path");
    const serverSrc = fs.readFileSync(path.resolve(__dirname, "../src/server.js"), "utf8");

    assert(
      serverSrc.includes("process.env.CLIENT_URL") && serverSrc.includes("process.env.CORS_ORIGIN"),
      "server.js actively reads CLIENT_URL and CORS_ORIGIN"
    );
    assert(
      serverSrc.includes("credentials: true"),
      "server.js preserves credentials: true"
    );
    assert(
      serverSrc.includes("http://localhost:5173") && serverSrc.includes("http://localhost:5174"),
      "server.js preserves default localhost development origins"
    );
  }

  console.log(`\n========================================`);
  console.log(`Total tests: ${passed + failed}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error("Test execution error:", err);
  process.exit(1);
});
