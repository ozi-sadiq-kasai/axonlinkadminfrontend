import React from "react";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  ClinicianOverview, ProfileCompletionPanel, PersonalInformation, ProfessionalInformation, CredentialVerification,
} from "../Specialists/ClinicianProfileSections";
import { alliedReadiness, markIncomplete, medicalOfficerReadiness, specialistReadiness } from "./fixtures/clinicianReadiness";

// Each test states the server values it renders. The components only display them.
const indicator = (label) => screen.getByText(label, { selector: "span" }).closest("li");
const fieldRow = (label) => screen.getByText(label, { selector: "span" }).closest(".cp-field");
const credentialRow = (label) => screen.getByText(label, { selector: "b" }).closest(".cp-credential");
const overview = (readiness, subtitle = "Test") => <ClinicianOverview person={{ firstName: "Test", lastName: "Clinician" }} initials="TC" readiness={readiness} subtitle={subtitle} />;
const approvedCertificate = { certificateUrl: "https://files.invalid/signed", certificateName: "certificate.pdf", certificateStatus: "APPROVED", registrationNumber: "REG-1", institution: "College" };
const pendingCertificate = { ...approvedCertificate, certificateStatus: "PENDING_VERIFICATION" };

describe("completion per classification", () => {
  it.each([
    ["Specialist", () => specialistReadiness()],
    ["Medical Officer", () => medicalOfficerReadiness()],
    ["Allied Medical Officer", () => alliedReadiness(approvedCertificate)],
  ])("a complete %s profile shows 100% with no missing checkpoints or fields", (_, build) => {
    render(<ProfileCompletionPanel readiness={build()} />);
    expect(screen.getByText(/Professional Profile Completion: 100%/)).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Professional profile completion" })).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getAllByText("None").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Optional, not provided/)).not.toBeInTheDocument();
  });

  it("an incomplete specialist lists the checkpoint and the missing field, and recounts the percentage", () => {
    const readiness = markIncomplete(specialistReadiness(), "gender", "gender");
    render(<ProfileCompletionPanel readiness={readiness} />);
    expect(screen.getByText(/Professional Profile Completion: 90%/)).toBeInTheDocument(); // 9 of 10 Specialist checkpoints
    const checkpoints = screen.getByRole("heading", { name: "Incomplete compulsory checkpoints" }).parentElement;
    expect(within(checkpoints).getByText("Gender")).toBeInTheDocument();
    const missing = screen.getByRole("heading", { name: "Missing compulsory fields" }).parentElement;
    expect(within(missing).getByText("Gender")).toBeInTheDocument();
  });

  it("a Medical Officer missing availability shows availability as incomplete, not as a Specialist exemption", () => {
    const readiness = markIncomplete(medicalOfficerReadiness({ availability: { status: "NOT_CONFIGURED", enabled: true, configured: false, requiredForCompletion: true } }), "availability", "availability");
    render(<><ProfileCompletionPanel readiness={readiness} /></>);
    const checkpoints = screen.getByRole("heading", { name: "Incomplete compulsory checkpoints" }).parentElement;
    expect(within(checkpoints).getByText("Availability")).toBeInTheDocument();
  });
});

describe("personal and professional fields", () => {
  it("shows a missing compulsory field as Not provided with a Missing tag", () => {
    const readiness = markIncomplete(specialistReadiness(), "gender", "gender");
    render(<PersonalInformation readiness={readiness} values={{ gender: null }} />);
    expect(fieldRow("Gender")).toHaveTextContent("Not provided");
    expect(fieldRow("Gender")).toHaveTextContent("Missing");
  });

  it("shows an optional field that is absent as Optional — Not provided", () => {
    const readiness = alliedReadiness({ ...approvedCertificate, registrationNumber: undefined, institution: undefined });
    render(<ProfessionalInformation readiness={readiness} values={{}} classification="ALLIED_MEDICAL_OFFICER" />);
    expect(fieldRow("Registration number")).toHaveTextContent("Optional — Not provided");
    expect(fieldRow("Institution")).toHaveTextContent("Optional — Not provided");
  });

  it("renders every address component the server returns", () => {
    const readiness = specialistReadiness();
    render(<PersonalInformation readiness={readiness} values={{ state: "Lagos", lga: "Ikeja", area: "Alausa", addressLine: "1 Health Street" }} />);
    expect(fieldRow("State")).toHaveTextContent("Lagos");
    expect(fieldRow("LGA")).toHaveTextContent("Ikeja");
    expect(fieldRow("Area")).toHaveTextContent("Alausa");
    expect(fieldRow("Address line")).toHaveTextContent("1 Health Street");
  });

  it("shows the Allied classification label in the professional section heading", () => {
    render(<ProfessionalInformation readiness={alliedReadiness(approvedCertificate)} values={{}} classification="ALLIED_MEDICAL_OFFICER" />);
    expect(screen.getByRole("heading", { name: "Professional information · Allied Medical Officer" })).toBeInTheDocument();
  });
});

describe("verification indicators are separate", () => {
  it("shows account, email and professional credential status as separate indicators", () => {
    const readiness = alliedReadiness(pendingCertificate);
    render(overview(readiness));
    expect(indicator("Account")).toHaveTextContent("Active");
    expect(indicator("Email verification")).toHaveTextContent("Verified");
    expect(indicator("Professional credentials")).toHaveTextContent("Pending approval");
  });

  it("a submitted but unapproved credential shows the separate-status note beside a complete profile", () => {
    const readiness = alliedReadiness(pendingCertificate);
    render(<ProfileCompletionPanel readiness={readiness} />);
    expect(screen.getByText(/Profile completion and credential approval are separate/)).toBeInTheDocument();
    expect(screen.getByText(/Professional Profile Completion: 100%/)).toBeInTheDocument();
  });

  it("a rejected credential shows the reason and the resubmission requirement", () => {
    const readiness = alliedReadiness({ ...approvedCertificate, certificateStatus: "REJECTED", certificateRejectionReason: "Certificate is unreadable" });
    render(<><ClinicianOverview person={{ firstName: "A", lastName: "B" }} initials="AB" readiness={readiness} subtitle="x" /><CredentialVerification readiness={readiness} documents={{}} onReview={vi.fn()} /></>);
    expect(indicator("Professional credentials")).toHaveTextContent("Rejected");
    const row = credentialRow("Professional Certificate");
    expect(within(row).getByText("Rejected")).toBeInTheDocument();
    expect(within(row).getByText("Reason: Certificate is unreadable")).toBeInTheDocument();
    expect(within(row).getByText("A fresh certificate or licence is required before resubmission.")).toBeInTheDocument();
  });

  it("a revoked specialist shows Revoked as the professional credential status", () => {
    const readiness = specialistReadiness({ professionalVerification: { status: "REVOKED", verificationStatus: "unverified", credentialsApproved: false } });
    render(overview(readiness));
    expect(indicator("Professional credentials")).toHaveTextContent("Revoked");
  });
});

describe("Allied credentials are one-of", () => {
  it("states that one approved certificate or licence is required and marks the licence row as not submitted", () => {
    const onReview = vi.fn();
    render(<CredentialVerification readiness={alliedReadiness(pendingCertificate)} documents={{ CERTIFICATE: { url: "https://files.invalid/signed" } }} onReview={onReview} />);
    expect(screen.getByText("One approved professional certificate or professional licence is required. Both are not required.")).toBeInTheDocument();
    expect(credentialRow("Professional Licence")).toHaveTextContent("Not submitted");
    expect(credentialRow("Professional Licence")).toHaveTextContent("No document submitted");
    fireEvent.click(within(credentialRow("Professional Certificate")).getByRole("button", { name: "Review document" }));
    expect(onReview).toHaveBeenCalledWith("CERTIFICATE");
  });

  it("an Allied officer with no approved credential is not listed on Explore and cannot use clinical workflows", () => {
    const readiness = alliedReadiness(pendingCertificate);
    render(<>{overview(readiness, "Allied")}<ProfileCompletionPanel readiness={readiness} /></>);
    expect(screen.getByText("Not listed on Explore:")).toBeInTheDocument();
    expect(screen.getByText("Clinical workflow access is restricted:")).toBeInTheDocument();
    expect(indicator("Explore listing")).toHaveTextContent("Not listed");
  });
});

describe("Explore, booking and availability", () => {
  it("a Specialist without configured availability is not listed on Explore and the missing availability is highlighted", () => {
    const readiness = markIncomplete(specialistReadiness({
      availability: { status: "NOT_CONFIGURED", enabled: true, configured: false, requiredForCompletion: true },
      clinicalWorkflow: { eligible: false, reasons: [{ code: "PROFILE_INCOMPLETE", message: "Compulsory profile information missing: Availability." }] },
      explore: { eligible: false, reasons: [{ code: "PROFILE_INCOMPLETE", message: "Compulsory profile information missing: Availability." }] },
      booking: { eligible: false, status: "NOT_ELIGIBLE", reasons: [{ code: "PROFILE_INCOMPLETE", message: "Compulsory profile information missing: Availability." }], bookableSlots: { evaluated: false, timeZone: "Africa/Lagos", from: null, to: null, days: 7, count: 0, nextScheduledAt: null } },
    }), "availability", "availability");
    render(<>{overview(readiness, "Specialist")}<ProfileCompletionPanel readiness={readiness} /></>);
    expect(screen.getByText(/Professional Profile Completion: 90%/)).toBeInTheDocument();
    expect(screen.getByText("Not listed on Explore:")).toBeInTheDocument();
    expect(screen.getAllByText("Compulsory profile information missing: Availability.", { selector: "li" }).length).toBeGreaterThan(0);
    expect(indicator("Explore listing")).toHaveTextContent("Not listed");
    expect(indicator("Availability configuration")).toHaveTextContent("Not configured");
    const checkpoints = screen.getByRole("heading", { name: "Incomplete compulsory checkpoints" }).parentElement;
    expect(within(checkpoints).getByText("Availability").closest("li")).toHaveClass("cp-missing-highlight");
    expect(screen.getByRole("note")).toHaveTextContent("Availability is missing.");
  });

  it("a Medical Officer is not listed on Explore, with the server reason shown", () => {
    const readiness = medicalOfficerReadiness({ explore: { eligible: false, reasons: [{ code: "CLASSIFICATION_NOT_EXPLORE", message: "Medical Officers are not listed on Explore." }] } });
    render(<>{overview(readiness, "Medical Officer")}<ProfileCompletionPanel readiness={readiness} /></>);
    expect(screen.getByText("Not listed on Explore:")).toBeInTheDocument();
    expect(screen.getByText("Medical Officers are not listed on Explore.")).toBeInTheDocument();
    expect(indicator("Explore listing")).toHaveTextContent("Not listed");
  });

  it("an Allied officer without availability is incomplete and shows availability as not configured", () => {
    const readiness = markIncomplete(alliedReadiness(approvedCertificate, { availability: { status: "NOT_CONFIGURED", enabled: true, configured: false, requiredForCompletion: true } }), "availability", "availability");
    render(<>{overview(readiness, "Allied")}<ProfileCompletionPanel readiness={readiness} /></>);
    expect(screen.getByText(/Professional Profile Completion: 88%/)).toBeInTheDocument();
    expect(indicator("Availability configuration")).toHaveTextContent("Not configured");
  });

  it("separates configured availability from bookable slots in the window", () => {
    const readiness = specialistReadiness({
      booking: { eligible: true, status: "NO_BOOKABLE_SLOTS_IN_WINDOW", reasons: [], bookableSlots: { evaluated: true, timeZone: "Africa/Lagos", from: "2026-12-08", to: "2026-12-14", days: 7, count: 0, nextScheduledAt: null } },
    });
    render(<>{overview(readiness, "Specialist")}<ProfileCompletionPanel readiness={readiness} /></>);
    expect(indicator("Availability configuration")).toHaveTextContent("Configured");
    expect(indicator("Booking")).toHaveTextContent("No slots in window");
    expect(screen.getByText("No bookable slots from 2026-12-08 to 2026-12-14 (Africa/Lagos).")).toBeInTheDocument();
  });
});

describe("responsive layout", () => {
  it("the stylesheet collapses the indicator grid and the profile layout at narrow widths", () => {
    const css = readFileSync(resolve(process.cwd(), "src/Specialists/clinicianProfile.css"), "utf8");
    expect(css).toMatch(/@media \(max-width: 760px\)/);
    expect(css).toMatch(/\.cp-indicators \{[^}]*minmax\(150px, 1fr\)/);
  });

  it("the overview renders its indicator list as a labelled group", () => {
    render(overview(specialistReadiness()));
    expect(screen.getByRole("list", { name: "Profile status" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(9);
  });
});

describe("approval of licence and degree submissions", () => {
  it("a pending licence shows that approval is blocked and names the missing supporting information", () => {
    const readiness = specialistReadiness();
    const licence = readiness.credentials.items.find((item) => item.documentKey === "LICENSE");
    licence.state = "PENDING_VERIFICATION";
    const documents = { LICENSE: { present: true, verified: false, approvalMissing: ["Issuing authority", "Issue date"], url: "https://files.invalid/licence" } };
    render(<CredentialVerification readiness={readiness} documents={documents} onReview={vi.fn()} />);
    expect(credentialRow("Medical Licence")).toHaveTextContent("Approval blocked: supporting information missing, Issuing authority, Issue date.");
  });

  it("an approved or fully supported submission shows no blocked-approval line", () => {
    const readiness = specialistReadiness();
    render(<CredentialVerification readiness={readiness} documents={{ LICENSE: { present: true, approvalMissing: [] }, DEGREE: { present: true, approvalMissing: ["Graduation year"] } }} onReview={vi.fn()} />);
    expect(screen.queryByText(/Approval blocked/)).not.toBeInTheDocument();
  });

  it("an Allied licence uses the review key the API accepts, not the backend's checkpoint key", () => {
    const onReview = vi.fn();
    const readiness = alliedReadiness(pendingCertificate);
    readiness.credentials.items = [{ key: "professionalLicence", label: "Professional Licence", required: false, documentKey: "LICENCE", state: "PENDING_VERIFICATION", reason: null }];
    render(<CredentialVerification readiness={readiness} documents={{ LICENSE: { present: true, approvalMissing: ["Folio number"] } }} onReview={onReview} />);
    expect(credentialRow("Professional Licence")).toHaveTextContent("Approval blocked: supporting information missing, Folio number.");
    fireEvent.click(within(credentialRow("Professional Licence")).getByRole("button", { name: "Review document" }));
    expect(onReview).toHaveBeenCalledWith("LICENSE");
  });
});
