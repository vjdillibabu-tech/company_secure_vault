/**
 * Cross-Tab Token Refresh Coordinator
 *
 * Coordinates refresh-token execution across multiple browser tabs using:
 * 1. Web Locks API (navigator.locks) where supported to serialize refresh operations.
 * 2. Fallback storage-based lease mutex for environments without Web Locks API.
 * 3. BroadcastChannel ("vault_auth_channel") and window "storage" events for inter-tab signals.
 * 4. State re-validation before network dispatch: ensures waiting tabs pick up the newly
 *    rotated token instead of submitting an already rotated refresh token to the server.
 *
 * SECURITY: Raw refresh tokens and secrets are NEVER broadcast through BroadcastChannel or logged.
 */

const CHANNEL_NAME = "vault_auth_channel";
const LOCK_NAME = "vault_auth_refresh_lock";
const STORAGE_LOCK_KEY = "vault_auth_refresh_lock_lease";
const LOCK_TIMEOUT_MS = 10000; // 10 second maximum lease before stale recovery

let broadcastChannel = null;
try {
  if (typeof window !== "undefined" && typeof window.BroadcastChannel !== "undefined") {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  }
} catch {
  broadcastChannel = null;
}

/**
 * Broadcast an authentication state change signal (NEVER containing raw tokens)
 */
export function broadcastAuthSignal(type, payload = {}) {
  const message = { type, timestamp: Date.now(), ...payload };
  if (broadcastChannel) {
    try {
      broadcastChannel.postMessage(message);
    } catch {
      // Non-blocking fallback
    }
  }
}

/**
 * Subscribe to cross-tab authentication signals
 */
export function subscribeToAuthSignals(handler) {
  if (typeof window === "undefined" || !handler) return () => {};

  const onBroadcastMessage = (event) => {
    if (event?.data?.type) {
      handler(event.data);
    }
  };

  const onStorageEvent = (event) => {
    if (event.key === "vault_token") {
      if (event.newValue && event.newValue !== event.oldValue) {
        handler({ type: "TOKEN_UPDATED", timestamp: Date.now() });
      } else if (!event.newValue && event.oldValue) {
        handler({ type: "AUTH_LOGOUT", timestamp: Date.now() });
      }
    } else if (event.key === "vault_session_id" && !event.newValue) {
      handler({ type: "AUTH_REVOKED", timestamp: Date.now() });
    }
  };

  if (broadcastChannel) {
    broadcastChannel.addEventListener("message", onBroadcastMessage);
  }
  window.addEventListener("storage", onStorageEvent);

  return () => {
    if (broadcastChannel) {
      broadcastChannel.removeEventListener("message", onBroadcastMessage);
    }
    window.removeEventListener("storage", onStorageEvent);
  };
}

/**
 * Fallback lock mechanism for environments without Web Locks API
 */
async function acquireFallbackStorageLock() {
  const start = Date.now();
  while (Date.now() - start < LOCK_TIMEOUT_MS) {
    const existingLease = localStorage.getItem(STORAGE_LOCK_KEY);
    const now = Date.now();
    if (!existingLease || now - parseInt(existingLease, 10) > 5000) {
      // Lease is free or stale (> 5 seconds old)
      localStorage.setItem(STORAGE_LOCK_KEY, now.toString());
      await new Promise((r) => setTimeout(r, 20));
      if (localStorage.getItem(STORAGE_LOCK_KEY) === now.toString()) {
        return () => {
          localStorage.removeItem(STORAGE_LOCK_KEY);
        };
      }
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  // Timeout recovery: force claim
  localStorage.setItem(STORAGE_LOCK_KEY, Date.now().toString());
  return () => {
    localStorage.removeItem(STORAGE_LOCK_KEY);
  };
}

/**
 * Executes a synchronized refresh operation across tabs.
 *
 * @param {string} originalToken - The access token that triggered 401
 * @param {Function} refreshExecutor - Async function that calls the refresh endpoint
 * @returns {Promise<{ token: string, fromCache: boolean }>}
 */
export async function executeSynchronizedRefresh(originalToken, refreshExecutor) {
  const runWithLock = async () => {
    // ═══ STEP 1: Check if another tab has ALREADY refreshed the token ═══
    const currentToken = localStorage.getItem("vault_token");
    if (currentToken && currentToken !== originalToken) {
      // Another tab already completed rotation while we were waiting for the lock!
      // Reuse the fresh token directly without hitting the server.
      return {
        token: currentToken,
        fromCache: true,
      };
    }

    // ═══ STEP 2: Verify refresh credentials still exist ═══
    const storedRefreshToken = localStorage.getItem("vault_refresh_token");
    const storedSessionId = localStorage.getItem("vault_session_id");

    if (!storedRefreshToken || !storedSessionId) {
      throw new Error("No active session or refresh token available.");
    }

    // ═══ STEP 3: Execute actual refresh operation ═══
    const result = await refreshExecutor(storedRefreshToken, storedSessionId);

    // Broadcast signal so waiting tabs know fresh credentials are in localStorage
    broadcastAuthSignal("TOKEN_REFRESH_SUCCESS");

    return {
      token: result.token,
      fromCache: false,
    };
  };

  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    return await navigator.locks.request(LOCK_NAME, runWithLock);
  } else {
    const releaseFallbackLock = await acquireFallbackStorageLock();
    try {
      return await runWithLock();
    } finally {
      releaseFallbackLock();
    }
  }
}
