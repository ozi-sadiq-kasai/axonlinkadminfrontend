// Test data shaped like the clinical backend's profileReadiness object. The screens under test render these values; they do not
// derive them. Each builder returns a complete profile and a test overrides only the parts it is about.

const PERSONAL_FIELDS = [
  ["firstName", "First name"], ["lastName", "Last name"], ["email", "Email"], ["phone", "Phone number"], ["dateOfBirth", "Date of birth"],
  ["gender", "Gender"], ["state", "State"], ["lga", "LGA"], ["area", "Area"], ["addressLine", "Address line"],
];

const field = (key, section, label, extra = {}) => ({
  key, section, label, compulsory: true, countedInCompletion: true, checkpointKey: null, state: "PROVIDED", ...extra,
});

const personalFields = () => PERSONAL_FIELDS.map(([key, label]) => field(key, "personal", label));

const checkpoints = (classification) => {
  const base = [
    { key: "gender", label: "Gender", required: true, completed: true, state: "COMPLETE" },
    { key: "dateOfBirth", label: "Date of Birth", required: true, completed: true, state: "COMPLETE" },
    { key: "phoneNumber", label: "Phone Number", required: true, completed: true, state: "COMPLETE" },
    { key: "address", label: "Address", required: true, completed: true, state: "COMPLETE" },
    { key: "professionalDetails", label: "Professional Details", required: true, completed: true, state: "COMPLETE" },
    { key: "employmentDocumentation", label: "Employment Documentation", required: true, completed: true, state: "COMPLETE" },
    { key: "availability", label: "Availability", required: classification !== "SPECIALIST", completed: true, state: "COMPLETE" },
    { key: "credentialsVerification", label: "Verification & Credentials", required: true, completed: true, state: "COMPLETE" },
  ];
  if (classification === "SPECIALIST") {
    base.splice(5, 0, { key: "hospitalAffiliations", label: "Hospital Affiliations", required: true, completed: true, state: "COMPLETE" });
    base.push({ key: "specializationCertificate", label: "Specialization Certificate", required: true, completed: true, state: "COMPLETE" });
  }
  return base;
};

// Recounts completion from the checkpoints, the same way the backend counts required checkpoints.
const finish = (readiness) => {
  const required = readiness.profileCompletion.checkpoints.filter((item) => item.required);
  const completedCount = required.filter((item) => item.completed).length;
  readiness.profileCompletion = {
    ...readiness.profileCompletion,
    completedCount,
    totalCount: required.length,
    incompleteCount: required.length - completedCount,
    percentage: Math.round((completedCount / required.length) * 100),
    isComplete: completedCount === required.length,
  };
  return readiness;
};

const base = (classification, classificationLabel) => ({
  classification,
  classificationLabel,
  account: { status: "ACTIVE", emailVerified: true },
  professionalVerification: { status: "VERIFIED", verificationStatus: "verified", credentialsApproved: true },
  profileCompletion: {
    percentage: 100, completedCount: 0, totalCount: 0, incompleteCount: 0, isComplete: true,
    checkpoints: checkpoints(classification), notApplicableCheckpoints: [], missingFields: [], invalidFields: [],
  },
  fields: [],
  credentials: { requirement: "ALL_REQUIRED", satisfied: true, items: [] },
  clinicalWorkflow: { eligible: true, reasons: [] },
  explore: { eligible: true, reasons: [] },
  availability: { status: "CONFIGURED", enabled: true, configured: true, requiredForCompletion: classification !== "SPECIALIST" },
  booking: {
    eligible: true, status: "BOOKABLE_SLOTS_AVAILABLE", reasons: [],
    bookableSlots: { evaluated: true, timeZone: "Africa/Lagos", from: "2026-12-08", to: "2026-12-14", days: 7, count: 12, nextScheduledAt: "2026-12-08T09:00:00.000Z" },
  },
});

// Marks one checkpoint incomplete and records its field as missing, then recounts. Mirrors what the backend returns for that gap.
export function markIncomplete(readiness, key, fieldKey = key) {
  const checkpoint = readiness.profileCompletion.checkpoints.find((item) => item.key === key);
  checkpoint.completed = false;
  checkpoint.state = "INCOMPLETE";
  const target = readiness.fields.find((item) => item.key === fieldKey);
  if (target) {
    target.state = "NOT_PROVIDED";
    readiness.profileCompletion.missingFields = [...readiness.profileCompletion.missingFields, { key: target.key, label: target.label, countedInCompletion: target.countedInCompletion }];
  }
  return finish(readiness);
}

export function alliedReadiness(credential = {}, overrides = {}) {
  const certificate = credential.certificateUrl ? credential.certificateStatus || "PENDING_VERIFICATION" : "NOT_SUBMITTED";
  const licence = credential.licenceUrl ? credential.licenceStatus || "PENDING_VERIFICATION" : "NOT_SUBMITTED";
  const approved = certificate === "APPROVED" || licence === "APPROVED";
  const rejected = !approved && (certificate === "REJECTED" || licence === "REJECTED");
  const readiness = base("ALLIED_MEDICAL_OFFICER", "Allied Medical Officer");
  readiness.professionalVerification = {
    status: approved ? "VERIFIED" : rejected ? "REJECTED" : "PENDING_VERIFICATION",
    verificationStatus: approved ? "verified" : "unverified",
    credentialsApproved: approved,
  };
  readiness.fields = [
    ...personalFields(),
    field("experienceStartYear", "professional", "Years of experience (start year)", { checkpointKey: "professionalDetails" }),
    field("alliedCategory", "professional", "Professional category", { checkpointKey: "professionalDetails" }),
    field("alliedProfession", "professional", "Profession", { checkpointKey: "professionalDetails" }),
    field("alliedQualification", "professional", "Qualification", { checkpointKey: "professionalDetails" }),
    field("alliedRegistrationNumber", "professional", "Registration number", { compulsory: false, countedInCompletion: false, state: credential.registrationNumber ? "PROVIDED" : "OPTIONAL_NOT_PROVIDED" }),
    field("alliedInstitution", "professional", "Institution", { compulsory: false, countedInCompletion: false, state: credential.institution ? "PROVIDED" : "OPTIONAL_NOT_PROVIDED" }),
    field("employmentDocumentation", "professional", "Employment documentation", { checkpointKey: "employmentDocumentation" }),
    field("availability", "professional", "Availability", { checkpointKey: "availability" }),
    field("professionalDocument", "credential", "Professional certificate or licence", { checkpointKey: "credentialsVerification", state: certificate !== "NOT_SUBMITTED" || licence !== "NOT_SUBMITTED" ? "PROVIDED" : "NOT_PROVIDED" }),
  ];
  readiness.credentials = {
    requirement: "ONE_OF",
    satisfied: approved,
    items: [
      { key: "professionalCertificate", label: "Professional Certificate", required: false, documentKey: "CERTIFICATE", state: certificate, reason: certificate === "REJECTED" ? credential.certificateRejectionReason || null : null },
      { key: "professionalLicence", label: "Professional Licence", required: false, documentKey: "LICENCE", state: licence, reason: licence === "REJECTED" ? credential.licenceRejectionReason || null : null },
    ],
  };
  readiness.clinicalWorkflow = approved ? { eligible: true, reasons: [] } : { eligible: false, reasons: [{ code: "CREDENTIALS_NOT_APPROVED", message: "One approved professional certificate or licence is required." }] };
  readiness.explore = approved ? { eligible: true, reasons: [] } : { eligible: false, reasons: [{ code: "CREDENTIALS_NOT_APPROVED", message: "Professional credentials are not approved for Explore." }] };
  readiness.booking = approved ? readiness.booking : { ...readiness.booking, eligible: false, status: "NOT_ELIGIBLE", bookableSlots: { ...readiness.booking.bookableSlots, evaluated: false, count: 0, nextScheduledAt: null } };
  return finish({ ...readiness, ...overrides });
}

export function specialistReadiness(overrides = {}) {
  const readiness = base("SPECIALIST", "Specialist");
  readiness.fields = [
    ...personalFields(),
    field("experienceStartYear", "professional", "Years of experience (start year)", { checkpointKey: "professionalDetails" }),
    field("specialty", "professional", "Specialty", { checkpointKey: "professionalDetails" }),
    field("subSpecialty", "professional", "Subspecialty", { compulsory: false, countedInCompletion: false, state: "OPTIONAL_NOT_PROVIDED" }),
    field("hospitalAffiliation", "professional", "Hospital affiliation", { checkpointKey: "hospitalAffiliations" }),
    field("employmentDocumentation", "professional", "Employment documentation", { checkpointKey: "employmentDocumentation" }),
    field("availability", "professional", "Availability", { compulsory: false, countedInCompletion: false, state: "PROVIDED" }),
    field("licenceDocument", "credential", "Medical licence document", { checkpointKey: "credentialsVerification" }),
    field("degreeDocument", "credential", "Medical degree document", { checkpointKey: "credentialsVerification" }),
    field("specializationCertificate", "credential", "Specialization certificate", { checkpointKey: "specializationCertificate" }),
  ];
  readiness.credentials = {
    requirement: "ALL_REQUIRED",
    satisfied: true,
    items: [
      { key: "specializationCertificate", label: "Specialization Certificate", required: true, documentKey: "SPECIALIZATION:cert-1", state: "APPROVED", reason: null },
      { key: "licence", label: "Medical Licence", required: true, documentKey: "LICENSE", state: "APPROVED", reason: null },
      { key: "degree", label: "Medical Degree", required: true, documentKey: "DEGREE", state: "APPROVED", reason: null },
    ],
  };
  return finish({ ...readiness, ...overrides });
}

export function medicalOfficerReadiness(overrides = {}) {
  const readiness = base("GENERALIST", "Medical Officer");
  readiness.fields = [
    ...personalFields(),
    field("experienceStartYear", "professional", "Years of experience (start year)", { checkpointKey: "professionalDetails" }),
    field("employmentDocumentation", "professional", "Employment documentation", { checkpointKey: "employmentDocumentation" }),
    field("availability", "professional", "Availability", { checkpointKey: "availability" }),
  ];
  readiness.credentials = { requirement: "ALL_REQUIRED", satisfied: true, items: [] };
  return finish({ ...readiness, ...overrides });
}
