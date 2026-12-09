import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import NetworkStatus from "./NetworkStatus";
import { registerAppShell } from "./registerAppShell";
// Loaded after App so the shared shell wins over the page stylesheets at equal specificity.
import "./admin-design.css";

registerAppShell();

// Narrow-screen navigation. The menu button and overlay sit outside React's tree, so they persist across screens and
// need no change to any page. Opening the menu adds ax-nav-open to <html>; the CSS in admin-design.css does the rest.
const NAV_OPEN = "ax-nav-open";
const SIDEBAR_SELECTOR = '[class$="-shell"] > aside';
function installNarrowNavigation() {
  const root = document.documentElement;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "ax-nav-toggle";
  toggle.setAttribute("aria-controls", "ax-admin-sidebar");
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-label", "Open menu");
  toggle.textContent = "\u2630";
  const overlay = document.createElement("div");
  overlay.className = "ax-nav-overlay";
  overlay.setAttribute("aria-hidden", "true");

  const isOpen = () => root.classList.contains(NAV_OPEN);
  const setOpen = (open, { restoreFocus = false } = {}) => {
    root.classList.toggle(NAV_OPEN, open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    const sidebar = document.querySelector(SIDEBAR_SELECTOR);
    if (sidebar) sidebar.id = "ax-admin-sidebar";
    if (open && sidebar) {
      const first = sidebar.querySelector("button");
      if (first) first.focus({ preventScroll: true });
    }
    if (!open && restoreFocus) toggle.focus({ preventScroll: true });
  };

  toggle.addEventListener("click", () => setOpen(!isOpen()));
  overlay.addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) setOpen(false, { restoreFocus: true });
  });
  // Choosing a destination closes the drawer, so the new screen is visible straight away.
  // The path is read from the event, not the DOM: React may already have replaced the sidebar during the click.
  document.addEventListener("click", (event) => {
    if (!isOpen()) return;
    const path = event.composedPath();
    const pickedDestination = path.some((node) => node instanceof HTMLButtonElement && node.closest?.(SIDEBAR_SELECTOR) !== null)
      || path.some((node) => node instanceof HTMLElement && node.matches?.(SIDEBAR_SELECTOR + " button"));
    if (pickedDestination) setOpen(false);
  });
  document.body.prepend(toggle, overlay);
}
installNarrowNavigation();

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <NetworkStatus />
    <App />
  </StrictMode>,
);
