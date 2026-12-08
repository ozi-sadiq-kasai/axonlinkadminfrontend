import "./clinicianProfile.css";

// Display only. Every status, count, percentage and reason below comes from the clinical backend's profileReadiness object.
// This module maps those server values to labels and tones. It contains no eligibility, completion or credential rule.

export const CLASSIFICATION_LABELS = Object.freeze({
  SPECIALIST: "Specialist",
  GENERALIST: "Medical Officer",
  ALLIED_MEDICAL_OFFICER: "Allied Medical Officer",
});

const titleCase = (value) => String(value || "").replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

// Each indicator is a separate chip. Tones reuse the existing admin state classes.
export function indicatorsFor(readiness) {
  const r = readiness;
  const professional = r.professionalVerification;
  const credentialChip = (() => {
    if (professional.status === "VERIFIED") return { label: "Approved", tone: "ACTIVE" };
    if (professional.status === "REJECTED") return { label: "Rejected", tone: "SUSPENDED" };
    if (professional.status === "REVOKED") return { label: "Revoked", tone: "SUSPENDED" };
    if (professional.verificationStatus === "partial_verified") return { label: "Partially approved", tone: "pending" };
    if (professional.status === "NOT_SUBMITTED") return { label: "Not submitted", tone: "pending" };
    return { label: "Pending approval", tone: "pending" };
  })();
  const bookingChip = {
    BOOKABLE_SLOTS_AVAILABLE: { label: "Slots available", tone: "ACTIVE" },
    NO_BOOKABLE_SLOTS_IN_WINDOW: { label: "No slots in window", tone: "pending" },
    NO_CONFIGURED_AVAILABILITY: { label: "Availability not set", tone: "pending" },
    NOT_ELIGIBLE: { label: "Not bookable", tone: "SUSPENDED" },
  }[r.booking.status] || { label: "Unavailable", tone: "pending" };
  const availabilityChip = {
    CONFIGURED: { label: "Configured", tone: "ACTIVE" },
    NOT_CONFIGURED: { label: "Not configured", tone: "pending" },
    DISABLED: { label: "Disabled", tone: "SUSPENDED" },
  }[r.availability.status] || { label: "Unknown", tone: "pending" };
  return [
    { key: "classification", label: "Classification", value: r.classificationLabel, tone: "" },
    { key: "account", label: "Account", value: titleCase(r.account.status) || "Unknown", tone: r.account.status === "ACTIVE" ? "ACTIVE" : "pending" },
    { key: "email", label: "Email verification", value: r.account.emailVerified ? "Verified" : "Not verified", tone: r.account.emailVerified ? "ACTIVE" : "pending" },
    { key: "credentials", label: "Professional credentials", value: credentialChip.label, tone: credentialChip.tone },
    { key: "completion", label: "Profile completion", value: `${r.profileCompletion.percentage}%`, tone: r.profileCompletion.isComplete ? "ACTIVE" : "pending" },
    { key: "clinical", label: "Clinical workflow access", value: r.clinicalWorkflow.eligible ? "Allowed" : "Restricted", tone: r.clinicalWorkflow.eligible ? "ACTIVE" : "SUSPENDED" },
    { key: "explore", label: "Explore listing", value: r.explore.eligible ? "Listed" : "Not listed", tone: r.explore.eligible ? "ACTIVE" : "pending" },
    { key: "booking", label: "Booking", value: bookingChip.label, tone: bookingChip.tone },
    { key: "availability", label: "Availability configuration", value: availabilityChip.label, tone: availabilityChip.tone },
  ];
}

export function ClinicianOverview({ person, initials, readiness, subtitle, children }) {
  return <section className="sp-card cp-overview">
    <div className="cp-overview__identity">
      <i className="cp-avatar" aria-hidden="true">{initials}</i>
      <div>
        <h2>{person.firstName} {person.lastName}</h2>
        <p className="cp-muted">{subtitle}</p>
        <p className="cp-muted">User ID: {person.displayId || "—"} · Registered: {person.joinedAt || "—"}</p>
      </div>
    </div>
    <ul className="cp-indicators" aria-label="Profile status">
      {indicatorsFor(readiness).map((item) => <li key={item.key} className="cp-indicator">
        <span>{item.label}</span>
        <em className={item.tone ? `state ${item.tone}` : "cp-plain"}>{item.value}</em>
      </li>)}
    </ul>
    {children}
  </section>;
}

export function IndicatorNote({ readiness }) {
  if (readiness.profileCompletion.isComplete && !readiness.professionalVerification.credentialsApproved) {
    return <p className="cp-note">Profile completion and credential approval are separate. The profile is complete, but professional credentials are not yet approved, so clinical access remains restricted.</p>;
  }
  return null;
}

function Reasons({ title, eligible, reasons, eligibleText, restrictedText }) {
  return <div className="cp-restriction">
    <h3>{title}</h3>
    {eligible
      ? <p className="cp-ok">{eligibleText}</p>
      : <><p className="cp-restricted">{restrictedText}</p>
        <ul>{reasons.map((reason) => <li key={reason.code}>{reason.message}</li>)}</ul></>}
  </div>;
}

// Availability is a compulsory checkpoint for every classification. While it is missing, say what that blocks, and
// keep the configured schedule distinct from the bookable slots the engine derives from it.
export function AvailabilityNote({ readiness }) {
  const checkpoint = readiness.profileCompletion.checkpoints.find((item) => item.key === "availability");
  if (!checkpoint || checkpoint.completed === true) return null;
  return <p className="cp-note cp-note--availability" role="note">
    <b>Availability is missing.</b> Availability is a compulsory checkpoint, so the profile stays incomplete,
    clinical workflow access and Explore listing stay restricted, and no bookable time can be offered.
    Configured availability is the weekly schedule; bookable slots are derived from it and from existing appointments.
  </p>;
}

export function ProfileCompletionPanel({ readiness }) {
  const completion = readiness.profileCompletion;
  const incomplete = completion.checkpoints.filter((item) => item.state === "INCOMPLETE");
  const optional = completion.checkpoints.filter((item) => item.state === "OPTIONAL_NOT_PROVIDED");
  const bookable = readiness.booking.bookableSlots;
  const bookingLine = !bookable.evaluated
    ? "Bookable time is not evaluated until availability is configured and the clinician is eligible for booking."
    : bookable.count > 0
      ? `${bookable.count} bookable slots from ${bookable.from} to ${bookable.to} (${bookable.timeZone}).`
      : `No bookable slots from ${bookable.from} to ${bookable.to} (${bookable.timeZone}).`;
  return <section className="sp-card cp-completion">
    <h2>Profile completion and eligibility</h2>
    <div className="cp-progress">
      <div className="cp-progress__track" role="progressbar" aria-label="Professional profile completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completion.percentage}>
        <span style={{ width: `${completion.percentage}%` }} />
      </div>
      <p><b>Professional Profile Completion: {completion.percentage}%</b> — {completion.completedCount} of {completion.totalCount} checkpoints completed</p>
    </div>
    <IndicatorNote readiness={readiness} />
    <AvailabilityNote readiness={readiness} />
    <div className="cp-columns">
      <div>
        <h3>Incomplete compulsory checkpoints</h3>
        {incomplete.length ? <ul className="cp-list">{incomplete.map((item) => <li key={item.key} className={item.key === "availability" ? "cp-missing-highlight" : undefined}>{item.label}{item.key === "availability" ? <small> · compulsory</small> : null}</li>)}</ul> : <p className="cp-ok">None</p>}
      </div>
      <div>
        <h3>Missing compulsory fields</h3>
        {completion.missingFields.length ? <ul className="cp-list cp-list--missing">{completion.missingFields.map((item) => <li key={item.key}>{item.label}{item.countedInCompletion ? "" : <small> · identity field, not in the percentage</small>}</li>)}</ul> : <p className="cp-ok">None</p>}
      </div>
      {completion.invalidFields.length > 0 && <div>
        <h3>Invalid stored values</h3>
        <ul className="cp-list cp-list--invalid">{completion.invalidFields.map((item) => <li key={item.key}>{item.label}</li>)}</ul>
      </div>}
      {optional.length > 0 && <div>
        <h3>Optional, not provided</h3>
        <ul className="cp-list">{optional.map((item) => <li key={item.key}>{item.label}</li>)}</ul>
      </div>}
    </div>
    <div className="cp-restrictions">
      <Reasons title="Clinical workflow access" eligible={readiness.clinicalWorkflow.eligible} reasons={readiness.clinicalWorkflow.reasons}
        eligibleText="Clinical workflow access is allowed." restrictedText="Clinical workflow access is restricted:" />
      <Reasons title="Explore listing" eligible={readiness.explore.eligible} reasons={readiness.explore.reasons}
        eligibleText="Listed on Explore." restrictedText="Not listed on Explore:" />
      <div className="cp-restriction">
        <h3>Booking</h3>
        <p className="cp-muted">{bookingLine}</p>
        {!readiness.booking.eligible && <ul>{readiness.booking.reasons.map((reason) => <li key={reason.code}>{reason.message}</li>)}</ul>}
      </div>
    </div>
  </section>;
}

// A field is shown with its state, never hidden because its value is empty. Not-applicable fields are not listed.
function FieldRow({ item, value }) {
  const missing = item.state === "NOT_PROVIDED";
  const invalid = item.state === "INVALID";
  const optionalMissing = item.state === "OPTIONAL_NOT_PROVIDED";
  return <div className={`cp-field${missing ? " cp-field--missing" : ""}${invalid ? " cp-field--invalid" : ""}`}>
    <span className="cp-field__label">{item.label}</span>
    <span className="cp-field__value">
      {missing && <><b aria-hidden="true">⚠</b> Not provided</>}
      {optionalMissing && <>Optional — Not provided</>}
      {!missing && !optionalMissing && (value || "—")}
    </span>
    <span className="cp-field__tag">
      {item.compulsory && <small>Compulsory</small>}
      {!item.compulsory && !optionalMissing && <small>Optional</small>}
      {invalid && <em className="state SUSPENDED">Invalid</em>}
      {missing && <em className="state pending">Missing</em>}
    </span>
  </div>;
}

export function PersonalInformation({ readiness, values }) {
  const items = readiness.fields.filter((item) => item.section === "personal");
  return <section className="sp-card">
    <h2>Personal information</h2>
    <div className="cp-fields">{items.map((item) => <FieldRow key={item.key} item={item} value={values[item.key]} />)}</div>
  </section>;
}

export function ProfessionalInformation({ readiness, values, classification }) {
  const items = readiness.fields.filter((item) => item.section === "professional" && item.state !== "NOT_APPLICABLE");
  const display = (item) => {
    if (item.key === "availability") return readiness.availability.status === "CONFIGURED" ? "Configured" : readiness.availability.status === "DISABLED" ? "Disabled" : "Not configured";
    if (item.key === "employmentDocumentation") return item.state === "PROVIDED" ? "Submitted" : "Not submitted";
    return values[item.key];
  };
  return <section className="sp-card">
    <h2>Professional information · {CLASSIFICATION_LABELS[classification] || "Clinician"}</h2>
    <div className="cp-fields">{items.map((item) => <FieldRow key={item.key} item={item} value={display(item)} />)}</div>
  </section>;
}

// The clinical backend names an Allied licence documentKey "LICENCE"; the review API and the document list use "LICENSE".
const reviewDocumentKey = (documentKey) => (documentKey === "LICENCE" ? "LICENSE" : documentKey);

export function CredentialVerification({ readiness, documents, onReview }) {
  const credentials = readiness.credentials;
  const stateChip = {
    APPROVED: { label: "Approved", tone: "ACTIVE" },
    PENDING_VERIFICATION: { label: "Pending verification", tone: "pending" },
    REJECTED: { label: "Rejected", tone: "SUSPENDED" },
    REVOKED: { label: "Revoked", tone: "SUSPENDED" },
    NOT_SUBMITTED: { label: "Not submitted", tone: "" },
  };
  const requirement = credentials.requirement === "ONE_OF"
    ? "One approved professional certificate or professional licence is required. Both are not required."
    : "Every credential listed below must be approved for clinical workflow access and Explore listing.";
  return <section className="sp-card">
    <h2>Professional credentials</h2>
    <p className="cp-muted">{requirement}</p>
    <div className="cp-credentials">
      {credentials.items.map((item) => {
        const chip = stateChip[item.state] || { label: titleCase(item.state), tone: "pending" };
        const documentKey = reviewDocumentKey(item.documentKey);
        const hasDocument = Boolean(documentKey && documents[documentKey]);
        const approvalMissing = item.state === "PENDING_VERIFICATION" && hasDocument ? (documents[documentKey].approvalMissing || []) : [];
        return <div className="cp-credential" key={item.key}>
          <div><b>{item.label}</b>{!item.required && <small> · one of two</small>}</div>
          <em className={`state ${chip.tone}`}>{chip.label}</em>
          {item.reason && <p className="cp-reason">Reason: {item.reason}</p>}
          {item.state === "REJECTED" && <p className="cp-reason">A fresh certificate or licence is required before resubmission.</p>}
          {approvalMissing.length > 0 && <p className="cp-reason cp-missing-highlight" role="note">Approval blocked: supporting information missing, {approvalMissing.join(", ")}.</p>}
          {hasDocument
            ? <button type="button" onClick={() => onReview(documentKey)}>Review document</button>
            : <span className="cp-muted">No document submitted</span>}
        </div>;
      })}
    </div>
  </section>;
}
