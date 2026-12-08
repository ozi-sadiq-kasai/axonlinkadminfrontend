import { canOpenScreen } from "../accessControl";
import "./usersSubmenu.css";

// The one place that defines the Users subsections, in sidebar order.
// Guest Clinicians is not listed: its route still exists, but it is no longer a Users subsection.
export const USERS_SUBSECTIONS = Object.freeze([
  { screen: "patients", label: "Patients" },
  { screen: "specialists", label: "Specialists" },
  { screen: "medical-officers", label: "Medical Officers" },
  { screen: "allied-medical-officers", label: "Allied Medical Officers" },
  { screen: "facilities", label: "Facilities" },
]);

export function isUsersSubsection(screen) {
  return USERS_SUBSECTIONS.some((item) => item.screen === screen);
}

// Renders directly under the Users item. Only subsections the role may open are shown.
export function UsersSubmenu({ role, activeScreen, onNavigate, className = "" }) {
  const items = USERS_SUBSECTIONS.filter((item) => canOpenScreen(role, item.screen));
  if (!items.length) return null;
  return (
    <div className={`users-submenu${className ? ` ${className}` : ""}`} role="group" aria-label="Users">
      {items.map((item) => {
        const active = item.screen === activeScreen;
        return (
          <button
            key={item.screen}
            type="button"
            className={`users-submenu__item${active ? " users-submenu__item--active" : ""}`}
            aria-current={active ? "page" : undefined}
            onClick={() => onNavigate?.(item.screen)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
