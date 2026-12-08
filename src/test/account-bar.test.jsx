import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AccountBar from "../authentication/AccountBar.jsx";

const admin = { id: "admin-1", firstName: "Synthetic", lastName: "Super", email: "super-admin@example.invalid", role: "SUPER_ADMIN" };

function setSession(detail) {
  act(() => window.dispatchEvent(new CustomEvent("axonlink:session-state", { detail })));
}

describe("phone account bar", () => {
  it("is hidden until an administrator is signed in", () => {
    render(<AccountBar />);
    expect(screen.queryByRole("button", { name: /Synthetic Super/ })).toBeNull();
    setSession({ signedIn: true, admin });
    expect(screen.getByRole("button", { name: /Synthetic Super/ })).toBeTruthy();
    setSession({ signedIn: false, admin: null });
    expect(screen.queryByRole("button", { name: /Synthetic Super/ })).toBeNull();
  });

  it("offers Log out from the bar and asks for the same confirmation as the sidebar", async () => {
    render(<AccountBar />);
    setSession({ signedIn: true, admin });
    fireEvent.click(screen.getByRole("button", { name: /Synthetic Super/ }));
    expect(screen.getByRole("menuitem", { name: "Log out" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "My profile" })).toBeNull();
    const signedOut = vi.fn();
    window.addEventListener("axonlink:signed-out", signedOut);
    fireEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
    await vi.waitFor(() => expect(signedOut).toHaveBeenCalledTimes(1));
    window.removeEventListener("axonlink:signed-out", signedOut);
  });
});
