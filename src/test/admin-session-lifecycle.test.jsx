import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: body === undefined ? {} : { "content-type": "application/json" } });
const session = { accessToken: "access-1", admin: { id: "admin-1", email: "admin@example.test", role: "SUPER_ADMIN", firstName: "A", lastName: "B" } };

async function loadModules() {
  vi.resetModules();
  const api = await import("../authentication/authApi.js");
  const bus = await import("../authentication/sessionBus.js");
  return { api, bus };
}

describe("session lifecycle in the admin console", () => {
  let fetchMock;

  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("logout revokes on the server, clears in-memory state and recovery drafts, and announces to other tabs", async () => {
    const { api } = await loadModules();
    fetchMock.mockImplementation(async (url) => (String(url).endsWith("/api/auth/refresh") ? json(200, session) : json(204)));
    await api.refreshSession();
    window.sessionStorage.setItem("hr-unsaved-edits:a1", "{}");
    window.sessionStorage.setItem("unrelated-key", "keep");

    const announced = [];
    const channel = new BroadcastChannel("axonlink-admin-session");
    channel.onmessage = (event) => announced.push(event.data);

    await api.logoutAdmin();
    await new Promise((resolve) => setTimeout(resolve, 20));
    channel.close();

    const logoutCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/api/auth/logout"));
    expect(logoutCall[1].method).toBe("POST");
    expect(logoutCall[1].headers["Content-Type"]).toBe("application/json");
    expect(window.sessionStorage.getItem("hr-unsaved-edits:a1")).toBeNull();
    expect(window.sessionStorage.getItem("unrelated-key")).toBe("keep");
    expect(announced).toEqual([{ type: "signed-out" }]);
  });

  it("a rejected read after the refresh cookie has expired ends the local session and tells the shell", async () => {
    const { api } = await loadModules();
    // A session exists first, then the refresh cookie expires.
    fetchMock.mockImplementation(async (url) => (String(url).endsWith("/api/auth/refresh") ? json(200, session) : json(500, {})));
    await api.refreshSession();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url) => (String(url).endsWith("/api/auth/refresh") ? json(401, { message: "expired" }) : json(401, { message: "no" })));

    const events = [];
    const listener = (event) => events.push(event.detail);
    window.addEventListener("axonlink:session-ended", listener);
    await expect(api.getAdminManagementOverview()).rejects.toMatchObject({ status: 401 });
    window.removeEventListener("axonlink:session-ended", listener);

    expect(events).toEqual([{ reason: "expired" }]);
  });

  it("a successful renewal replays a read once and does not end the session", async () => {
    const { api } = await loadModules();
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
    await expect(api.getAdminManagementOverview()).resolves.toEqual({ admins: [] });
    expect(overviewCalls).toBe(2);
  });

  it("serialises refreshes across tabs with the Web Locks API when it is available", async () => {
    const { api } = await loadModules();
    const lockRequests = [];
    vi.stubGlobal("navigator", { ...navigator, locks: { request: vi.fn(async (name, task) => { lockRequests.push(name); return task(); }) } });
    fetchMock.mockImplementation(async () => json(200, session));
    await api.refreshSession();
    expect(lockRequests).toEqual(["axonlink-admin-session-refresh"]);
  });

  it("unsaved-change registry reports whether any editor would lose work", async () => {
    const { bus } = await loadModules();
    expect(bus.hasUnsavedChanges()).toBe(false);
    bus.setUnsavedChanges("health-resources", true);
    expect(bus.hasUnsavedChanges()).toBe(true);
    bus.setUnsavedChanges("health-resources", false);
    expect(bus.hasUnsavedChanges()).toBe(false);
  });

  it("asks other tabs about unsaved changes and reports those that answer yes", async () => {
    const { bus } = await loadModules();
    // Another console window is simulated by a second channel that answers the question.
    const otherWindow = new BroadcastChannel("axonlink-admin-session");
    otherWindow.onmessage = (event) => {
      if (event.data?.type === "unsaved-check") {
        otherWindow.postMessage({ type: "unsaved-status", requestId: event.data.requestId, hasUnsaved: true });
      }
    };
    const found = await bus.askOtherTabsForUnsavedChanges();
    otherWindow.close();
    expect(found).toBe(true);
  });

  it("reports no unsaved changes when no other window answers", async () => {
    const { bus } = await loadModules();
    await expect(bus.askOtherTabsForUnsavedChanges()).resolves.toBe(false);
  });
});

describe("sign-out control", () => {
  let fetchMock;

  beforeEach(() => {
    window.sessionStorage.clear();
    fetchMock = vi.fn(async () => json(204));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function renderControl() {
    vi.resetModules();
    const { default: AccountMenu } = await import("../authentication/AccountMenu.jsx");
    const { setUnsavedChanges } = await import("../authentication/sessionBus.js");
    const view = render(<AccountMenu className="test-account"><span>Synthetic Super</span></AccountMenu>);
    return { ...view, setUnsavedChanges };
  }

  // Logout is offered from the administrator's account menu, so open that first.
  function openLogout() {
    fireEvent.click(screen.getByRole("button", { name: /Synthetic Super/ }));
    return screen.getByRole("menuitem", { name: "Log out" });
  }

  it("keeps Logout inside the account menu and closed until opened", async () => {
    await renderControl();
    expect(screen.queryByRole("menuitem", { name: "Log out" })).toBeNull();
    expect(openLogout()).toBeTruthy();
  });

  it("closes the account menu on Escape", async () => {
    await renderControl();
    openLogout();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menuitem", { name: "Log out" })).toBeNull();
  });

  it("signs out directly when nothing would be lost", async () => {
    const { container } = await renderControl();
    const signedOut = vi.fn();
    window.addEventListener("axonlink:signed-out", signedOut);
    fireEvent.click(openLogout());
    await waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
    window.removeEventListener("axonlink:signed-out", signedOut);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/api/auth/logout"))).toBe(true);
  });

  it("warns before discarding unsaved Health Resources changes and only signs out after confirmation", async () => {
    const { setUnsavedChanges } = await renderControl();
    const signedOut = vi.fn();
    window.addEventListener("axonlink:signed-out", signedOut);
    setUnsavedChanges("health-resources", true);

    fireEvent.click(openLogout());
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/unsaved Health Resources changes/i)).toBeTruthy();
    expect(signedOut).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/api/auth/logout"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(signedOut).not.toHaveBeenCalled();

    fireEvent.click(openLogout());
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
    window.removeEventListener("axonlink:signed-out", signedOut);
  });
});
