import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const session = { accessToken: "access-1", admin: { id: "admin-1", email: "admin@example.test", role: "SUPER_ADMIN" } };

async function loadApi() {
  vi.resetModules();
  return import("../authentication/authApi.js");
}

describe("admin session renewal", () => {
  let fetchMock;

  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("concurrent renewals share one refresh request, so the refresh token rotates once", async () => {
    const api = await loadApi();
    fetchMock.mockImplementation(async (url) => (String(url).endsWith("/api/auth/refresh") ? json(200, session) : json(500, {})));
    const results = await Promise.all([api.refreshSession(), api.refreshSession(), api.refreshSession()]);
    const refreshCalls = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/auth/refresh"));
    expect(refreshCalls).toHaveLength(1);
    expect(results.every((admin) => admin?.id === "admin-1")).toBe(true);
  });

  it("a rejected administrative change (PATCH) is never replayed after a renewal", async () => {
    const api = await loadApi();
    fetchMock.mockImplementation(async (url) => {
      const path = String(url);
      if (path.endsWith("/api/auth/refresh")) return json(200, session);
      if (path.endsWith("/api/admins/a1")) return json(401, { message: "Session expired." });
      return json(500, {});
    });
    await api.refreshSession();
    fetchMock.mockClear();
    fetchMock.mockImplementation(async (url) => (String(url).endsWith("/api/admins/a1") ? json(401, { message: "Session expired." }) : json(500, {})));
    await expect(api.updateManagedAdmin("a1", { role: "ADMIN" })).rejects.toBeTruthy();
    const patches = fetchMock.mock.calls.filter(([url, options]) => String(url).endsWith("/api/admins/a1") && options?.method === "PATCH");
    const refreshes = fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/auth/refresh"));
    expect(patches).toHaveLength(1);
    expect(refreshes).toHaveLength(0);
  });

  it("a read (GET) rejected once is replayed after a successful renewal", async () => {
    const api = await loadApi();
    let overviewCalls = 0;
    fetchMock.mockImplementation(async (url) => {
      const path = String(url);
      if (path.endsWith("/api/auth/refresh")) return json(200, session);
      if (path.endsWith("/api/admins/overview")) {
        overviewCalls += 1;
        return overviewCalls === 1 ? json(401, { message: "Session expired." }) : json(200, { admins: [] });
      }
      return json(500, {});
    });
    await api.refreshSession();
    await expect(api.getAdminManagementOverview()).resolves.toEqual({ admins: [] });
    expect(overviewCalls).toBe(2);
  });

  it("logout removes cached unsaved article drafts and leaves other session storage alone", async () => {
    const api = await loadApi();
    window.sessionStorage.setItem("hr-unsaved-edits:article-1", "{\"title\":\"draft\"}");
    window.sessionStorage.setItem("hr-unsaved-edits:article-2", "{\"title\":\"draft 2\"}");
    window.sessionStorage.setItem("unrelated", "keep");
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await api.logoutAdmin();
    expect(window.sessionStorage.getItem("hr-unsaved-edits:article-1")).toBeNull();
    expect(window.sessionStorage.getItem("hr-unsaved-edits:article-2")).toBeNull();
    expect(window.sessionStorage.getItem("unrelated")).toBe("keep");
  });
});
