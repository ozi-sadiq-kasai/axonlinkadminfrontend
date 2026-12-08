// Same-origin proxy for the Axonlink admin API. The admin console calls /api/... on its own origin; this function forwards
// only allowlisted routes (server/adminProxyPolicy.js) to the admin backend origin configured for this environment.
// Browsers never receive the backend origin, and sensitive responses are returned with no-store headers.
import {
  MAX_REQUEST_BODY_BYTES,
  PUBLIC_REDIRECT_PATH,
  UPSTREAM_PUBLIC_REDIRECT_PATH,
  NO_STORE_HEADERS,
  REFRESH_COOKIE_NAME,
  UPSTREAM_TIMEOUT_MS,
  buildUpstreamHeaders,
  clientIpFrom,
  proxySecretFrom,
  requestPathname,
  evaluateRequest,
  parseUpstreamOrigin,
  responseHeadersFor,
  rewriteSetCookie,
  selectUpstreamCookie,
} from "../server/adminProxyPolicy.js";

// The body must reach the function unparsed so the backend receives exactly what the console sent.
export const config = { api: { bodyParser: false }, maxDuration: 30 };

const EXTRA_ORIGINS = (process.env.ADMIN_PROXY_EXTRA_ORIGINS || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

function sendJson(res, status, message, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  for (const [name, value] of Object.entries({ ...NO_STORE_HEADERS, ...extraHeaders })) res.setHeader(name, value);
  res.end(JSON.stringify({ message }));
}

async function readRawBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_REQUEST_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

// Some runtimes parse JSON before the handler runs. The parsed value is re-serialised, which is equivalent for JSON requests.
// The same byte limit applies, so an oversized body is refused rather than forwarded without its content.
function bodyFromParsed(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(typeof value === "string" ? value : JSON.stringify(value));
  return buffer.length > MAX_REQUEST_BODY_BYTES ? null : buffer;
}

function firstHeader(value) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function handler(req, res) {
  const upstream = parseUpstreamOrigin(process.env.ADMIN_API_ORIGIN, {
    allowHttp: process.env.ADMIN_PROXY_ALLOW_HTTP === "true",
  });
  if (!upstream.ok) {
    console.error(`admin proxy misconfigured: ${upstream.reason}`);
    return sendJson(res, 503, "The admin service is not configured for this environment.");
  }

  const url = new URL(req.url, "https://admin-console.invalid");
  const pathname = requestPathname(req, url);
  // The routing parameter is ours, so it is not forwarded. Every other query parameter is.
  const forwardedQuery = new URLSearchParams(url.search);
  forwardedQuery.delete("path");
  const query = forwardedQuery.toString() ? `?${forwardedQuery}` : "";
  const host = firstHeader(req.headers.host) || "";
  const proto = firstHeader(req.headers["x-forwarded-proto"]) || "https";
  const ownOrigin = `${proto}://${host}`;

  const decision = evaluateRequest({
    method: req.method,
    pathname,
    headers: req.headers,
    ownOrigin,
    extraOrigins: EXTRA_ORIGINS,
  });
  if (!decision.ok) return sendJson(res, decision.status, decision.message);

  let body;
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "DELETE") {
    body = await readRawBody(req);
    if (body === null) return sendJson(res, 413, "The request is too large.");
    if (body === undefined && req.body !== undefined && req.body !== null) {
      body = bodyFromParsed(req.body);
      if (body === null) return sendJson(res, 413, "The request is too large.");
    }
  }

  // Fail closed: without the shared secret the API would refuse the request anyway, so do not forward at all.
  const proxySecret = proxySecretFrom(process.env.ADMIN_PROXY_SECRET);
  if (!proxySecret) {
    console.error("admin proxy misconfigured: ADMIN_PROXY_SECRET is missing or shorter than 32 characters.");
    return sendJson(res, 503, "The admin service is not configured for this environment.");
  }

  const clientIp = clientIpFrom(req.headers);

  const upstreamHeaders = buildUpstreamHeaders(req.headers, {
    clientIp,
    proxySecret,
    cookie: pathname.startsWith("/api/auth/") ? selectUpstreamCookie(req.headers.cookie) : "",
  });

  let upstreamResponse;
  try {
    const upstreamPath = pathname === PUBLIC_REDIRECT_PATH ? UPSTREAM_PUBLIC_REDIRECT_PATH : pathname;
    upstreamResponse = await fetch(`${upstream.origin}${upstreamPath}${query}`, {
      method: req.method,
      headers: upstreamHeaders,
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      return sendJson(res, 504, "The Axonlink Admin service did not respond in time. Please retry.");
    }
    return sendJson(res, 502, "Unable to reach the Axonlink Admin service. Please try again.");
  }

  const payload = upstreamResponse.status === 204 ? null : Buffer.from(await upstreamResponse.arrayBuffer());
  const headers = { ...responseHeadersFor(upstreamResponse.headers), ...NO_STORE_HEADERS };
  res.statusCode = upstreamResponse.status;
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  // The public account-deletion page redirects to the app service. Only that redirect target is passed on.
  const location = upstreamResponse.headers.get("location");
  if (pathname === PUBLIC_REDIRECT_PATH && location && upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
    res.setHeader("Location", location);
  }

  const setCookies = typeof upstreamResponse.headers.getSetCookie === "function" ? upstreamResponse.headers.getSetCookie() : [];
  const refreshCookies = setCookies
    .filter((value) => value.startsWith(`${REFRESH_COOKIE_NAME}=`))
    .map(rewriteSetCookie);
  if (refreshCookies.length) res.setHeader("Set-Cookie", refreshCookies);

  if (!payload) return res.end();
  return res.end(payload);
}
