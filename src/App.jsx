import GuestClinicians from './Specialists/GuestClinicians';
import AlliedMedicalOfficers from "./Specialists/AlliedMedicalOfficers";
import { Component, useCallback, useEffect, useState } from "react";
import AuthenticationApp from "./authentication/AuthenticationApp";
import "./authentication/authentication.css";
import { forgetSession, getCurrentAdmin } from "./authentication/authApi";
import { answerUnsavedCheck, subscribeSessionMessages } from "./authentication/sessionBus";
import AccountBar from "./authentication/AccountBar";
import AccountMenu from "./authentication/AccountMenu";
import Dashboard from "./Dashboard/dashboard/Dashboard";
import RoleAccess from "./RoleAccess/RoleAccess";
import Patients from "./Patients/Patients";
import Specialists from "./Specialists/Specialists";
import MedicalOfficers from "./Specialists/MedicalOfficers";
import Facilities from "./Facilities/Facilities";
import { Activities, Referrals } from "./Operations/Operations";
import SystemControl from "./SystemControl/SystemControl";
import Communication from "./Communication/Communication";
import Profile from "./Profile/Profile";
import Reports from "./Reports/Reports";
import DeletionRequests from "./DeletionRequests/DeletionRequests";
import { canAccessScreen, canOpenScreen } from "./accessControl";

class ScreenErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, details) {
    console.error("Axonlink admin screen failed to render", error, details);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f6f6f6", fontFamily: "Arial, sans-serif" }}>
        <section style={{ maxWidth: 560, padding: 28, borderRadius: 12, background: "white", boxShadow: "0 8px 30px rgba(0,0,0,.08)" }}>
          <h1 style={{ marginTop: 0, fontSize: 22 }}>Admin screen could not load</h1>
          <p style={{ color: "#666" }}>{this.state.error.message || "An unexpected screen error occurred."}</p>
          <button type="button" onClick={() => window.location.reload()} style={{ padding: "11px 20px", border: 0, borderRadius: 22, background: "#574aa7", color: "white", cursor: "pointer" }}>Try again</button>
        </section>
      </main>
    );
  }
}

function AppShell() {
  const [sessionNotice, setSessionNotice] = useState("");
  const [screen, setScreen] = useState(() => new URLSearchParams(window.location.search).get("screen"));
  const protectedScreen = screen === "guest-clinicians" || screen === "allied-medical-officers" || screen === "medical-officers" || screen === "dashboard" || screen === "role-access" || screen === "patients" || screen === "specialists" || screen === "facilities" || screen === "activities" || screen === "referrals" || screen === "system-control" || screen === "communication" || screen === "profile" || screen === "reports" || screen === "deletion-requests" || screen === "health-resources";
  const [dashboardAccess, setDashboardAccess] = useState(
    protectedScreen ? "checking" : "not-needed",
  );
  const [currentAdmin, setCurrentAdmin] = useState(null);
  // Opening the console without a screen (the root address) first tries to restore a signed-in session from the refresh
  // cookie, so a returning administrator is not asked to sign in again. The sign-in form shows only if that fails.
  const [restoringSession, setRestoringSession] = useState(() => !new URLSearchParams(window.location.search).get("screen"));

  function navigate(nextScreen) {
    if (currentAdmin && !canOpenScreen(currentAdmin.role, nextScreen)) {
      window.history.pushState({}, "", "?screen=dashboard");
      setScreen("dashboard");
      return;
    }
    window.history.pushState({}, "", `?screen=${nextScreen}`);
    setScreen(nextScreen);
  }

  // Browser back and forward change the URL without going through navigate(), so keep the screen in step with it.
  useEffect(() => {
    function syncScreenFromUrl() {
      setScreen(new URLSearchParams(window.location.search).get("screen"));
    }
    window.addEventListener("popstate", syncScreenFromUrl);
    return () => window.removeEventListener("popstate", syncScreenFromUrl);
  }, []);

  // Ends the session in this tab: forgets the token and admin, leaves any screen, and shows the sign-in screen with a notice.
  // Drafts are not touched here; the sign-out control decides whether they are cleared.
  const endSessionHere = useCallback((notice) => {
    forgetSession();
    setCurrentAdmin(null);
    setDashboardAccess("denied");
    setScreen(null);
    setSessionNotice(notice);
    window.history.replaceState({}, "", window.location.pathname);
  }, []);

  // Keeps the sign-out control in step with whether a screen is open for an authenticated admin.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("axonlink:session-state", { detail: { signedIn: Boolean(currentAdmin) && dashboardAccess === "allowed", admin: currentAdmin } }));
  }, [currentAdmin, dashboardAccess]);

  useEffect(() => {
    const onSignedOutHere = () => endSessionHere("You have signed out.");
    const onSessionEnded = (event) => endSessionHere(
      event.detail?.reason === "expired" ? "Your session has ended. Please sign in again." : "Your session is no longer active. Please sign in again.",
    );
    window.addEventListener("axonlink:signed-out", onSignedOutHere);
    window.addEventListener("axonlink:session-ended", onSessionEnded);
    return () => {
      window.removeEventListener("axonlink:signed-out", onSignedOutHere);
      window.removeEventListener("axonlink:session-ended", onSessionEnded);
    };
  }, [endSessionHere]);

  // Other tabs: a sign-out elsewhere ends the session here, and an unsaved-changes question is answered for the sign-out warning.
  useEffect(() => subscribeSessionMessages((message) => {
    if (message?.type === "signed-out") endSessionHere("You were signed out in another window.");
    if (message?.type === "unsaved-check") answerUnsavedCheck(message.requestId);
  }), [endSessionHere]);

  function handleAuthenticated(admin) {
    setSessionNotice("");
    setCurrentAdmin(admin);
    setDashboardAccess("allowed");
    window.history.replaceState({}, "", "?screen=dashboard");
    setScreen("dashboard");
  }

  useEffect(() => {
    if (!restoringSession) return undefined;
    let active = true;
    getCurrentAdmin()
      .then((admin) => { if (active) handleAuthenticated(admin); })
      .catch(() => {})
      .finally(() => { if (active) setRestoringSession(false); });
    return () => { active = false; };
    // Runs once on load; later sign-in goes through handleAuthenticated.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!protectedScreen) return;

    let active = true;
    getCurrentAdmin()
      .then((admin) => {
        if (active) { setCurrentAdmin(admin); setDashboardAccess("allowed"); }
      })
      .catch(() => {
        if (!active) return;
        window.history.replaceState({}, "", window.location.pathname);
        setDashboardAccess("denied");
      });

    return () => {
      active = false;
    };
  }, [screen, protectedScreen]);

  if (restoringSession) {
    return <div className="session-loading">Checking your admin session…</div>;
  }

  if (protectedScreen && dashboardAccess === "checking") {
    return <div className="session-loading">Checking your admin session…</div>;
  }

  if (protectedScreen && dashboardAccess === "allowed" && currentAdmin && !canOpenScreen(currentAdmin.role, screen)) {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f6f6f6", fontFamily: "Arial, sans-serif" }}>
        <section style={{ maxWidth: 560, padding: 28, borderRadius: 12, background: "white", boxShadow: "0 8px 30px rgba(0,0,0,.08)" }}>
          <h1 style={{ marginTop: 0, fontSize: 22 }}>Access restricted</h1>
          <p style={{ color: "#666" }}>Your {currentAdmin.role.replaceAll("_", " ").toLowerCase()} role does not have access to this area.</p>
          <button type="button" onClick={() => navigate("dashboard")} style={{ padding: "11px 20px", border: 0, borderRadius: 22, background: "#574aa7", color: "white", cursor: "pointer" }}>Return to dashboard</button>
          <AccountMenu className="restricted-account" placement="down"><span>{currentAdmin.firstName} {currentAdmin.lastName}</span></AccountMenu>
        </section>
      </main>
    );
  }

  if (screen === "dashboard" && dashboardAccess === "allowed") {
    return <Dashboard currentAdmin={currentAdmin} onNavigate={navigate} />;
  }
  if (screen === "deletion-requests" && dashboardAccess === "allowed") return <ScreenErrorBoundary><DeletionRequests currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;

  if (screen === "role-access" && dashboardAccess === "allowed") {
    return <ScreenErrorBoundary><RoleAccess currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  }

  if (screen === "patients" && dashboardAccess === "allowed") {
    return <ScreenErrorBoundary><Patients currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  }

  if (screen === "medical-officers" && dashboardAccess === "allowed") return <ScreenErrorBoundary><MedicalOfficers currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;

  if (screen === "allied-medical-officers" && dashboardAccess === "allowed") return <ScreenErrorBoundary><AlliedMedicalOfficers currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;

  if (screen === "guest-clinicians" && dashboardAccess === "allowed") return <ScreenErrorBoundary><GuestClinicians currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;

  if (screen === "specialists" && dashboardAccess === "allowed") {
    return <ScreenErrorBoundary><Specialists currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  }
  if (screen === "facilities" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Facilities currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  if (screen === "activities" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Activities currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  if (screen === "referrals" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Referrals currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  if (screen === "system-control" && dashboardAccess === "allowed") return <ScreenErrorBoundary><SystemControl currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  if (screen === "communication" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Communication currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;
  // Health Resources now lives inside Communication. Older links to ?screen=health-resources open its tab directly.
  if (screen === "health-resources" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Communication currentAdmin={currentAdmin} onNavigate={navigate} initialTab="health-resources" /></ScreenErrorBoundary>;
  if (screen === "profile" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Profile currentAdmin={currentAdmin} onNavigate={navigate} onAdminChanged={setCurrentAdmin} /></ScreenErrorBoundary>;
  if (screen === "reports" && dashboardAccess === "allowed") return <ScreenErrorBoundary><Reports currentAdmin={currentAdmin} onNavigate={navigate} /></ScreenErrorBoundary>;

  return (
    <>
      {sessionNotice ? <p className="session-notice" role="status">{sessionNotice}</p> : null}
      <AuthenticationApp onAuthenticated={handleAuthenticated} />
    </>
  );
}

export default function App() {
  return (
    <>
      <AccountBar />
      <AppShell />
    </>
  );
}
