import React from "react";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getCurrentAdmin: vi.fn(),
  getDashboard: vi.fn(),
  getAppSpecialists: vi.fn(),
  getAppPatients: vi.fn(),
  getAppFacilities: vi.fn(),
  getAppAlliedMedicalOfficers: vi.fn(),
  getAppGuestClinicians: vi.fn(),
}));
vi.mock("../authentication/authApi", () => api);
vi.mock("../authentication/AuthenticationApp", () => ({ default: () => <div>Admin sign in</div> }));

import App from "../App";
import Dashboard from "../Dashboard/dashboard/Dashboard";
import Specialists from "../Specialists/Specialists";
import Facilities from "../Facilities/Facilities";
import { UsersSubmenu, USERS_SUBSECTIONS } from "../navigation/UsersSubmenu";
import { canOpenScreen } from "../accessControl";

const SUBSECTION_LABELS = ["Patients", "Specialists", "Medical Officers", "Allied Medical Officers", "Facilities"];
const SUPER = { id: "s", role: "SUPER_ADMIN", firstName: "Sam", lastName: "Admin" };
const SUPPORT = { id: "p", role: "SUPPORT", firstName: "Pat", lastName: "Support" };
const ADMIN = { id: "a", role: "ADMIN", firstName: "Ann", lastName: "Admin" };

const dashboardLabels = ["Total Patients", "Appointment Today", "Referrals Today", "On-Going Consultation", "Appointments Completed", "Total Specialists", "Total Medical Officers", "Total Allied Medical Officers", "Total Facilities"];
const dashboardPayload = { overview: dashboardLabels.map((label) => ({ label, value: 0 })), appointmentTrend: [], referralTrend: [], attentionNeeded: [], recentActivities: [], topFacilities: [], topSpecialists: [] };

// Sidebar buttons in document order, limited to the MAIN navigation block.
function mainNavLabels(container) {
  const aside = container.querySelector("aside");
  // The account menu trigger sits in the sidebar but is not a navigation item.
  return Array.from(aside.querySelectorAll("button:not(.account-menu__trigger)")).map((button) => button.textContent.replace(/^[^\p{L}]+/u, "").trim());
}

function sidebarSubmenuLabels(container) {
  return Array.from(container.querySelectorAll(".users-submenu__item")).map((button) => button.textContent.trim());
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getCurrentAdmin.mockResolvedValue(SUPER);
  api.getDashboard.mockResolvedValue(dashboardPayload);
  api.getAppSpecialists.mockResolvedValue({ specialists: [], overview: {}, pagination: { page: 1, pages: 1, total: 0 } });
  api.getAppPatients.mockResolvedValue({ patients: [], pagination: { page: 1, pages: 1, total: 0 } });
  api.getAppFacilities.mockResolvedValue({ facilities: [], pagination: { page: 1, pages: 1, total: 0 } });
  api.getAppAlliedMedicalOfficers.mockResolvedValue({ officers: [], pagination: { page: 1, pages: 1, total: 0 } });
  api.getAppGuestClinicians.mockResolvedValue({ guestClinicians: [], pagination: { page: 1, pages: 1, total: 0 } });
});

describe("Users submenu definition", () => {
  it("lists the five subsections in the required order", () => {
    expect(USERS_SUBSECTIONS.map((item) => item.label)).toEqual(SUBSECTION_LABELS);
  });

  it("shows Allied Medical Officers only to roles that may open it", () => {
    expect(canOpenScreen("SUPER_ADMIN", "allied-medical-officers")).toBe(true);
    expect(canOpenScreen("SUPPORT", "allied-medical-officers")).toBe(false);
    expect(canOpenScreen("ADMIN", "medical-officers")).toBe(false);
    expect(canOpenScreen("SUPPORT", "medical-officers")).toBe(true);
  });
});

describe("UsersSubmenu", () => {
  it("renders the subsections in order for a super admin and marks only the active one", () => {
    render(<UsersSubmenu role="SUPER_ADMIN" activeScreen="medical-officers" onNavigate={() => {}} />);
    expect(sidebarSubmenuLabels(document.body)).toEqual(SUBSECTION_LABELS);
    const active = screen.getAllByRole("button").filter((button) => button.getAttribute("aria-current") === "page");
    expect(active.map((button) => button.textContent)).toEqual(["Medical Officers"]);
  });

  it("hides the roles' inaccessible subsections", () => {
    render(<UsersSubmenu role="SUPPORT" activeScreen="patients" onNavigate={() => {}} />);
    expect(sidebarSubmenuLabels(document.body)).toEqual(["Patients", "Specialists", "Medical Officers", "Facilities"]);
  });

  it("navigates to the selected subsection", () => {
    const onNavigate = vi.fn();
    render(<UsersSubmenu role="SUPER_ADMIN" activeScreen="patients" onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("button", { name: "Facilities" }));
    expect(onNavigate).toHaveBeenCalledWith("facilities");
  });
});

describe("Sidebar hierarchy on real screens", () => {
  it("places the submenu directly under Users on the Specialists screen, with Specialists active", async () => {
    const { container } = render(<Specialists currentAdmin={SUPER} onNavigate={() => {}} />);
    await waitFor(() => expect(api.getAppSpecialists).toHaveBeenCalled());
    expect(mainNavLabels(container)).toEqual(["Dashboard", "Users", ...SUBSECTION_LABELS, "Referrals", "Activities", "Reports", "Role & Access", "System Control", "Notification"]);
    const active = Array.from(container.querySelectorAll("[aria-current='page']")).map((node) => node.textContent);
    expect(active).toEqual(["Specialists"]);
  });

  it("places the submenu directly under Users on the Facilities screen, with Facilities active", async () => {
    const { container } = render(<Facilities currentAdmin={SUPER} onNavigate={() => {}} />);
    await waitFor(() => expect(api.getAppFacilities).toHaveBeenCalled());
    expect(sidebarSubmenuLabels(container)).toEqual(SUBSECTION_LABELS);
    expect(Array.from(container.querySelectorAll("[aria-current='page']")).map((node) => node.textContent)).toEqual(["Facilities"]);
  });

  it("keeps the Users submenu out of the Reports item", async () => {
    const { container } = render(<Specialists currentAdmin={SUPER} onNavigate={() => {}} />);
    await waitFor(() => expect(api.getAppSpecialists).toHaveBeenCalled());
    const reports = Array.from(container.querySelectorAll("aside button")).find((button) => button.textContent.includes("Reports"));
    expect(reports.nextElementSibling?.classList.contains("users-submenu")).toBe(false);
  });
});

describe("Dashboard navigation", () => {
  it("opens the Users subsections from the sidebar submenu", async () => {
    const onNavigate = vi.fn();
    render(<Dashboard currentAdmin={SUPER} onNavigate={onNavigate} />);
    await screen.findByText("Total Patients");
    fireEvent.click(screen.getByRole("button", { name: /Users/ }));
    expect(sidebarSubmenuLabels(document.body)).toEqual(SUBSECTION_LABELS);
    fireEvent.click(screen.getByRole("button", { name: "Medical Officers" }));
    expect(onNavigate).toHaveBeenCalledWith("medical-officers");
  });

  it("makes the matching summary cards open their subsection", async () => {
    const onNavigate = vi.fn();
    render(<Dashboard currentAdmin={SUPER} onNavigate={onNavigate} />);
    await screen.findByText("Total Medical Officers");
    fireEvent.click(screen.getByRole("button", { name: /Total Medical Officers/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("medical-officers");
    fireEvent.click(screen.getByRole("button", { name: /Total Allied Medical Officers/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("allied-medical-officers");
    fireEvent.click(screen.getByRole("button", { name: /Total Facilities/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("facilities");
  });

  it("leaves summary cards static for roles without access to their subsection", async () => {
    render(<Dashboard currentAdmin={ADMIN} onNavigate={() => {}} />);
    await screen.findByText("Total Specialists");
    expect(screen.queryByRole("button", { name: /Total Specialists/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Total Allied Medical Officers/ })).not.toBeInTheDocument();
  });
});

describe("App routing and browser history", () => {
  it("opens a subsection from a direct URL and keeps Users active after a refresh", async () => {
    history.replaceState({}, "", "/?screen=medical-officers");
    const { container } = render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "Medical Officers" })).toBeInTheDocument();
    expect(sidebarSubmenuLabels(container)).toEqual(SUBSECTION_LABELS);
    expect(Array.from(container.querySelectorAll("[aria-current='page']")).map((node) => node.textContent)).toEqual(["Medical Officers"]);
  });

  it("follows browser back and forward between subsections", async () => {
    history.replaceState({}, "", "/?screen=patients");
    const { container } = render(<App />);
    await waitFor(() => expect(api.getAppPatients).toHaveBeenCalled());

    fireEvent.click(within(container.querySelector("aside")).getByRole("button", { name: "Facilities" }));
    await waitFor(() => expect(api.getAppFacilities).toHaveBeenCalled());
    expect(location.search).toBe("?screen=facilities");

    history.back();
    await waitFor(() => expect(Array.from(container.querySelectorAll("[aria-current='page']")).map((node) => node.textContent)).toEqual(["Patients"]));

    history.forward();
    await waitFor(() => expect(Array.from(container.querySelectorAll("[aria-current='page']")).map((node) => node.textContent)).toEqual(["Facilities"]));
  });

  it("blocks a direct URL to Medical Officers for a role without user access", async () => {
    api.getCurrentAdmin.mockResolvedValue(ADMIN);
    history.replaceState({}, "", "/?screen=medical-officers");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Access restricted" })).toBeInTheDocument();
  });

  it("hides Allied Medical Officers from the submenu for a support role", async () => {
    api.getCurrentAdmin.mockResolvedValue(SUPPORT);
    history.replaceState({}, "", "/?screen=facilities");
    const { container } = render(<App />);
    await waitFor(() => expect(api.getAppFacilities).toHaveBeenCalled());
    expect(sidebarSubmenuLabels(container)).toEqual(["Patients", "Specialists", "Medical Officers", "Facilities"]);
  });
});
