import Specialists from "./Specialists";

// Medical Officers are the GENERALIST classification. The Specialists management screen is reused, filtered to that
// classification: list, search, pagination, profile, credential review and account actions are the same code paths.
export default function MedicalOfficers({ currentAdmin, onNavigate }) {
  return <Specialists currentAdmin={currentAdmin} onNavigate={onNavigate} classification="GENERALIST" />;
}
