import { describe, expect, it } from "vitest";
import { dashboardMetricLabels, isDashboardData } from "../Dashboard/dashboard/dashboardData";

const emptyPayload = {
  overview: dashboardMetricLabels.map(label => ({ label, value: 0 })),
  appointmentTrend: [], referralTrend: [], attentionNeeded: [], recentActivities: [], topFacilities: [], topSpecialists: [],
};

describe("dashboard classification metrics", () => {
  it("shows the three clinician classification cards and total facilities, and no active facility or active specialist card", () => {
    expect(dashboardMetricLabels).toEqual([
      "Total Patients", "Appointment Today", "Referrals Today", "On-Going Consultation",
      "Appointments Completed", "Total Specialists", "Total Medical Officers", "Total Allied Medical Officers", "Total Facilities",
    ]);
    expect(dashboardMetricLabels).not.toContain("Active Facility");
    expect(dashboardMetricLabels).not.toContain("Active Specialist");
  });

  it("requires every metric card to be present with a non-negative count", () => {
    expect(isDashboardData(emptyPayload)).toBe(true);
    const missingAllied = { ...emptyPayload, overview: emptyPayload.overview.filter(item => item.label !== "Total Allied Medical Officers") };
    expect(isDashboardData(missingAllied)).toBe(false);
    const negative = { ...emptyPayload, overview: emptyPayload.overview.map(item => (item.label === "Total Specialists" ? { ...item, value: -1 } : item)) };
    expect(isDashboardData(negative)).toBe(false);
  });
});
