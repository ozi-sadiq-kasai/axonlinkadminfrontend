export const ROLE_SCREEN_ACCESS = Object.freeze({
  SUPER_ADMIN: ["dashboard", "users", "referrals", "activities", "reports", "role-access", "system-control", "communication", "profile", "deletion-requests", "health-resources"],
  ADMIN: ["dashboard", "referrals", "activities", "communication", "profile", "health-resources"],
  SUPPORT: ["dashboard", "users", "activities", "communication", "profile"],
  AUDITOR: ["dashboard", "users", "system-control", "profile", "health-resources"],
});

const USER_SCREENS = new Set(["patients", "specialists", "medical-officers", "facilities", "guest-clinicians"]);

export function permissionScreen(screen) {
  return USER_SCREENS.has(screen) ? "users" : screen;
}

export function canAccessScreen(role, screen) {
  if (screen === "allied-medical-officers") return role === "SUPER_ADMIN";
  return Boolean(role && ROLE_SCREEN_ACCESS[role]?.includes(permissionScreen(screen)));
}

// Communication is now the home of Health Resources. Roles that may open either area can open the Communication screen,
// but each tab still needs its own permission: the Communications tab needs "communication", Health Resources needs "health-resources".
export function canOpenScreen(role, screen) {
  if (screen === "communication") return canAccessScreen(role, "communication") || canAccessScreen(role, "health-resources");
  return canAccessScreen(role, screen);
}

export function visibleForRole(role, items) {
  return items.filter((item) => canOpenScreen(role, item.screen));
}
