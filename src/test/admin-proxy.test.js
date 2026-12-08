import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  allowedMethodsFor,
  clientIpFrom,
  requestPathname,
  evaluateRequest,
  parseUpstreamOrigin,
  rewriteSetCookie,
  selectUpstreamCookie,
  isSafePath,
  proxySecretFrom,
} from "../../server/adminProxyPolicy.js";
import handler from "../../api/proxy.js";

const OWN = "https://admin-console.example.test";
// Fixture value only (not a deployed secret). It must be at least 32 characters, as the proxy requires.
const PROXY_SECRET = "fixture-proxy-secret-0123456789abcdef";

describe("proxy route allowlist", () => {
  it("allows the routes the console uses with the methods they use", () => {
    expect(evaluateRequest({ method: "GET", pathname: "/api/app/dashboard", headers: {}, ownOrigin: OWN }).ok).toBe(true);
    expect(evaluateRequest({ method: "GET", pathname: "/api/app/patients/p-1", headers: {}, ownOrigin: OWN }).ok).toBe(true);
    expect(evaluateRequest({ method: "GET", pathname: "/api/auth/me", headers: {}, ownOrigin: OWN }).ok).toBe(true);
  });

  it("returns 404 for anything not on the allowlist, including other backend areas", () => {
    for (const pathname of ["/api/unknown", "/api/app/exports", "/api/admins/x/secret", "/api/health", "/", "/uploads/x.pdf"]) {
      expect(evaluateRequest({ method: "GET", pathname, headers: {}, ownOrigin: OWN })).toMatchObject({ ok: false, status: 404 });
    }
  });

  it("returns 405 when the route exists but the method does not", () => {
    expect(evaluateRequest({ method: "DELETE", pathname: "/api/app/dashboard", headers: {}, ownOrigin: OWN })).toMatchObject({ ok: false, status: 405 });
    expect(evaluateRequest({ method: "POST", pathname: "/api/app/patients", headers: {}, ownOrigin: OWN })).toMatchObject({ ok: false, status: 405 });
    expect(allowedMethodsFor("/api/app/health-resources")).toEqual(["GET", "POST"]);
  });

  it("allows only the public account-deletion redirect outside /api, and only for GET", () => {
    expect(evaluateRequest({ method: "GET", pathname: "/api/account-deletion", headers: {}, ownOrigin: OWN }).ok).toBe(true);
    expect(evaluateRequest({ method: "POST", pathname: "/api/account-deletion", headers: {}, ownOrigin: OWN })).toMatchObject({ ok: false, status: 405 });
    expect(evaluateRequest({ method: "GET", pathname: "/account-deletion", headers: {}, ownOrigin: OWN })).toMatchObject({ ok: false, status: 404 });
  });

  it("refuses traversal, encoded separators and dot segments", () => {
    expect(isSafePath("/api/app/patients/../admins")).toBe(false);
    expect(isSafePath("/api/app/patients/%2e%2e/admins")).toBe(false);
    expect(isSafePath("/api/app/patients/a%2fb")).toBe(false);
    expect(isSafePath("/api/app/patients/a%5cb")).toBe(false);
    expect(isSafePath("/api/app/patients/a\\b")).toBe(false);
    expect(isSafePath("/other/api/app/dashboard")).toBe(false);
  });

  it("covers every literal API path the admin API client calls", () => {
    const source = readFileSync(resolve(process.cwd(), "src/authentication/authApi.js"), "utf8");
    const literals = [...source.matchAll(/["'`](\/api\/[^"'`?]*)/g)].map((match) => match[1]);
    expect(literals.length).toBeGreaterThan(40);
    const uncovered = literals
      // Interpolations that follow a non-slash character are query suffixes, so they are dropped; path segments become a sample id.
      .map((raw) => raw.replace(/([^/])\$\{[^}]*\}/g, "$1").replace(/\$\{[^}]*\}/g, "sample-1").replace(/\/+$/, ""))
      .filter((path) => !allowedMethodsFor(path));
    // Literal prefixes that are only completed by a helper (health resource paths and query strings) are checked explicitly below.
    expect(uncovered.filter((path) => !path.startsWith("/api/app/health-resources"))).toEqual([]);
    for (const path of ["/api/app/health-resources/media", "/api/app/health-resources/sample-1/draft", "/api/app/health-resources/sample-1/versions/3"]) {
      expect(allowedMethodsFor(path), path).not.toBeNull();
    }
  });
});

describe("request path from the rewrite", () => {
  it("rebuilds the original path from the routing parameter", () => {
    expect(requestPathname({ query: { path: ["app", "patients", "p-1"] } }, new URL("/api/proxy", "https://x.invalid"))).toBe("/api/app/patients/p-1");
    expect(requestPathname({ query: { path: "auth/me" } }, new URL("/api/proxy", "https://x.invalid"))).toBe("/api/auth/me");
  });

  it("falls back to the request URL when there is no rewrite", () => {
    expect(requestPathname({}, new URL("/api/account-deletion/", "https://x.invalid"))).toBe("/api/account-deletion");
  });
});

describe("client address forwarded for rate limits", () => {
  it("prefers the x-real-ip that Vercel calculates", () => {
    expect(clientIpFrom({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.9, 203.0.113.7" })).toBe("203.0.113.7");
  });

  it("ignores the caller's own leftmost x-forwarded-for entries", () => {
    expect(clientIpFrom({ "x-forwarded-for": "10.9.9.9, 203.0.113.7" })).toBe("203.0.113.7");
  });

  it("uses the rightmost x-forwarded-for entry when x-real-ip is absent", () => {
    expect(clientIpFrom({ "x-forwarded-for": "192.0.2.1" })).toBe("192.0.2.1");
  });

  it("returns nothing for values that are not IP addresses", () => {
    expect(clientIpFrom({ "x-real-ip": "not-an-address", "x-forwarded-for": "203.0.113.7, <script>" })).toBe("");
    expect(clientIpFrom({})).toBe("");
  });
});

describe("cross-site request protection", () => {
  const post = (headers) => evaluateRequest({ method: "POST", pathname: "/api/auth/login", headers, ownOrigin: OWN });

  it("requires an Origin matching the console for state-changing requests", () => {
    expect(post({ origin: OWN, "content-type": "application/json" }).ok).toBe(true);
    expect(post({ "content-type": "application/json" })).toMatchObject({ ok: false, status: 403 });
    expect(post({ origin: "https://evil.example.test", "content-type": "application/json" })).toMatchObject({ ok: false, status: 403 });
  });

  it("refuses requests the browser marks as cross-site even with a matching Origin", () => {
    expect(post({ origin: OWN, "sec-fetch-site": "cross-site", "content-type": "application/json" })).toMatchObject({ ok: false, status: 403 });
  });

  it("requires JSON bodies, which cross-site forms cannot send without a preflight", () => {
    expect(post({ origin: OWN, "content-type": "text/plain" })).toMatchObject({ ok: false, status: 415 });
    expect(post({ origin: OWN, "content-type": "application/x-www-form-urlencoded" })).toMatchObject({ ok: false, status: 415 });
  });

  it("accepts only explicitly listed extra origins", () => {
    const extra = evaluateRequest({
      method: "POST", pathname: "/api/auth/logout", headers: { origin: "http://localhost:5173", "content-type": "application/json" },
      ownOrigin: OWN, extraOrigins: ["http://localhost:5173"],
    });
    expect(extra.ok).toBe(true);
  });
});

describe("cookies", () => {
  it("forwards only the admin refresh cookie upstream", () => {
    expect(selectUpstreamCookie("theme=dark; axonlink_admin_refresh=abc.def; other=1")).toBe("axonlink_admin_refresh=abc.def");
    expect(selectUpstreamCookie("theme=dark")).toBe("");
    expect(selectUpstreamCookie(undefined)).toBe("");
  });

  it("rewrites the upstream refresh cookie to a first-party cookie and keeps its protections", () => {
    const rewritten = rewriteSetCookie("axonlink_admin_refresh=tok; Max-Age=2592000; Path=/api/auth; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Domain=example.test");
    expect(rewritten).toContain("axonlink_admin_refresh=tok");
    expect(rewritten).toContain("Path=/api/auth");
    expect(rewritten).toContain("Max-Age=2592000");
    expect(rewritten).toMatch(/HttpOnly/);
    expect(rewritten).toMatch(/Secure/);
    expect(rewritten).toMatch(/SameSite=Lax$/);
    expect(rewritten).not.toMatch(/Domain=/i);
    expect(rewritten).not.toMatch(/SameSite=None/i);
  });

  it("adds HttpOnly and Secure if the upstream omitted them", () => {
    const rewritten = rewriteSetCookie("axonlink_admin_refresh=; Max-Age=0; Path=/api/auth");
    expect(rewritten).toMatch(/HttpOnly/);
    expect(rewritten).toMatch(/Secure/);
  });
});

describe("upstream origin configuration", () => {
  it("accepts a bare https origin and rejects paths, credentials, plain http and missing values", () => {
    expect(parseUpstreamOrigin("https://admin.example.test")).toEqual({ ok: true, origin: "https://admin.example.test" });
    expect(parseUpstreamOrigin("https://admin.example.test/api").ok).toBe(false);
    expect(parseUpstreamOrigin("https://user:pw@admin.example.test").ok).toBe(false);
    expect(parseUpstreamOrigin("http://admin.example.test").ok).toBe(false);
    expect(parseUpstreamOrigin("http://localhost:5040", { allowHttp: true })).toEqual({ ok: true, origin: "http://localhost:5040" });
    expect(parseUpstreamOrigin(undefined).ok).toBe(false);
    expect(parseUpstreamOrigin("not a url").ok).toBe(false);
  });
});

// Handler behaviour with a mocked upstream backend.
function fakeRequest({ method = "GET", url = "/api/app/dashboard", headers = {}, body } = {}) {
  return {
    method,
    url,
    headers: { host: "admin-console.example.test", "x-forwarded-proto": "https", ...headers },
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(body);
    },
  };
}

function fakeResponse() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    getHeader(name) { return headers[name.toLowerCase()]; },
    end(payload) { this.body = payload; this.ended = true; return this; },
  };
}

describe("proxy handler", () => {
  const originalEnv = { ...process.env };
  let fetchMock;

  beforeEach(() => {
    process.env.ADMIN_API_ORIGIN = "https://admin-backend.example.test";
    process.env.ADMIN_PROXY_SECRET = PROXY_SECRET;
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
  });

  it("routes multi-segment paths that arrive through the vercel.json rewrite", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    const req = fakeRequest({ method: "POST", url: "/api/proxy?path=auth/login", headers: { origin: "https://admin-console.example.test", "content-type": "application/json" }, body: "{}" });
    req.query = { path: "auth/login" };
    const res = fakeResponse();
    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe("https://admin-backend.example.test/api/auth/login");
  });

  it("forwards the original query parameters but not the routing parameter", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    const req = fakeRequest({ url: "/api/proxy?path=app/patients&page=2&search=ada" });
    req.query = { path: "app/patients", page: "2", search: "ada" };
    await handler(req, fakeResponse());
    expect(fetchMock.mock.calls[0][0]).toBe("https://admin-backend.example.test/api/app/patients?page=2&search=ada");
  });

  it("refuses an oversized body that the runtime has already parsed, instead of forwarding it without content", async () => {
    const req = fakeRequest({ method: "POST", url: "/api/proxy?path=app/health-resources", headers: { origin: "https://admin-console.example.test", "content-type": "application/json" } });
    req.query = { path: "app/health-resources" };
    req.body = { content: "x".repeat(300 * 1024) };
    const res = fakeResponse();
    await handler(req, res);
    expect(res.statusCode).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards a parsed body within the limit with its content", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    const req = fakeRequest({ method: "POST", url: "/api/proxy?path=app/health-resources", headers: { origin: "https://admin-console.example.test", "content-type": "application/json" } });
    req.query = { path: "app/health-resources" };
    req.body = { title: "Synthetic" };
    await handler(req, fakeResponse());
    expect(String(fetchMock.mock.calls[0][1].body)).toBe('{"title":"Synthetic"}');
  });

  it("refuses traversal that arrives through the rewrite", async () => {
    const req = fakeRequest({ url: "/api/proxy?path=app/../../admin" });
    req.query = { path: "app/../../admin" };
    const res = fakeResponse();
    await handler(req, res);
    expect(res.statusCode).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 503 when the environment has no upstream configured", async () => {
    delete process.env.ADMIN_API_ORIGIN;
    const res = fakeResponse();
    await handler(fakeRequest(), res);
    expect(res.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not contact the backend for disallowed routes", async () => {
    const res = fakeResponse();
    await handler(fakeRequest({ url: "/api/unknown" }), res);
    expect(res.statusCode).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards an allowed login with the body and rewrites the refresh cookie", async () => {
    const upstream = new Response(JSON.stringify({ accessToken: "a", admin: { id: "1" } }), {
      status: 200,
      headers: { "content-type": "application/json", "access-control-allow-origin": "https://admin-backend.example.test" },
    });
    upstream.headers.append("set-cookie", "axonlink_admin_refresh=refresh-value; Max-Age=60; Path=/api/auth; HttpOnly; Secure; SameSite=None");
    fetchMock.mockResolvedValue(upstream);

    const res = fakeResponse();
    await handler(fakeRequest({
      method: "POST",
      url: "/api/auth/login",
      headers: { origin: "https://admin-console.example.test", "content-type": "application/json", cookie: "other=1" },
      body: JSON.stringify({ email: "a@example.test", password: "x" }),
    }), res);

    expect(res.statusCode).toBe(200);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe("https://admin-backend.example.test/api/auth/login");
    expect(calledInit.method).toBe("POST");
    expect(calledInit.redirect).toBe("manual");
    expect(calledInit.headers.cookie).toBeUndefined();
    expect(calledInit.headers.origin).toBe("https://admin-console.example.test");
    expect(Buffer.from(calledInit.body).toString()).toContain("a@example.test");
    expect(res.getHeader("set-cookie")).toEqual([expect.stringMatching(/^axonlink_admin_refresh=refresh-value.*SameSite=Lax$/)]);
    expect(res.getHeader("set-cookie")[0]).not.toMatch(/Domain=|SameSite=None/i);
    expect(res.getHeader("access-control-allow-origin")).toBeUndefined();
    expect(res.getHeader("cache-control")).toMatch(/no-store/);
  });

  it("sends the refresh cookie only to /api/auth routes", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: "ok" }), { status: 200, headers: { "content-type": "application/json" } }));
    await handler(fakeRequest({ url: "/api/app/dashboard", headers: { cookie: "axonlink_admin_refresh=secret" } }), fakeResponse());
    expect(fetchMock.mock.calls[0][1].headers.cookie).toBeUndefined();
  });

  it("forwards refresh with only the refresh cookie and the Origin", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));
    await handler(fakeRequest({
      method: "POST",
      url: "/api/auth/refresh",
      headers: { origin: "https://admin-console.example.test", "content-type": "application/json", cookie: "theme=dark; axonlink_admin_refresh=r1" },
      body: "",
    }), fakeResponse());
    expect(fetchMock.mock.calls[0][1].headers.cookie).toBe("axonlink_admin_refresh=r1");
  });

  it("passes on only the account-deletion redirect target, with no-store", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://app.example.test/account-deletion?scope=ADMIN", server: "railway" } }));
    const res = fakeResponse();
    await handler(fakeRequest({ url: "/api/account-deletion" }), res);
    expect(res.statusCode).toBe(302);
    expect(fetchMock.mock.calls[0][0]).toBe("https://admin-backend.example.test/account-deletion");
    expect(res.getHeader("location")).toBe("https://app.example.test/account-deletion?scope=ADMIN");
    expect(res.getHeader("cache-control")).toMatch(/no-store/);
    expect(res.getHeader("server")).toBeUndefined();
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
  });

  it("does not pass a Location header from ordinary API responses", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 302, headers: { "content-type": "application/json", location: "https://elsewhere.example.test/" } }));
    const res = fakeResponse();
    await handler(fakeRequest({ url: "/api/app/dashboard" }), res);
    expect(res.getHeader("location")).toBeUndefined();
  });

  it("returns no-store on 204 responses too and never returns upstream server headers", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204, headers: { server: "railway", "x-powered-by": "express" } }));
    const res = fakeResponse();
    await handler(fakeRequest({
      method: "POST",
      url: "/api/auth/logout",
      headers: { origin: "https://admin-console.example.test", "content-type": "application/json" },
      body: "",
    }), res);
    expect(res.statusCode).toBe(204);
    expect(res.getHeader("cache-control")).toMatch(/no-store/);
    expect(res.getHeader("server")).toBeUndefined();
    expect(res.getHeader("x-powered-by")).toBeUndefined();
  });

  it("returns 504 when the backend times out and 502 when it cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new Error("slow"), { name: "TimeoutError" }));
    const timeout = fakeResponse();
    await handler(fakeRequest(), timeout);
    expect(timeout.statusCode).toBe(504);

    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const unreachable = fakeResponse();
    await handler(fakeRequest(), unreachable);
    expect(unreachable.statusCode).toBe(502);
    expect(JSON.parse(unreachable.body).message).not.toContain("example.test");
  });

  it("forwards a body that the runtime already parsed when the raw stream is empty", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } }));
    const req = fakeRequest({
      method: "POST",
      url: "/api/auth/login",
      headers: { origin: "https://admin-console.example.test", "content-type": "application/json" },
    });
    req.body = { email: "a@example.test", password: "x" };
    await handler(req, fakeResponse());
    expect(JSON.parse(Buffer.from(fetchMock.mock.calls[0][1].body).toString())).toEqual({ email: "a@example.test", password: "x" });
  });

  it("refuses oversized bodies before contacting the backend", async () => {
    const res = fakeResponse();
    await handler(fakeRequest({
      method: "PUT",
      url: "/api/app/health-resources/a1/draft",
      headers: { origin: "https://admin-console.example.test", "content-type": "application/json" },
      body: "x".repeat(300 * 1024),
    }), res);
    expect(res.statusCode).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not forward Authorization for cross-site state changes and refuses them before forwarding", async () => {
    const res = fakeResponse();
    await handler(fakeRequest({
      method: "PATCH",
      url: "/api/profile",
      headers: { origin: "https://evil.example.test", "content-type": "application/json", authorization: "Bearer x" },
      body: "{}",
    }), res);
    expect(res.statusCode).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("proxy authentication to the admin API", () => {
  const originalEnv = { ...process.env };
  let fetchMock;

  const send = async (headers = {}) => {
    const req = fakeRequest({ url: "/api/app/dashboard", headers: { origin: OWN, ...headers } });
    req.query = { path: "app/dashboard" };
    const res = fakeResponse();
    await handler(req, res);
    return res;
  };
  const upstreamHeaders = () => fetchMock.mock.calls[0][1].headers;

  beforeEach(() => {
    process.env.ADMIN_API_ORIGIN = "https://admin-backend.example.test";
    process.env.ADMIN_PROXY_SECRET = PROXY_SECRET;
    fetchMock = vi.fn().mockResolvedValue(new Response("{}", { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  it("adds the server-side secret to every upstream request", async () => {
    const res = await send();
    expect(res.statusCode).toBe(200);
    expect(upstreamHeaders()["x-axonlink-proxy-secret"]).toBe(PROXY_SECRET);
  });

  it("discards a client-supplied proxy secret instead of forwarding it", async () => {
    const res = await send({ "x-axonlink-proxy-secret": "attacker-supplied-value-000000000000" });
    expect(res.statusCode).toBe(200);
    expect(upstreamHeaders()["x-axonlink-proxy-secret"]).toBe(PROXY_SECRET);
    expect(JSON.stringify(upstreamHeaders())).not.toContain("attacker-supplied-value");
  });

  it("does not forward client forwarding headers; the observed address comes from the platform", async () => {
    await send({ "x-forwarded-for": "10.9.9.9, 203.0.113.5", "x-real-ip": "198.51.100.7", forwarded: "for=10.9.9.9" });
    const headers = upstreamHeaders();
    expect(headers["x-forwarded-for"]).toBe("198.51.100.7");
    expect(headers.forwarded).toBeUndefined();
    expect(JSON.stringify(headers)).not.toContain("10.9.9.9");
  });

  it("fails closed with 503 and sends nothing upstream when the secret is missing", async () => {
    delete process.env.ADMIN_PROXY_SECRET;
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await send();
    expect(res.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(errors.mock.calls.flat().join(" ")).not.toContain(PROXY_SECRET);
  });

  it("refuses a placeholder secret shorter than 32 characters", async () => {
    process.env.ADMIN_PROXY_SECRET = "short-placeholder";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await send();
    expect(res.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never returns the secret to the browser", async () => {
    const res = await send();
    expect(JSON.stringify(res.headers)).not.toContain(PROXY_SECRET);
    expect(String(res.body ?? "")).not.toContain(PROXY_SECRET);
  });

  it("trims surrounding whitespace from the configured value and nothing else", () => {
    expect(proxySecretFrom(`  ${PROXY_SECRET}  `)).toBe(PROXY_SECRET);
    expect(proxySecretFrom("")).toBe("");
    expect(proxySecretFrom(undefined)).toBe("");
  });
});
