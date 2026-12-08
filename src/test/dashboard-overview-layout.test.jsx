import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getDashboard: vi.fn(),
}));
vi.mock("../authentication/authApi", () => api);

import Dashboard from "../Dashboard/dashboard/Dashboard";
import { dashboardMetricLabels, dashboardMetricRows } from "../Dashboard/dashboard/dashboardData";

const SUPER = { id: "s", role: "SUPER_ADMIN", firstName: "Sam", lastName: "Admin" };
const TOTALS = ["Total Patients", "Total Specialists", "Total Medical Officers", "Total Allied Medical Officers", "Total Facilities"];
const OPERATIONS = ["Appointment Today", "Referrals Today", "On-Going Consultation", "Appointments Completed"];

// Each label gets a distinct value so the test can confirm each card shows its own count.
const overview = dashboardMetricLabels.map((label, index) => ({ label, value: index + 1 }));
const payload = { overview, appointmentTrend: [], referralTrend: [], attentionNeeded: [], recentActivities: [], topFacilities: [], topSpecialists: [] };

function renderedRows(container) {
  return Array.from(container.querySelectorAll(".overview-grid")).map((grid) =>
    Array.from(grid.children).map((card) => card.querySelector("span").textContent)
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getDashboard.mockResolvedValue(payload);
});

describe("Overview row definition", () => {
  it("puts the five totals on row one and the four operational counts on row two, in order", () => {
    expect(dashboardMetricRows).toEqual([TOTALS, OPERATIONS]);
  });

  it("uses every dashboard label exactly once", () => {
    const flattened = dashboardMetricRows.flat();
    expect(flattened).toHaveLength(dashboardMetricLabels.length);
    expect([...flattened].sort()).toEqual([...dashboardMetricLabels].sort());
  });
});

describe("Overview rendering", () => {
  it("renders the totals row and then the operational row", async () => {
    const { container } = render(<Dashboard currentAdmin={SUPER} onNavigate={() => {}} />);
    await screen.findByText("Total Patients");
    const rows = renderedRows(container);
    expect(rows).toEqual([TOTALS, OPERATIONS]);
    expect(container.querySelector(".overview-grid--totals").children).toHaveLength(5);
    expect(container.querySelector(".overview-grid--operations").children).toHaveLength(4);
  });

  it("shows each label with its own value", async () => {
    const { container } = render(<Dashboard currentAdmin={SUPER} onNavigate={() => {}} />);
    await screen.findByText("Total Patients");
    const cards = Array.from(container.querySelectorAll(".overview-grid .metric-card"));
    cards.forEach((card) => {
      const label = card.querySelector("span").textContent;
      const expected = overview.find((item) => item.label === label).value;
      expect(card.querySelector("strong").textContent).toBe(String(expected));
    });
  });

  it("keeps summary cards clickable where the role allows it", async () => {
    const onNavigate = vi.fn();
    const { container } = render(<Dashboard currentAdmin={SUPER} onNavigate={onNavigate} />);
    await screen.findByText("Total Patients");
    fireEvent.click(screen.getByRole("button", { name: /Total Facilities/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("facilities");
    fireEvent.click(screen.getByRole("button", { name: /Total Specialists/ }));
    expect(onNavigate).toHaveBeenLastCalledWith("specialists");
    // Operational cards stay static.
    expect(container.querySelector(".overview-grid--operations .metric-card--link")).toBeNull();
  });
});
