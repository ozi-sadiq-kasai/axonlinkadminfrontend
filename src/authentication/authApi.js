// Calls go to the console's own origin by default. api/[...path].js forwards them in deployment; the Vite dev proxy forwards
// them locally. VITE_ADMIN_API_URL is only set for direct cross-origin testing and must be empty for the proxy path.
const configuredApiBase = import.meta.env.VITE_ADMIN_API_URL;
import { announceSignOut } from "./sessionBus.js";

const API_BASE_URL = (configuredApiBase || "").replace(/\/$/, "");
export const listDeletionRequests = (status = "", page = 1) => request(`/api/deletion-requests?${new URLSearchParams({ status, page: String(page) })}`, { authenticated: true });
export const getDeletionRequest = id => request(`/api/deletion-requests/${encodeURIComponent(id)}`, { authenticated: true });
export const updateDeletionRequest = (id, body) => request(`/api/deletion-requests/${encodeURIComponent(id)}`, { method: "PATCH", body, authenticated: true });

function isLocalApiUrl(value) {
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(value);
}

let accessToken = "";
let currentAdmin = null;
const REQUEST_TIMEOUT_MS = 15000;
const RETRY_DELAYS_MS = [400, 1000];

const emitNetworkState = (online) => window.dispatchEvent(new CustomEvent("axonlink:network", { detail: { online } }));

async function fetchWithResilience(url, options, retryable, timeoutMs = REQUEST_TIMEOUT_MS) {
  let lastError;
  const attempts = retryable ? RETRY_DELAYS_MS.length + 1 : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timer);
      emitNetworkState(true);
      if (retryable && response.status >= 500 && attempt < attempts - 1) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        continue;
      }
      return response;
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      emitNetworkState(false);
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
  throw lastError;
}

export class ApiError extends Error {
  constructor(message, status, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

async function readResponse(response) {
  if (response.status === 204) return null;
  if (response.status === 429) {
    throw new ApiError("Too many requests were made. Please wait a few minutes before trying again.", 429);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    const responseText = (await response.text()).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const safeMessage = responseText && responseText.length <= 240
      ? responseText
      : `The admin service returned a non-JSON response (HTTP ${response.status}).`;
    throw new ApiError(safeMessage, response.status);
  }
  return response.json();
}

async function request(path, { method = "GET", body, authenticated = false, retry = true, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const headers = { Accept: "application/json" };
  // State-changing requests always declare JSON, even without a body: the same-origin proxy only forwards JSON writes.
  if (body !== undefined || method !== "GET") headers["Content-Type"] = "application/json";
  if (authenticated && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let response;
  try {
    response = await fetchWithResilience(`${API_BASE_URL}${path}`, {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : JSON.stringify(body),
    }, method === "GET", timeoutMs);
  } catch (error) {
    if (error?.name === "AbortError" || error?.name === "TimeoutError") throw new ApiError("The request timed out while waiting for Axonlink. Please retry.", 0);
    const message = isLocalApiUrl(API_BASE_URL)
      ? "The local Axonlink Admin service is not available yet. Start the Admin backend, then try again."
      : "Unable to reach the Axonlink Admin service. Please try again.";
    throw new ApiError(message, 0);
  }

  // Only idempotent reads are replayed after a renewed session. A rejected POST/PUT/PATCH/DELETE is never repeated,
  // so an administrative action cannot run twice.
  if (response.status === 401 && authenticated && retry && (method === "GET" || method === "HEAD")) {
    const restored = await refreshSession().catch(() => null);
    if (restored) return request(path, { method, body, authenticated, retry: false, timeoutMs });
    // The refresh cookie is no longer valid (expired, revoked, inactive or disabled): end the local session so the console
    // asks for sign-in again. The next read detects this; a rejected write is never retried or renewed here.
    endLocalSession("expired");
  }

  const payload = await readResponse(response);
  if (!response.ok) {
    const message = response.status === 429
      ? "Too many requests were made. Please wait a few minutes before trying again."
      : payload?.message || "The request could not be completed.";
    throw new ApiError(message, response.status, payload?.errors);
  }
  return payload;
}

function acceptSession(payload) {
  accessToken = payload?.accessToken || "";
  currentAdmin = payload?.admin || null;
  return currentAdmin;
}

export async function loginAdmin(email, password) {
  const payload = await request("/api/auth/login", { method: "POST", body: { email, password } });
  acceptSession(payload);
  return payload;
}

export async function signupAdmin({ email, firstName, lastName, password, inviteToken }) {
  const payload = await request("/api/auth/signup", {
    method: "POST",
    body: { email, firstName, lastName, password, inviteToken },
  });
  acceptSession(payload);
  return payload;
}

export async function requestPasswordReset(email) {
  return request("/api/auth/forgot-password", { method: "POST", body: { email } });
}

export async function verifyPasswordResetCode(email, code) {
  return request("/api/auth/verify-reset-code", { method: "POST", body: { email, code } });
}

export async function resetAdminPassword(resetToken, password) {
  return request("/api/auth/reset-password", { method: "POST", body: { resetToken, password } });
}

// Concurrent callers share one refresh request, so a burst of 401s cannot rotate the refresh token more than once.
let refreshInFlight = null;
// Across tabs, the refresh cookie rotates on every refresh, so two tabs refreshing at once would revoke each other's
// token. The Web Locks API serialises refreshes between tabs; tabs without it still share the in-tab single flight.
const REFRESH_LOCK = "axonlink-admin-session-refresh";
function withRefreshLock(task) {
  if (typeof navigator !== "undefined" && navigator.locks?.request) return navigator.locks.request(REFRESH_LOCK, task);
  return task();
}
export function refreshSession() {
  if (!refreshInFlight) {
    refreshInFlight = withRefreshLock(() => request("/api/auth/refresh", { method: "POST", retry: false }))
      .then((payload) => {
        acceptSession(payload);
        return currentAdmin;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

// Clears the in-memory session of this tab. Drafts are left alone; callers decide whether they are discarded.
export function forgetSession() {
  accessToken = "";
  currentAdmin = null;
}

// Ends the session in this tab and tells listeners why, so the shell can show the sign-in screen with a notice.
function endLocalSession(reason) {
  const hadSession = Boolean(accessToken || currentAdmin);
  forgetSession();
  if (hadSession && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("axonlink:session-ended", { detail: { reason } }));
  }
}

export async function getCurrentAdmin() {
  if (!accessToken) await refreshSession();
  const payload = await request("/api/auth/me", { authenticated: true });
  currentAdmin = payload.admin;
  return currentAdmin;
}

// Revokes the session on the server, clears this tab's state and drafts, and tells other tabs to sign out too.
export async function logoutAdmin() {
  await request("/api/auth/logout", { method: "POST" }).catch(() => null);
  forgetSession();
  clearCachedAdminDrafts();
  announceSignOut();
}

// Unsaved article drafts are kept in sessionStorage for recovery. They belong to the signed-in administrator, so they are
// removed when that administrator signs out.
function clearCachedAdminDrafts() {
  try {
    const keys = [];
    for (let index = 0; index < window.sessionStorage.length; index += 1) {
      const key = window.sessionStorage.key(index);
      if (key && key.startsWith("hr-unsaved-edits:")) keys.push(key);
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key));
  } catch {
    // Storage can be unavailable in private browsing; there is nothing to clear in that case.
  }
}

export function getApiBaseUrl() {
  return API_BASE_URL;
}

export function getAdminManagementOverview() {
  return request("/api/admins/overview", { authenticated: true });
}

export function getAdminProfile(id) {
  return request(`/api/admins/${encodeURIComponent(id)}`, { authenticated: true });
}

export function updateManagedAdmin(id, changes) {
  return request(`/api/admins/${encodeURIComponent(id)}`, { method: "PATCH", body: changes, authenticated: true });
}

export function sendManagedAdminPasswordReset(id) {
  return request(`/api/admins/${encodeURIComponent(id)}/password-reset`, { method: "POST", authenticated: true });
}

export function createAdminInvitation(details) {
  return request("/api/auth/invitations", { method: "POST", body: details, authenticated: true });
}

export function getAppPatients({ page = 1, search = "" } = {}) {
  const query = new URLSearchParams({ page: String(page), limit: "20" });
  if (search) query.set("search", search);
  return request(`/api/app/patients?${query}`, { authenticated: true });
}

export function getAppPatient(patientId) {
  return request(`/api/app/patients/${encodeURIComponent(patientId)}`, { authenticated: true });
}

export function getAppSpecialists({ page = 1, search = "", classification } = {}) {
  const query = new URLSearchParams({ page: String(page), limit: "20" });
  if (search) query.set("search", search);
  if (classification) query.set("classification", classification);
  return request(`/api/app/specialists?${query}`, { authenticated: true });
}

export function getAppSpecialist(clinicianId) {
  return request(`/api/app/specialists/${encodeURIComponent(clinicianId)}`, { authenticated: true });
}

export function reviewAppSpecialistDocument(clinicianId, documentType, details) {
  return request(`/api/app/specialists/${encodeURIComponent(clinicianId)}/documents/${encodeURIComponent(documentType)}/review`, { method: "POST", body: details, authenticated: true });
}

export function getAppFacilities({ page = 1, search = "" } = {}) { const query = new URLSearchParams({ page: String(page), limit: "20" }); if (search) query.set("search", search); return request(`/api/app/facilities?${query}`, { authenticated: true }); }
export function getAppFacility(facilityId) { return request(`/api/app/facilities/${encodeURIComponent(facilityId)}`, { authenticated: true }); }
export function reviewAppFacilityDocument(facilityId, affiliationId, details) { return request(`/api/app/facilities/${encodeURIComponent(facilityId)}/documents/${encodeURIComponent(affiliationId)}/review`, { method: "POST", body: details, authenticated: true }); }
export function reviewAppFacility(facilityId, details) { return request(`/api/app/facilities/${encodeURIComponent(facilityId)}/review`, { method: "POST", body: details, authenticated: true }); }
export function getAppActivities({ page = 1, tab = "APPOINTMENT" } = {}) { const query = new URLSearchParams({ page: String(page), limit: "20", tab }); return request(`/api/app/activities?${query}`, { authenticated: true }); }
export function getAppActivityAppointment(appointmentId) { return request(`/api/app/activities/appointments/${encodeURIComponent(appointmentId)}`, { authenticated: true }); }
export function endAppActivityConsultation(appointmentId) { return request(`/api/app/activities/appointments/${encodeURIComponent(appointmentId)}/end`, { method: "POST", authenticated: true }); }
export function getAppReferrals({ page = 1 } = {}) { const query = new URLSearchParams({ page: String(page), limit: "20" }); return request(`/api/app/referrals?${query}`, { authenticated: true }); }
export function getAppReferral(referralId) { return request(`/api/app/referrals/${encodeURIComponent(referralId)}`, { authenticated: true }); }

export function grantAppPatientRecordAccess(patientId, grantId, details) {
  return request(`/api/app/patients/${encodeURIComponent(patientId)}/access-grants/${encodeURIComponent(grantId)}/grant`, { method: "POST", body: details, authenticated: true });
}

export function denyAppPatientRecordAccess(patientId, grantId, reason) {
  return request(`/api/app/patients/${encodeURIComponent(patientId)}/access-grants/${encodeURIComponent(grantId)}/deny`, { method: "POST", body: { reason }, authenticated: true });
}

export function revokeAppPatientRecordAccess(patientId, grantId, reason) {
  return request(`/api/app/patients/${encodeURIComponent(patientId)}/access-grants/${encodeURIComponent(grantId)}/revoke`, { method: "POST", body: { reason }, authenticated: true });
}

export function suspendAppUser(userId, details) {
  return request(`/api/app/users/${encodeURIComponent(userId)}/suspensions`, { method: "POST", body: details, authenticated: true });
}

export function liftAppUserSuspension(userId) {
  return request(`/api/app/users/${encodeURIComponent(userId)}/suspension`, { method: "DELETE", authenticated: true });
}

export function resetAppUserAccess(userId) {
  return request(`/api/app/users/${encodeURIComponent(userId)}/reset-access`, { method: "POST", authenticated: true });
}

export function getSystemControl() {
  return request("/api/system-control", { authenticated: true });
}

export function updateSystemControl(changes) {
  return request("/api/system-control", { method: "PATCH", body: changes, authenticated: true });
}
export function getCommunications({ page = 1, tab = "ALL" } = {}) { const query = new URLSearchParams({ page: String(page), limit: "20", tab }); return request(`/api/communications?${query}`, { authenticated: true }); }
export function getCommunication(id) { return request(`/api/communications/${encodeURIComponent(id)}`, { authenticated: true }); }
export function createCommunication(details) { return request("/api/communications", { method: "POST", body: details, authenticated: true }); }
export function updateCommunication(id, details) { return request(`/api/communications/${encodeURIComponent(id)}`, { method: "PATCH", body: details, authenticated: true }); }
export function deleteCommunication(id) { return request(`/api/communications/${encodeURIComponent(id)}`, { method: "DELETE", authenticated: true }); }
export function cancelCommunication(id) { return request(`/api/communications/${encodeURIComponent(id)}/cancel`, { method: "POST", authenticated: true }); }
export function retryCommunication(id) { return request(`/api/communications/${encodeURIComponent(id)}/retry`, { method: "POST", authenticated: true }); }
export function getMyAdminProfile() { return request("/api/profile", { authenticated: true }); }
export function updateMyAdminProfile(data) { return request("/api/profile", { method:"PATCH", body:data, authenticated:true }); }
export function changeMyAdminPassword(data) { return request("/api/profile/password", { method:"POST", body:data, authenticated:true }); }
export function startAdminTwoFactor(method) { return request("/api/profile/two-factor/start", { method:"POST", body:{method}, authenticated:true }); }
export function verifyAdminTwoFactor(code) { return request("/api/profile/two-factor/verify", { method:"POST", body:{code}, authenticated:true }); }
export function disableAdminTwoFactor() { return request("/api/profile/two-factor", { method:"DELETE", authenticated:true }); }
export function revokeAdminSession(id) { return request(`/api/profile/sessions/${encodeURIComponent(id)}`, { method:"DELETE", authenticated:true }); }
export function getAdminNotifications(mode="ALL") { return request(`/api/profile/notifications?mode=${mode}`, { authenticated:true }); }
export function readAdminNotification(id) { return request(`/api/profile/notifications/${encodeURIComponent(id)}/read`, { method:"PATCH", authenticated:true }); }
export function deleteAdminNotification(id) { return request(`/api/profile/notifications/${encodeURIComponent(id)}`, { method:"DELETE", authenticated:true }); }
export function getAppReports() { return request("/api/app/reports", { authenticated:true }); }

export function getDashboard() {
  return request("/api/app/dashboard", { authenticated: true, timeoutMs: import.meta.env.DEV ? 40000 : 25000 });
}

export function getClassificationRequests(status = "PENDING_REVIEW") {
  return request(`/api/app/classification-requests?status=${encodeURIComponent(status)}`, { authenticated: true });
}
export function reviewClassificationRequest(id, details) {
  return request(`/api/app/classification-requests/${encodeURIComponent(id)}/review`, { method: 'POST', body: details, authenticated: true });
}

export function getClassificationRequest(id) {
  return request(`/api/app/classification-requests/${encodeURIComponent(id)}`, { authenticated:true });
}

export function getAppAlliedMedicalOfficers({ page, search = "", status = "" } = {}) {
  const query = new URLSearchParams();
  if (page !== undefined) { query.set("page", String(page)); query.set("limit", "20"); }
  if (search) query.set("search", search);
  if (status) query.set("status", status);
  const suffix = query.toString() ? `?${query}` : "";
  return request(`/api/app/allied-medical-officers${suffix}`, { authenticated: true });
}
export function getAppAlliedMedicalOfficer(id) { return request(`/api/app/allied-medical-officers/${encodeURIComponent(id)}`, { authenticated: true }); }
export function reviewAppAlliedMedicalOfficer(id, details) { return request(`/api/app/allied-medical-officers/${encodeURIComponent(id)}/review`, { method: "POST", body: details, authenticated: true }); }

export function getAppGuestClinicians(page = 1) { return request(`/api/app/guest-clinicians?page=${page}`, { authenticated: true }); }

// Health Resources (B5). Paths mirror the Admin backend routes under /api/app/health-resources. Backend role checks
// remain authoritative; the console only hides or disables controls that the backend would refuse.
const healthResourcePath = (suffix = "") => `/api/app/health-resources${suffix}`;
const healthQuery = (params = {}) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
};
const articlePath = (articleId, suffix = "") => healthResourcePath(`/${encodeURIComponent(articleId)}${suffix}`);

export const listHealthResources = (params = {}) => request(`${healthResourcePath()}${healthQuery(params)}`, { authenticated: true });
export const getHealthResource = (articleId) => request(articlePath(articleId), { authenticated: true });
export const createHealthResource = (body) => request(healthResourcePath(), { method: "POST", body, authenticated: true });
export const saveHealthResourceDraft = (articleId, body) => request(articlePath(articleId, "/draft"), { method: "PUT", body, authenticated: true });
export const previewHealthResource = (articleId) => request(articlePath(articleId, "/preview"), { authenticated: true });
export const publishHealthResource = (articleId, expectedVersion) => request(articlePath(articleId, "/publish"), { method: "POST", body: { expectedVersion }, authenticated: true });
export const unpublishHealthResource = (articleId, expectedVersion) => request(articlePath(articleId, "/unpublish"), { method: "POST", body: { expectedVersion }, authenticated: true });
export const archiveHealthResource = (articleId, expectedVersion) => request(articlePath(articleId, "/archive"), { method: "POST", body: { expectedVersion }, authenticated: true });
export const listHealthResourceVersions = (articleId) => request(articlePath(articleId, "/versions"), { authenticated: true });
export const getHealthResourceVersion = (articleId, versionNumber) => request(articlePath(articleId, `/versions/${Number(versionNumber)}`), { authenticated: true });
export const listHealthResourceRevisions = (articleId, params = {}) => request(`${articlePath(articleId, "/revisions")}${healthQuery(params)}`, { authenticated: true });
export const getHealthResourceRevision = (articleId, revisionId) => request(articlePath(articleId, `/revisions/${encodeURIComponent(revisionId)}`), { authenticated: true });
// Media: presigned browser upload. The intent returns a POST policy; the file goes straight to storage, then is verified and finalised.
export const requestHealthResourceMediaUpload = (body) => request(healthResourcePath("/media"), { method: "POST", body, authenticated: true });
export const verifyHealthResourceMedia = (mediaId) => request(healthResourcePath(`/media/${encodeURIComponent(mediaId)}/verify`), { method: "POST", authenticated: true });
export const finaliseHealthResourceMedia = (mediaId) => request(healthResourcePath(`/media/${encodeURIComponent(mediaId)}/finalise`), { method: "POST", authenticated: true });
