import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getAppPatient: vi.fn(),
  getAppPatients: vi.fn(),
}));

vi.mock("../authentication/authApi", () => api);

import Patients from "../Patients/Patients";

const patient = {
  id: "patient-123",
  userId: "user-123",
  firstName: "Test",
  lastName: "Patient",
  displayId: "AX-123",
  email: "patient@example.test",
  status: "ACTIVE",
  joinedAt: "2026-10-31T12:00:00Z",
};

const summary = {
  totalRecords: 1,
  totalAppointments: 0,
  completedAppointments: 0,
  pendingAppointments: 0,
  cancelledAppointments: 0,
  noShows: 0,
  completionRate: 0,
  specialistsSeen: 0,
  facilitiesVisited: 0,
  totalReferrals: 0,
  completedReferrals: 0,
  pendingReferrals: 0,
  declinedReferrals: 0,
  cancelledReferrals: 0,
};

const baseResponse = {
  patient,
  summary,
  activities: [],
  appointments: [],
  referrals: [],
  accessGrants: [],
  guestContributions: [],
  guestContributionsHasMore: false,
};

beforeEach(() => {
  window.history.replaceState({}, "", "?screen=patients&patientId=patient-123");
  api.getAppPatient.mockReset();
  api.getAppPatients.mockReset();
});

afterEach(() => {
  window.history.replaceState({}, "", "/");
});

const openGuestTab = async () => {
  render(
    <Patients
      currentAdmin={{
        id: "admin-123",
        firstName: "Test",
        lastName: "Admin",
        role: "SUPER_ADMIN",
      }}
      onNavigate={() => {}}
    />
  );

  fireEvent.click(
    await screen.findByRole("button", { name: "Guest contributions" })
  );
};

it("displays published guest contribution metadata without clinical content", async () => {
  api.getAppPatient.mockResolvedValue({
    ...baseResponse,
    guestContributionsHasMore: true,
    guestContributions: [{
      id: "submission-123",
      name: "Jane Smith",
      email: "guest@example.test",
      classification: "Specialist",
      facilityName: "Example Hospital",
      submittedAt: "2026-10-31T12:00:00Z",
      publishedRecordGroupId: "record-group-123",
      verificationLabel: "Unverified Guest Contributor",
    }],
  });

  await openGuestTab();

  expect(screen.getByText("Jane Smith")).toBeInTheDocument();
  expect(screen.getByText(/guest@example\.test/)).toBeInTheDocument();
  expect(screen.getByText(/Classification: Specialist/)).toBeInTheDocument();
  expect(screen.getByText(/Facility: Example Hospital/)).toBeInTheDocument();
  expect(screen.getByText(/record-group-123/)).toBeInTheDocument();
  expect(screen.getByText(/Unverified Guest Contributor/)).toBeInTheDocument();

  expect(
    screen.getByText(/Additional contributions exist/)
  ).toBeInTheDocument();

  expect(screen.queryByText(/clinical notes/i)).not.toBeInTheDocument();
  expect(api.getAppPatient).toHaveBeenCalledWith("patient-123");
});

it("shows the empty state when no published guest contributions exist", async () => {
  api.getAppPatient.mockResolvedValue(baseResponse);

  await openGuestTab();

  expect(
    screen.getByText("No published guest contributions found")
  ).toBeInTheDocument();

  expect(
    screen.queryByText(/Additional contributions exist/)
  ).not.toBeInTheDocument();
});
