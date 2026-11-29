# Company Password Vault

A full-stack, role-based password management application for organizations.

## Tech Stack

| Layer    | Technology                         |
| -------- | ---------------------------------- |
| Frontend | React 18 · Vite · Tailwind CSS v3 |
| Backend  | Node.js · Express                  |
| Database | MongoDB · Mongoose ODM             |

## Project Structure

```
company-password-vault/
├── client/          # React + Vite frontend
│   ├── src/
│   │   ├── pages/   # Route pages (Home, Login, Dashboard, 404)
│   │   ├── App.jsx  # Root component with React Router
│   │   └── main.jsx # Entry point
│   └── ...
├── server/          # Express backend
│   └── src/
│       ├── config/  # Database config
│       ├── routes/  # API routes
│       └── server.js
├── .env.example     # Environment variable template
└── README.md
```

## Getting Started

### Prerequisites

- Node.js ≥ 20.19.0
- MongoDB (local or Atlas)

### 1. Clone & configure environment

```bash
cp .env.example .env
# Edit .env with your MongoDB URI and JWT secret
```

### 2. Start the server

```bash
cd server
npm install
npm run dev
```

### 3. Start the client

```bash
cd client
npm install
npm run dev
```

The client runs on `http://localhost:5173` and proxies API requests to `http://localhost:5000`.

### 4. Verify

Open `http://localhost:5173` — the home page shows a live API health status indicator.

You can also test the API directly:

```bash
curl http://localhost:5000/api/health
```

## Deploying

The frontend and backend are already separated into `client/` and `server/`.
Deploy them as separate services from this repository:

### Backend on Render

1. Create a Render Blueprint from this repository using the root `render.yaml`,
   or create a Node web service with `server/` as its root directory,
   `npm ci` as the build command, and `npm start` as the start command.
2. Set the Render environment variables `MONGO_URI`, `JWT_SECRET`,
   `ENCRYPTION_KEY`, `CLIENT_URL`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`,
   `SMTP_USER`, and `SMTP_PASS`. Keep secret values only in Render's
   environment settings. Use a strong, unique initial admin password.
3. Use a MongoDB Atlas URI for `MONGO_URI`. Render provides `PORT`; do not
   hard-code it.
4. For Gmail, enable 2-Step Verification and create a Google App Password.
   Set `SMTP_USER` to the Gmail address and `SMTP_PASS` to that App Password,
   not the account password. `SMTP_SERVICE` is set to `gmail` by the Render
   Blueprint.

### Frontend on Vercel

1. Import the same repository and set the Vercel project Root Directory to
   `client`. Vercel detects Vite; the build command is `npm run build` and the
   output directory is `dist`.
2. Set the Vercel environment variable `VITE_API_BASE_URL` to the Render API
   origin with `/api`, for example `https://your-service.onrender.com/api`.
   This is a public frontend setting; never put backend secrets in a `VITE_`
   variable.
3. After the Vercel domain is available, set Render's `CLIENT_URL` to that
   origin (without a path) and redeploy the backend. Check
   `https://your-service.onrender.com/api/health` to verify the API.

For Google OAuth, also set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and
`GOOGLE_CALLBACK_URL` in Render. Register
`https://your-service.onrender.com/api/auth/google/callback` as an authorized
redirect URI in the Google OAuth client.
