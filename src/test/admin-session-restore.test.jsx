import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const admin = { id: "admin-1", email: "admin@example.test", firstName: "Synthetic", lastName: "Super", role: "SUPER_ADMIN" };

describe("opening the console at its root address", () => {
  let fetchMock;

  beforeEach(() => {
    vi.resetModules();
    window.history.replaceState({}, "", "/");
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubBackend({ refreshOk }) {
    fetchMock = vi.fn(async (url) => {
      const path = String(url);
      if (path.endsWith("/api/auth/refresh")) return refreshOk ? json(200, { accessToken: "a", admin }) : json(401, { message: "Refresh token required." });
      if (path.endsWith("/api/auth/me")) return json(200, { admin });
      return json(500, { message: "not stubbed" });
    });
    vi.stubGlobal("fetch", fetchMock);
  }

  it("restores a signed-in session without asking for the password again", async () => {
    stubBackend({ refreshOk: true });
    vi.resetModules();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    const [accountButton] = await screen.findAllByRole("button", { name: /Synthetic Super/ });
    fireEvent.click(accountButton);
    expect(screen.getByRole("menuitem", { name: "Log out" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Log In" })).toBeNull();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/api/auth/refresh"))).toBe(true);
  });

  it("shows the sign-in form when there is no valid session", async () => {
    stubBackend({ refreshOk: false });
    vi.resetModules();
    const { default: App } = await import("../App.jsx");
    render(<App />);
    expect(await screen.findByRole("button", { name: "Log In" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Checking your admin session/)).toBeNull());
    expect(screen.queryByRole("button", { name: /Synthetic Super/ })).toBeNull();
  });
});
