import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import NetworkStatus from "./NetworkStatus";
import { registerAppShell } from "./registerAppShell";
// Loaded after App so the shared shell wins over the page stylesheets at equal specificity.
import "./admin-design.css";

registerAppShell();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <NetworkStatus />
    <App />
  </StrictMode>,
);
