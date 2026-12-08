import { useEffect, useState } from "react";
import AccountMenu from "./AccountMenu";

// Account bar for phone-width screens, where the sidebar account block is hidden. It sits in the page flow above the
// screen, so it never overlaps content. It is shown only while an administrator is signed in.
export default function AccountBar() {
  const [admin, setAdmin] = useState(null);

  useEffect(() => {
    const onState = (event) => setAdmin(event.detail?.signedIn ? event.detail.admin || null : null);
    window.addEventListener("axonlink:session-state", onState);
    return () => window.removeEventListener("axonlink:session-state", onState);
  }, []);

  if (!admin) return null;
  const initials = `${admin.firstName?.[0] || ""}${admin.lastName?.[0] || ""}`.toUpperCase() || "AX";

  return (
    <div className="account-bar">
      <AccountMenu className="account-bar__menu" placement="down">
        <span className="account-bar__name"><i>{initials}</i>{admin.firstName} {admin.lastName}</span>
      </AccountMenu>
    </div>
  );
}
