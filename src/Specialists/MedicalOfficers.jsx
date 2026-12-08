import { Shell } from "./Specialists";
import "./specialists.css";

// Placeholder: there is no dedicated Medical Officers management screen yet.
// It is a Users subsection so the navigation is complete; no new management functionality is introduced here.
export default function MedicalOfficers({ currentAdmin, onNavigate }) {
  return (
    <Shell currentAdmin={currentAdmin} onNavigate={onNavigate} pageTitle="Medical Officers" activeScreen="medical-officers">
      <div className="sp-content">
        <section className="sp-card">
          <h2>Medical Officers</h2>
          <p>A dedicated Medical Officers management view is not available yet. Medical Officers are currently listed with other clinicians in Specialists.</p>
          <button type="button" onClick={() => onNavigate?.("specialists")}>Open Specialists</button>
        </section>
      </div>
    </Shell>
  );
}
