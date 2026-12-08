import { isIP } from "node:net";
// Policy for the same-origin admin API proxy (api/proxy.js). Pure functions only, so the rules can be tested without
// starting a server. Every rule here is deliberately narrow: the proxy forwards only the routes the admin console calls,
// only with the methods those routes use, and never forwards credentials other than the admin refresh cookie.

const ID = "[^/]+";
const exact = (pattern) => new RegExp(`^${pattern}$`);

// Allowlist of [methods, path pattern]. Patterns mirror the admin backend routers in axonlinkadminbackend/src/routes.
export const PROXY_ROUTES = [
  // Authentication. Refresh and logout are the only calls that read the refresh cookie.
  ["POST", exact("/api/auth/(?:login|signup|forgot-password|verify-reset-code|reset-password|refresh|logout|invitations)")],
  ["GET", exact("/api/auth/me")],

  // Administrator management and own profile.
  ["GET", exact("/api/admins/overview")],
  ["GET|PATCH", exact(`/api/admins/${ID}`)],
  ["POST", exact(`/api/admins/${ID}/password-reset`)],
  ["GET", exact("/api/profile")],
  ["PATCH", exact("/api/profile")],
  ["POST", exact("/api/profile/password")],
  ["POST", exact("/api/profile/two-factor/(?:start|verify)")],
  ["DELETE", exact("/api/profile/two-factor")],
  ["DELETE", exact(`/api/profile/sessions/${ID}`)],
  ["GET", exact("/api/profile/notifications")],
  ["PATCH", exact(`/api/profile/notifications/${ID}/read`)],
  ["DELETE", exact(`/api/profile/notifications/${ID}`)],

  // Clinical data review and operational consoles.
  ["GET", exact("/api/app/dashboard")],
  ["GET", exact("/api/app/patients")],
  ["GET", exact(`/api/app/patients/${ID}`)],
  ["POST", exact(`/api/app/patients/${ID}/access-grants/${ID}/(?:grant|deny|revoke)`)],
  ["GET", exact("/api/app/specialists")],
  ["GET", exact(`/api/app/specialists/${ID}`)],
  ["POST", exact(`/api/app/specialists/${ID}/documents/${ID}/review`)],
  ["GET", exact("/api/app/facilities")],
  ["GET", exact(`/api/app/facilities/${ID}`)],
  ["POST", exact(`/api/app/facilities/${ID}/documents/${ID}/review`)],
  ["POST", exact(`/api/app/facilities/${ID}/review`)],
  ["GET", exact("/api/app/activities")],
  ["GET", exact(`/api/app/activities/appointments/${ID}`)],
  ["POST", exact(`/api/app/activities/appointments/${ID}/end`)],
  ["GET", exact("/api/app/referrals")],
  ["GET", exact(`/api/app/referrals/${ID}`)],
  ["GET", exact("/api/app/reports")],
  ["GET", exact("/api/app/classification-requests")],
  ["GET", exact(`/api/app/classification-requests/${ID}`)],
  ["POST", exact(`/api/app/classification-requests/${ID}/review`)],
  ["GET", exact("/api/app/allied-medical-officers")],
  ["GET", exact(`/api/app/allied-medical-officers/${ID}`)],
  ["POST", exact(`/api/app/allied-medical-officers/${ID}/review`)],
  ["GET", exact("/api/app/guest-clinicians")],
  ["POST", exact(`/api/app/users/${ID}/suspensions`)],
  ["DELETE", exact(`/api/app/users/${ID}/suspension`)],
  ["POST", exact(`/api/app/users/${ID}/reset-access`)],

  // Health Resources. Media uploads request a presigned policy here; the file itself goes to storage, not through the proxy.
  ["GET|POST", exact("/api/app/health-resources")],
  ["GET", exact(`/api/app/health-resources/${ID}`)],
  ["PUT", exact(`/api/app/health-resources/${ID}/draft`)],
  ["GET", exact(`/api/app/health-resources/${ID}/preview`)],
  ["POST", exact(`/api/app/health-resources/${ID}/(?:publish|unpublish|archive)`)],
  ["GET", exact(`/api/app/health-resources/${ID}/versions`)],
  ["GET", exact(`/api/app/health-resources/${ID}/versions/${ID}`)],
  ["GET", exact(`/api/app/health-resources/${ID}/revisions`)],
  ["GET", exact(`/api/app/health-resources/${ID}/revisions/${ID}`)],
  ["POST", exact("/api/app/health-resources/media")],
  ["POST", exact(`/api/app/health-resources/media/${ID}/(?:verify|finalise)`)],

  // System control, communications and deletion requests.
  ["GET|PATCH", exact("/api/system-control")],
  ["GET|POST", exact("/api/communications")],
  ["GET|PATCH|DELETE", exact(`/api/communications/${ID}`)],
  ["POST", exact(`/api/communications/${ID}/(?:cancel|retry)`)],
  ["GET", exact("/api/deletion-requests")],
  ["GET|PATCH", exact(`/api/deletion-requests/${ID}`)],
];

export const STATE_CHANGING_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
export const UPSTREAM_TIMEOUT_MS = 25000;
export const MAX_REQUEST_BODY_BYTES = 256 * 1024;
export const REFRESH_COOKIE_NAME = "axonlink_admin_refresh";

// The public account-deletion page is a redirect served by the admin backend at /account-deletion. The console reaches it
// at /api/account-deletion so the Vercel function receives it; the proxy maps it back. It is the only non-API route.
export const PUBLIC_REDIRECT_PATH = "/api/account-deletion";
export const UPSTREAM_PUBLIC_REDIRECT_PATH = "/account-deletion";

// Returns the list of methods allowed for a path, or null when the path is not on the allowlist.
export function allowedMethodsFor(pathname) {
  const matches = PROXY_ROUTES.filter(([, pattern]) => pattern.test(pathname));
  if (!matches.length) return null;
  return [...new Set(matches.flatMap(([methods]) => methods.split("|")))];
}

// Rejects traversal, encoded separators and any path outside /api/.
export function isSafePath(pathname) {
  if (typeof pathname !== "string" || !pathname.startsWith("/api/")) return false;
  if (/%2f|%5c|\\/i.test(pathname)) return false;
  return !pathname.split("/").some((segment) => {
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return true;
    }
    return decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\");
  });
}

// Decide whether a request may be forwarded. Returns { ok: true } or { ok: false, status, message }.
export function evaluateRequest({ method, pathname, headers, ownOrigin, extraOrigins = [] }) {
  if (pathname === PUBLIC_REDIRECT_PATH) {
    return method === "GET" ? { ok: true } : { ok: false, status: 405, message: "Method not allowed for this route." };
  }
  if (pathname === "/account-deletion") return { ok: false, status: 404, message: "Route not found." };
  if (!isSafePath(pathname)) return { ok: false, status: 404, message: "Route not found." };
  const methods = allowedMethodsFor(pathname);
  if (!methods) return { ok: false, status: 404, message: "Route not found." };
  if (!methods.includes(method)) return { ok: false, status: 405, message: "Method not allowed for this route." };

  if (STATE_CHANGING_METHODS.includes(method)) {
    // Cross-site request protection: the browser must identify the request as coming from the admin console itself.
    if (headers["sec-fetch-site"] === "cross-site") return { ok: false, status: 403, message: "Cross-site requests are not allowed." };
    const origin = headers.origin;
    if (!origin || (origin !== ownOrigin && !extraOrigins.includes(origin))) {
      return { ok: false, status: 403, message: "This request did not come from the Axonlink admin console." };
    }
    const contentType = String(headers["content-type"] || "").toLowerCase();
    if (!contentType.startsWith("application/json") && method !== "DELETE") {
      return { ok: false, status: 415, message: "Requests must be sent as JSON." };
    }
  }
  return { ok: true };
}

// Only the refresh cookie is ever sent upstream; every other cookie stays in the browser.
export function selectUpstreamCookie(cookieHeader) {
  if (!cookieHeader) return "";
  const pair = String(cookieHeader).split(";").map((part) => part.trim()).find((part) => part.startsWith(`${REFRESH_COOKIE_NAME}=`));
  return pair || "";
}

// Cookies set by the admin API are rewritten for the same-origin proxy: they become first-party (SameSite=Lax, no Domain).
// Path, HttpOnly, Secure and lifetime are kept, so the cookie still reaches /api/auth only.
export function rewriteSetCookie(value) {
  let cookie = String(value)
    .replace(/;\s*SameSite=[^;]*/gi, "")
    .replace(/;\s*Domain=[^;]*/gi, "");
  if (!/;\s*HttpOnly/i.test(cookie)) cookie += "; HttpOnly";
  if (!/;\s*Secure/i.test(cookie)) cookie += "; Secure";
  return `${cookie}; SameSite=Lax`;
}

// The rewrite in vercel.json sends every /api/* request to the proxy function as ?path=<rest of the path>. The original path
// is rebuilt from that parameter. A direct call without the rewrite (tests, local tools) uses the request URL.
export function requestPathname(req, url) {
  const routed = req.query?.path;
  if (routed !== undefined) {
    const rest = Array.isArray(routed) ? routed.join("/") : String(routed);
    return `/api/${rest}`.replace(/\/+$/, "") || "/";
  }
  return url.pathname.replace(/\/+$/, "") || "/";
}

// Client address forwarded to the admin backend for its per-client rate limits. x-real-ip is calculated by Vercel's proxy, so
// a caller cannot choose it. If it is absent, the rightmost x-forwarded-for entry is used: that is the entry Vercel appended.
// The leftmost entries are the caller's own and are never trusted.
export function clientIpFrom(headers) {
  const first = (value) => (Array.isArray(value) ? value[0] : value) || "";
  const real = first(headers["x-real-ip"]).trim();
  if (isIP(real)) return real;
  const entries = first(headers["x-forwarded-for"]).split(",").map((entry) => entry.trim()).filter(Boolean);
  const last = entries.at(-1) || "";
  return isIP(last) ? last : "";
}

// Server-to-server header that proves a request came through this proxy. The admin API refuses requests without it.
export const PROXY_SECRET_HEADER = "x-axonlink-proxy-secret";

// Only allow-listed client headers are copied, so a client-supplied proxy secret or forwarding header never reaches the API.
// The proxy adds its own server-side secret and the address it observed.
export function buildUpstreamHeaders(incoming, { clientIp, cookie, proxySecret }) {
  const headers = {};
  for (const name of ["accept", "content-type", "authorization", "origin", "user-agent", "accept-language"]) {
    if (incoming[name]) headers[name] = incoming[name];
  }
  delete headers[PROXY_SECRET_HEADER];
  if (clientIp) headers["x-forwarded-for"] = clientIp;
  if (cookie) headers.cookie = cookie;
  if (proxySecret) headers[PROXY_SECRET_HEADER] = proxySecret;
  return headers;
}

// Read only from server-side configuration (never a VITE_ variable). Shorter values are refused so a placeholder cannot ship.
export function proxySecretFrom(value) {
  const secret = String(value || "").trim();
  return secret.length >= 32 ? secret : "";
}

// Headers copied back to the browser. Everything else (including upstream CORS and server headers) is dropped.
export function responseHeadersFor(upstreamHeaders) {
  const headers = {};
  for (const name of ["content-type", "content-disposition"]) {
    const value = upstreamHeaders.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

// Sensitive responses must never be cached by a browser, a CDN or a shared cache.
export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, private",
  Pragma: "no-cache",
  Expires: "0",
  "X-Content-Type-Options": "nosniff",
};

// Origin the proxy forwards to. Must be a bare https origin in production (http is allowed only for local development).
export function parseUpstreamOrigin(value, { allowHttp = false } = {}) {
  if (!value) return { ok: false, reason: "ADMIN_API_ORIGIN is not set for this environment." };
  let url;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "ADMIN_API_ORIGIN is not a valid URL." };
  }
  if (url.pathname !== "/" || url.search || url.hash || url.username || url.password) {
    return { ok: false, reason: "ADMIN_API_ORIGIN must be a bare origin without path, query or credentials." };
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) {
    return { ok: false, reason: "ADMIN_API_ORIGIN must use https." };
  }
  return { ok: true, origin: url.origin };
}
