// Redirect rules for OAuth clients, kept free of database imports so they can be tested directly.
const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "about:"]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Native apps such as Claude Code listen on a random loopback port, so for http://localhost,
// 127.0.0.1 and [::1] the port is ignored when matching a registered redirect (RFC 8252 section 7.3).
export function redirectMatches(registered: string[], requested: string) {
  if (registered.includes(requested)) return true;
  let asked: URL;
  try { asked = new URL(requested); } catch { return false; }
  if (asked.protocol !== "http:" || !LOOPBACK.has(asked.hostname)) return false;
  return registered.some((uri) => {
    try {
      const known = new URL(uri);
      return known.protocol === "http:" && known.hostname === asked.hostname && known.pathname === asked.pathname && known.search === asked.search;
    } catch { return false; }
  });
}

// What the consent page names as the place the browser returns to. A custom scheme can put any
// text in its "host" (claude.ai://claude.ai), so only web addresses are shown by host name.
export function describeRedirect(uri: string) {
  const url = new URL(uri);
  if (url.protocol === "https:") return url.host;
  if (url.protocol === "http:") return "an app on this device";
  return `an app on this device (${url.protocol})`;
}

// Web clients must use HTTPS; localhost and native-app custom schemes are allowed.
export function isAllowedRedirect(uri: string) {
  try {
    const url = new URL(uri);
    if (url.protocol === "https:") return true;
    if (url.protocol === "http:") return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return !BLOCKED_SCHEMES.has(url.protocol);
  } catch {
    return false;
  }
}

