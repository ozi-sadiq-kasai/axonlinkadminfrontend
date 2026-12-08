import React from "react";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { beforeEach, expect, it, vi, describe } from "vitest";

const api = vi.hoisted(() => ({
  getAppSpecialists: vi.fn(),
  getAppSpecialist: vi.fn(),
  reviewAppSpecialistDocument: vi.fn(),
  grantAppPatientRecordAccess: vi.fn(),
  revokeAppPatientRecordAccess: vi.fn(),
  getAppClassificationRequests: vi.fn(),
  getAppAlliedMedicalOfficers: vi.fn(),
}));
vi.mock("../authentication/authApi", () => api);

import Specialists, { CredentialFolders } from "../Specialists/Specialists";
import MedicalOfficers from "../Specialists/MedicalOfficers";
import { medicalOfficerReadiness, specialistReadiness } from "./fixtures/clinicianReadiness";

const SUPER = { id: "s", role: "SUPER_ADMIN", firstName: "Sam", lastName: "Admin" };
const page = (overrides = {}) => ({ specialists: [], overview: {}, pagination: { page: 1, limit: 20, total: 0, pages: 0 }, ...overrides });
const row = (id, classification = "SPECIALIST") => ({
  id, firstName: `First${id}`, lastName: `Last${id}`, email: `${id}@example.test`, gender: "Female", accountStatus: "ACTIVE",
  professionalVerified: false, professionalVerificationStatus: "PENDING_VERIFICATION", submittedDocuments: [], clinicalClassification: classification,
  specialty: classification === "SPECIALIST" ? "Cardiology" : null, facility: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  history.replaceState({}, "", "/?screen=specialists");
  api.getAppSpecialists.mockResolvedValue(page());
});

const lastCall = () => api.getAppSpecialists.mock.calls.at(-1)[0];

describe("classification scoping of the clinician lists", () => {
  it("the Specialists screen requests only the SPECIALIST classification", async () => {
    render(<Specialists currentAdmin={SUPER} onNavigate={() => {}} />);
    await waitFor(() => expect(api.getAppSpecialists).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({ classification: "SPECIALIST", page: 1, search: "" });
  });

  it("the Medical Officers screen requests only the GENERALIST classification and has no placeholder", async () => {
    history.replaceState({}, "", "/?screen=medical-officers");
    render(<MedicalOfficers currentAdmin={SUPER} onNavigate={() => {}} />);
    await waitFor(() => expect(api.getAppSpecialists).toHaveBeenCalled());
    expect(lastCall()).toMatchObject({ classification: "GENERALIST" });
    expect(screen.queryByText(/not available yet/i)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Medical Officers" })).toBeInTheDocument();
  });

  it("shows the classification's own rows and labels, not specialist wording, on Medical Officers", async () => {
    api.getAppSpecialists.mockResolvedValue(page({ specialists: [row("g1", "GENERALIST")], overview: { total: 1, active: 1, inactive: 0, suspended: 0, unverified: 1, newSignups: 0, male: 0, female: 1 }, pagination: { page: 1, limit: 20, total: 1, pages: 1 } }));
    history.replaceState({}, "", "/?screen=medical-officers");
    render(<MedicalOfficers currentAdmin={SUPER} onNavigate={() => {}} />);
    expect((await screen.findAllByText("Firstg1 Lastg1")).length).toBe(2); // main list and Unverified table
    expect(screen.getByText("Total Medical Officer")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Search Medical Officers" })).toBeInTheDocument();
    expect(screen.queryByText("Total Specialist")).not.toBeInTheDocument();
  });

  it("an empty classification list shows an empty state, not an error", async () => {
    history.replaceState({}, "", "/?screen=medical-officers");
    render(<MedicalOfficers currentAdmin={SUPER} onNavigate={() => {}} />);
    expect(await screen.findByText("No medical officers found")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /pages/ })).not.toBeInTheDocument();
  });
});

describe("search and pagination within a classification", () => {
  it("paginates the filtered set and disables Previous on the first page", async () => {
    api.getAppSpecialists.mockImplementation(async ({ page: p = 1 } = {}) => page({ specialists: [row(`p${p}`, "GENERALIST")], pagination: { page: p, limit: 20, total: 45, pages: 3 } }));
    history.replaceState({}, "", "/?screen=medical-officers");
    render(<MedicalOfficers currentAdmin={SUPER} onNavigate={() => {}} />);
    const nav = await screen.findByRole("navigation", { name: "Medical Officers pages" });
    expect(within(nav).getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(within(nav).getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastCall()).toMatchObject({ page: 2, classification: "GENERALIST" }));
    expect(await screen.findByText("Page 2 of 3 · 45 total")).toBeInTheDocument();
  });

  it("a new search returns to page one within the same classification", async () => {
    api.getAppSpecialists.mockResolvedValue(page({ specialists: [row("x", "SPECIALIST")], pagination: { page: 1, limit: 20, total: 40, pages: 2 } }));
    render(<Specialists currentAdmin={SUPER} onNavigate={() => {}} />);
    const nav = await screen.findByRole("navigation", { name: "Specialists pages" });
    fireEvent.click(within(nav).getByRole("button", { name: "Next" }));
    await waitFor(() => expect(lastCall().page).toBe(2));
    fireEvent.change(screen.getByRole("textbox", { name: "Search Specialists" }), { target: { value: "cardio" } });
    await waitFor(() => expect(lastCall()).toMatchObject({ page: 1, search: "cardio", classification: "SPECIALIST" }));
  });
});

describe("credentials follow the classification rules", () => {
  const documents = {
    LICENSE: { present: true, verified: false, status: "PENDING_VERIFICATION", label: "Medical License" },
    DEGREE: { present: true, verified: false, status: "PENDING_VERIFICATION", label: "Medical Degree" },
    "SPECIALIZATION:cert-1": { present: true, verified: false, status: "PENDING_VERIFICATION", certificateTitle: "Cardiology Board" },
  };

  it("shows specialization certificates for specialists", () => {
    render(<CredentialFolders documents={documents} onSelect={() => {}} transitionReview={false} />);
    expect(screen.getByRole("heading", { name: "Specialization Certificates" })).toBeInTheDocument();
    expect(screen.getByText("Cardiology Board")).toBeInTheDocument();
  });

  it("does not impose or show specialization certificates for medical officers", () => {
    render(<CredentialFolders documents={documents} onSelect={() => {}} transitionReview={false} showSpecializations={false} />);
    expect(screen.queryByRole("heading", { name: "Specialization Certificates" })).not.toBeInTheDocument();
    expect(screen.queryByText("Cardiology Board")).not.toBeInTheDocument();
    expect(screen.getByText("Medical License")).toBeInTheDocument();
    expect(screen.getByText("Medical Degree")).toBeInTheDocument();
  });
});

describe("profile navigation", () => {
  const profile = (classification) => ({
    profileReadiness: classification === "SPECIALIST" ? specialistReadiness() : medicalOfficerReadiness(),
    specialist: { ...row("p1", classification), displayId: "D1", joinedAt: null, dateOfBirth: null, phone: null, verified: false, facilities: [] },
    summary: {}, employmentDocuments: [], appointments: [], referrals: [], accessGrants: [],
    documents: { LICENSE: { present: true, verified: false, status: "PENDING_VERIFICATION" }, DEGREE: { present: true, verified: false, status: "PENDING_VERIFICATION" } },
    verificationHistory: [], specializationTransitionReviewRequired: false,
  });

  it("a medical officer profile uses medical officer wording and returns to the Medical Officers list", async () => {
    api.getAppSpecialist.mockResolvedValue(profile("GENERALIST"));
    history.replaceState({}, "", "/?screen=medical-officers&specialistId=g1");
    render(<MedicalOfficers currentAdmin={SUPER} onNavigate={() => {}} />);
    expect(await screen.findByRole("button", { name: "← Back to medical officers" })).toBeInTheDocument();
    expect(screen.getByText(/Classification: Medical Officer/)).toBeInTheDocument();
    expect(screen.queryByText(/Specialty:/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "← Back to medical officers" }));
    expect(location.search).toBe("?screen=medical-officers");
    expect(await screen.findByRole("heading", { level: 2, name: "Medical Officers" })).toBeInTheDocument();
  });

  it("browser back from an open profile returns to the list without a reload", async () => {
    api.getAppSpecialist.mockResolvedValue(profile("SPECIALIST"));
    history.replaceState({}, "", "/?screen=specialists&specialistId=s1");
    render(<Specialists currentAdmin={SUPER} onNavigate={() => {}} />);
    expect(await screen.findByRole("button", { name: "← Back to specialists" })).toBeInTheDocument();
    act(() => { history.replaceState({}, "", "/?screen=specialists"); window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(await screen.findByRole("heading", { level: 2, name: "Specialists" })).toBeInTheDocument();
  });
});

