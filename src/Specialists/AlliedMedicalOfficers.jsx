import { useCallback, useEffect, useState } from "react";
import { Shell, DocumentReview, EmploymentDocument } from "./Specialists";
import { ClinicianOverview, ProfileCompletionPanel, PersonalInformation, ProfessionalInformation, CredentialVerification } from "./ClinicianProfileSections";
import { getAppAlliedMedicalOfficers, getAppAlliedMedicalOfficer, reviewAppAlliedMedicalOfficer } from "../authentication/authApi";

const statusText = value => String(value || "NOT_SUBMITTED").replaceAll("_", " ");
const statusClass = value => value === "APPROVED" ? "ACTIVE" : value === "REJECTED" ? "REJECTED" : "pending";
const reviewCredential = (id, type, details) => reviewAppAlliedMedicalOfficer(id, { ...details, documentType: type });
const rejectionReasons = ["Certificate is unreadable", "Document does not match the declared profession", "Uploaded document is incomplete", "Issuing institution cannot be verified", "Incorrect document uploaded", "Expired"];

function AlliedProfile({ id, currentAdmin, onNavigate, onBack }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [documentType, setDocumentType] = useState("");
  const load = useCallback(async () => { setError(""); const result = await getAppAlliedMedicalOfficer(id); setData(result); }, [id]);
  useEffect(() => { let live = true; getAppAlliedMedicalOfficer(id).then(value => { if (live) setData(value); }).catch(e => { if (live) setError(e.message); }); return () => { live = false; }; }, [id]);
  const officer = data?.clinician, credential = data?.credential, readiness = data?.profileReadiness;
  // Document keys match the credential rows in profileReadiness, so the review opens the document the row describes.
  const documents = credential ? {
    CERTIFICATE: { url: credential.certificateUrl, name: credential.certificateName, label: "Professional Certificate", status: credential.certificateStatus, rejectionReason: credential.certificateRejectionReason },
    LICENCE: { url: credential.licenceUrl, name: credential.licenceName, label: "Professional Licence", status: credential.licenceStatus, rejectionReason: credential.licenceRejectionReason }
  } : {};
  const selected = documents[documentType];
  const initials = `${officer?.firstName?.[0] || ""}${officer?.lastName?.[0] || ""}`.toUpperCase() || "AM";
  const personal = officer ? {
    firstName: officer.firstName, lastName: officer.lastName, email: officer.email, phone: officer.phone,
    dateOfBirth: officer.dateOfBirth ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(officer.dateOfBirth)) : null,
    gender: officer.gender, state: officer.state, lga: officer.lga, area: officer.area, addressLine: officer.addressLine
  } : {};
  const professional = officer ? {
    experienceStartYear: officer.experienceStartYear, alliedCategory: credential?.category, alliedProfession: credential?.profession,
    alliedQualification: credential?.qualification, alliedRegistrationNumber: credential?.registrationNumber, alliedInstitution: credential?.institution
  } : {};
  return <Shell currentAdmin={currentAdmin} onNavigate={onNavigate} pageTitle="Allied Medical Officer Profile" activeScreen="allied-medical-officers"><div className="sp-content">
    <button className="back" onClick={onBack}>← Back to Allied Medical Officers</button>
    {error && <p className="sp-error" role="alert">{error}</p>}
    {!officer ? <div className="sp-empty">{error ? "Profile unavailable" : "Loading profile…"}</div> : !readiness ? <p className="sp-error" role="alert">Profile readiness is unavailable from the clinical service. Refresh to try again.</p> : <>
      <ClinicianOverview person={{ firstName: officer.firstName, lastName: officer.lastName, displayId: officer.displayId, joinedAt: officer.joinedAt ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(officer.joinedAt)) : "—" }}
        initials={initials} readiness={readiness} subtitle={`Allied Medical Officer · ${credential?.category || "Category not provided"}`} />
      <ProfileCompletionPanel readiness={readiness} />
      <PersonalInformation readiness={readiness} values={personal} />
      <ProfessionalInformation readiness={readiness} values={professional} classification="ALLIED_MEDICAL_OFFICER" />
      <EmploymentDocument documents={data.employmentDocuments} />
      <CredentialVerification readiness={readiness} documents={documents} onReview={setDocumentType} />
      {credential?.version > 1 && <p className="cp-muted">Resubmitted credentials — version {credential.version}.</p>}
      <button type="button" onClick={() => load().catch(e => setError(e.message))}>Refresh</button>
      {selected && <DocumentReview key={`${id}-${documentType}-${credential.version}-${selected.status}`} specialistId={id} type={documentType}
        document={{ present: Boolean(selected.url), url: selected.url, name: selected.name, verified: selected.status === "APPROVED", status: selected.status, version: credential.version, qualification: credential.qualification, institution: credential.institution, registrationNumber: credential.registrationNumber, submittedAt: credential.submittedAt, reviewedAt: credential.reviewedAt, rejectionReason: selected.rejectionReason }}
        documentTitle={selected.label} verificationChecks={["Name Matches Document", "Professional Qualification", "Issuing Institution"]} rejectionReasons={rejectionReasons}
        history={data.verificationHistory || []} onBack={() => setDocumentType("")} onUpdated={load}
        canReview={currentAdmin?.role === "SUPER_ADMIN" && selected.status === "PENDING_VERIFICATION"}
        reviewDocument={reviewCredential} allowedActions={["approve", "reject"]} />}
    </>}
  </div></Shell>;
}

export default function AlliedMedicalOfficers({ currentAdmin, onNavigate }) {
  const [id, setId] = useState(() => new URLSearchParams(window.location.search).get("alliedId") || "");
  // Browser back and forward change the URL without a re-mount, so keep the open profile in step with it.
  useEffect(() => {
    const sync = () => setId(new URLSearchParams(window.location.search).get("alliedId") || "");
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  const [data, setData] = useState(null), [error, setError] = useState(""), [search, setSearch] = useState(""), [status, setStatus] = useState(""), [page, setPage] = useState(1);
  const rows = data?.clinicians ?? null, pagination = data?.pagination, overview = data?.overview || {};
  useEffect(() => { if (id) return; let live = true; setError(""); const timer = setTimeout(() => getAppAlliedMedicalOfficers({ page, search, status }).then(value => { if (live) setData(value); }).catch(e => { if (live) setError(e.message); }), 180); return () => { live = false; clearTimeout(timer); }; }, [id, page, search, status]);
  const select = next => { window.history.pushState({}, "", `?screen=allied-medical-officers${next ? `&alliedId=${encodeURIComponent(next)}` : ""}`); setId(next); };
  if (id) return <AlliedProfile key={id} id={id} currentAdmin={currentAdmin} onNavigate={onNavigate} onBack={() => select("")} />;
  return <Shell currentAdmin={currentAdmin} onNavigate={onNavigate} pageTitle="Allied Medical Officers" activeScreen="allied-medical-officers"><div className="sp-content">
    <section className="sp-card"><div className="sp-heading"><h2>Overview</h2><input aria-label="Search Allied Medical Officers" placeholder="Search Allied Medical Officers" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} /></div>
      <div className="sp-metrics">{[["Total",overview.total],["Pending Verification",overview.pending],["Approved",overview.approved],["Rejected",overview.rejected]].map(([label,value]) => <div key={label}><span>{label}</span><b>{value ?? "—"}</b></div>)}</div>
    </section>
    {error && <p className="sp-error" role="alert">{error}</p>}
    <section className="sp-card"><div className="sp-heading"><h2>Allied Medical Officers</h2><select aria-label="Verification status" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{["NOT_SUBMITTED","PENDING_VERIFICATION","APPROVED","REJECTED"].map(value => <option key={value} value={value}>{statusText(value)}</option>)}</select></div>
      {rows?.length ? <div className="sp-table"><b>Name</b><b>Allied Category</b><b>Profession</b><b>Qualification</b><b>Status</b><b />{rows.map(row => <div className="sp-row" key={row.id}><span className="sp-person"><span><strong>{row.firstName} {row.lastName}</strong><small>{row.email}</small></span></span><span>{row.category || "—"}</span><span>{row.profession || "—"}</span><span>{row.qualification || "—"}</span><em className={`state ${statusClass(row.status)}`}>{statusText(row.status)}</em><button onClick={() => select(row.id)}>View Profile</button></div>)}</div> : <div className="sp-empty">{rows ? "No Allied Medical Officers found" : error ? "Unable to load officers" : "Loading Allied Medical Officers…"}</div>}
      {pagination && pagination.pages > 1 && <nav className="sp-pager" aria-label="Allied Medical Officers pages"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {pagination.page} of {pagination.pages} · {pagination.total} total</span><button type="button" disabled={page >= pagination.pages} onClick={() => setPage(page + 1)}>Next</button></nav>}
    </section>
  </div></Shell>;
}
