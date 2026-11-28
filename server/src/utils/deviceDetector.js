/**
 * Device & User-Agent Parsing Utility
 *
 * Reliably extracts privacy-conscious metadata (browser, os, device category)
 * without trusting client-supplied fingerprints or storing sensitive identifiers.
 */

function parseUserAgent(userAgent = "") {
  if (!userAgent || typeof userAgent !== "string") {
    return {
      browser: "Unknown Browser",
      os: "Unknown OS",
      device: "Desktop",
    };
  }

  const ua = userAgent.trim();

  // ── Browser Detection ──
  let browser = "Unknown Browser";
  if (/edg([ea]|ios)?\/(\d+)/i.test(ua)) {
    browser = "Edge";
  } else if (/opr\/|opera/i.test(ua)) {
    browser = "Opera";
  } else if (/chrome|crios/i.test(ua) && !/edg/i.test(ua) && !/opr/i.test(ua)) {
    browser = "Chrome";
  } else if (/firefox|fxios/i.test(ua)) {
    browser = "Firefox";
  } else if (/safari/i.test(ua) && !/chrome|crios|android/i.test(ua)) {
    browser = "Safari";
  } else if (/samsungbrowser/i.test(ua)) {
    browser = "Samsung Internet";
  } else if (/postmanruntime/i.test(ua)) {
    browser = "Postman";
  } else if (/curl/i.test(ua)) {
    browser = "curl";
  } else if (/mobile/i.test(ua)) {
    browser = "Mobile Browser";
  }

  // ── OS Detection ──
  let os = "Unknown OS";
  if (/windows nt 10\.0/i.test(ua)) {
    os = "Windows 10/11";
  } else if (/windows nt 6\.3/i.test(ua)) {
    os = "Windows 8.1";
  } else if (/windows nt 6\.1/i.test(ua)) {
    os = "Windows 7";
  } else if (/windows/i.test(ua)) {
    os = "Windows";
  } else if (/mac os x|macintosh/i.test(ua)) {
    os = "macOS";
  } else if (/iphone|ipad|ipod/i.test(ua)) {
    os = "iOS";
  } else if (/android/i.test(ua)) {
    os = "Android";
  } else if (/cros/i.test(ua)) {
    os = "ChromeOS";
  } else if (/linux/i.test(ua)) {
    os = "Linux";
  }

  // ── Device Type Detection ──
  let device = "Desktop";
  if (/ipad|tablet/i.test(ua)) {
    device = "Tablet";
  } else if (/mobile|iphone|ipod|android/i.test(ua)) {
    device = "Mobile";
  }

  return { browser, os, device };
}

/**
 * Check whether a device represents a new or unfamiliar environment for the user.
 * Compares the detected browser and OS against the user's previously recorded sessions.
 * Accepts either an Array of prior session objects OR a userId.
 */
async function isUnfamiliarDevice(priorSessionsOrUserId, currentDevice = {}) {
  let priorSessions = priorSessionsOrUserId;

  if (!Array.isArray(priorSessionsOrUserId)) {
    const UserSession = require("../models/UserSession");
    priorSessions = await UserSession.find({
      userId: priorSessionsOrUserId,
      status: { $in: ["ACTIVE", "REVOKED", "EXPIRED"] },
    }).select("browser os device");
  }

  if (!Array.isArray(priorSessions) || priorSessions.length === 0) {
    // First login or no prior records — marked as new device
    return true;
  }

  const currentBrowser = (currentDevice.browser || "").toLowerCase();
  const currentOs = (currentDevice.os || "").toLowerCase();

  const match = priorSessions.some((s) => {
    const sBrowser = (s.browser || "").toLowerCase();
    const sOs = (s.os || "").toLowerCase();
    const osMatch = sOs === currentOs || sOs.includes(currentOs) || currentOs.includes(sOs);
    const browserMatch = sBrowser === currentBrowser || sBrowser.includes(currentBrowser) || currentBrowser.includes(sBrowser);
    return osMatch && browserMatch;
  });

  return !match;
}

module.exports = {
  parseUserAgent,
  isUnfamiliarDevice,
};
