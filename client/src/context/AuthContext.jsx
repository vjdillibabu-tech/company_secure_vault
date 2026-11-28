import { createContext, useContext, useState, useEffect } from "react";
import axios from "axios";
import { API_BASE_URL } from "../config/apiConfig";
import {
  executeSynchronizedRefresh,
  broadcastAuthSignal,
  subscribeToAuthSignals,
} from "../utils/tokenRefreshCoordinator";

const AuthContext = createContext(null);

// Axios instance with environment-driven base URL and auth header
const api = axios.create({ baseURL: API_BASE_URL });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("vault_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  } else {
    delete config.headers.Authorization;
  }
  return config;
});

// Response interceptor for automatic refresh token rotation
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (
      originalRequest &&
      !originalRequest._retry &&
      error.response?.status === 401 &&
      !originalRequest.url?.includes("/auth/login") &&
      !originalRequest.url?.includes("/auth/refresh-token")
    ) {
      const storedRefreshToken = localStorage.getItem("vault_refresh_token");
      const storedSessionId = localStorage.getItem("vault_session_id");

      if (!storedRefreshToken || !storedSessionId) {
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((newToken) => {
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const currentTokenAtFailure = localStorage.getItem("vault_token");

      try {
        const { token: newToken } = await executeSynchronizedRefresh(
          currentTokenAtFailure,
          async (refreshToken, sessionId) => {
            const refreshRes = await axios.post(`${API_BASE_URL}/auth/refresh-token`, {
              refreshToken,
              sessionId,
            });

            const issuedToken = refreshRes.data.token;
            const issuedRefreshToken = refreshRes.data.refreshToken;

            localStorage.setItem("vault_token", issuedToken);
            if (issuedRefreshToken) {
              localStorage.setItem("vault_refresh_token", issuedRefreshToken);
            }
            return { token: issuedToken };
          }
        );

        api.defaults.headers.common["Authorization"] = `Bearer ${newToken}`;
        processQueue(null, newToken);
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        localStorage.removeItem("vault_token");
        localStorage.removeItem("vault_refresh_token");
        localStorage.removeItem("vault_session_id");
        localStorage.removeItem("vault_user");
        delete api.defaults.headers.common["Authorization"];
        broadcastAuthSignal("AUTH_REVOKED");
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem("vault_token"));
  const [sessionId, setSessionId] = useState(() => localStorage.getItem("vault_session_id"));
  const [loading, setLoading] = useState(true);

  // Attach token to every request
  useEffect(() => {
    if (token) {
      api.defaults.headers.common["Authorization"] = `Bearer ${token}`;
      localStorage.setItem("vault_token", token);
    } else {
      delete api.defaults.headers.common["Authorization"];
      localStorage.removeItem("vault_token");
    }
  }, [token]);

  // Subscribe to cross-tab auth signals (logout, revocation, refresh from other tabs)
  useEffect(() => {
    const unsubscribe = subscribeToAuthSignals((event) => {
      if (event.type === "TOKEN_REFRESH_SUCCESS" || event.type === "TOKEN_UPDATED") {
        const freshToken = localStorage.getItem("vault_token");
        if (freshToken && freshToken !== token) {
          setToken(freshToken);
        }
      } else if (event.type === "AUTH_LOGOUT" || event.type === "AUTH_REVOKED") {
        setToken(null);
        setUser(null);
        setSessionId(null);
      }
    });
    return unsubscribe;
  }, [token]);

  // ═══ CRITICAL: Verify token and fetch user info from BACKEND on mount ═══
  // NEVER trust localStorage or JWT payload for the user's role.
  // The backend GET /api/auth/me is the source of truth.
  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    // Quick expiry check from JWT to avoid unnecessary network call
    try {
      const payload = JSON.parse(atob(token.split(".")[1]));
      if (payload.exp * 1000 < Date.now()) {
        setToken(null);
        setUser(null);
        setSessionId(null);
        localStorage.removeItem("vault_token");
        localStorage.removeItem("vault_user");
        localStorage.removeItem("vault_refresh_token");
        localStorage.removeItem("vault_session_id");
        setLoading(false);
        return;
      }
    } catch {
      setToken(null);
      setUser(null);
      setSessionId(null);
      localStorage.removeItem("vault_token");
      localStorage.removeItem("vault_user");
      localStorage.removeItem("vault_refresh_token");
      localStorage.removeItem("vault_session_id");
      setLoading(false);
      return;
    }

    // Set auth header immediately so the /me request works
    api.defaults.headers.common["Authorization"] = `Bearer ${token}`;

    // Fetch the user profile (including role) from the backend database
    api.get("/auth/me")
      .then((res) => {
        const backendUser = res.data.user;
        setUser(backendUser);
        localStorage.setItem("vault_user", JSON.stringify(backendUser));
      })
      .catch(() => {
        // Token is invalid or expired — clear everything
        setToken(null);
        setUser(null);
        setSessionId(null);
        localStorage.removeItem("vault_token");
        localStorage.removeItem("vault_user");
        localStorage.removeItem("vault_refresh_token");
        localStorage.removeItem("vault_session_id");
      })
      .finally(() => {
        setLoading(false);
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const login = async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    if (res.data.token) {
      localStorage.setItem("vault_token", res.data.token);
      setToken(res.data.token);
      setUser(res.data.user);
      localStorage.setItem("vault_user", JSON.stringify(res.data.user));
      if (res.data.refreshToken) {
        localStorage.setItem("vault_refresh_token", res.data.refreshToken);
      }
      if (res.data.session?.sessionId) {
        localStorage.setItem("vault_session_id", res.data.session.sessionId);
        setSessionId(res.data.session.sessionId);
      }
    }
    return res.data;
  };

  const verifyLogin2FA = async (loginSessionToken, code) => {
    const res = await api.post("/auth/login/verify-2fa", { loginSessionToken, code });
    if (res.data.token) {
      localStorage.setItem("vault_token", res.data.token);
      setToken(res.data.token);
      setUser(res.data.user);
      localStorage.setItem("vault_user", JSON.stringify(res.data.user));
      if (res.data.refreshToken) {
        localStorage.setItem("vault_refresh_token", res.data.refreshToken);
      }
      if (res.data.session?.sessionId) {
        localStorage.setItem("vault_session_id", res.data.session.sessionId);
        setSessionId(res.data.session.sessionId);
      }
    }
    return res.data;
  };

  const resendLogin2FA = async (loginSessionToken) => {
    const res = await api.post("/auth/login/resend-2fa", { loginSessionToken });
    return res.data;
  };

  const register = async (name, email, password, role, username) => {
    const res = await api.post("/auth/register", { name, email, password, role, username });
    if (res.data.token) {
      localStorage.setItem("vault_token", res.data.token);
      setToken(res.data.token);
      setUser(res.data.user);
      localStorage.setItem("vault_user", JSON.stringify(res.data.user));
    }
    return res.data;
  };

  // ═══ Audit-logged logout ═══
  // Calls POST /api/auth/logout to create an audit log entry,
  // then clears local state regardless of API success.
  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      // Logout should succeed even if the API call fails
    }
    setToken(null);
    setUser(null);
    setSessionId(null);
    localStorage.removeItem("vault_token");
    localStorage.removeItem("vault_user");
    localStorage.removeItem("vault_refresh_token");
    localStorage.removeItem("vault_session_id");
    broadcastAuthSignal("AUTH_LOGOUT");
  };

  // Update user state after profile changes (merge new data into existing)
  // NOTE: The role field is NEVER updated from the frontend.
  // Only name, email, profilePicture etc. are merged.
  const updateUser = (updatedFields) => {
    setUser((prev) => {
      // SECURITY: Strip any role override attempt from updatedFields
      const { role: _ignoreRole, ...safeFields } = updatedFields;
      const merged = { ...prev, ...safeFields, role: prev?.role };
      localStorage.setItem("vault_user", JSON.stringify(merged));
      return merged;
    });
  };

  // Refresh user state directly from backend GET /api/auth/me
  const refreshUser = async () => {
    try {
      const res = await api.get("/auth/me");
      const backendUser = res.data.user;
      setUser(backendUser);
      localStorage.setItem("vault_user", JSON.stringify(backendUser));
      return backendUser;
    } catch (err) {
      console.error("Failed to refresh user profile:", err);
      return null;
    }
  };

  const value = {
    user,
    token,
    sessionId,
    loading,
    login,
    verifyLogin2FA,
    resendLogin2FA,
    register,
    logout,
    updateUser,
    refreshUser,
    api, // Expose the configured axios instance
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export { api };
