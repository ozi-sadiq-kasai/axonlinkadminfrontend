import { useCallback, useEffect, useState } from "react";
import ConfirmDialog from "../HealthResources/ConfirmDialog";
import { logoutAdmin } from "./authApi";
import { askOtherTabsForUnsavedChanges, hasUnsavedChanges } from "./sessionBus";

// Visible Logout for signed-in administrators. Before signing out it checks this window and other open console windows for
// unsaved Health Resources changes, and asks for confirmation if any would be discarded.
export default function SignOutControl() {
  const [signedIn, setSignedIn] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onState = (event) => setSignedIn(Boolean(event.detail?.signedIn));
    window.addEventListener("axonlink:session-state", onState);
    return () => window.removeEventListener("axonlink:session-state", onState);
  }, []);

  const performSignOut = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      await logoutAdmin();
    } catch {
      // logoutAdmin already tolerates a failed revoke; the local session is cleared either way.
    } finally {
      setBusy(false);
      setDialog(null);
      window.dispatchEvent(new CustomEvent("axonlink:signed-out"));
    }
  }, []);

  const requestSignOut = useCallback(async () => {
    setError("");
    const inThisWindow = hasUnsavedChanges();
    const inOtherWindows = await askOtherTabsForUnsavedChanges();
    if (inThisWindow || inOtherWindows) {
      setDialog({ inThisWindow, inOtherWindows });
      return;
    }
    await performSignOut();
  }, [performSignOut]);

  const cancel = useCallback(() => setDialog(null), []);

  if (!signedIn) return null;

  return (
    <>
      <button type="button" className="session-logout" onClick={requestSignOut} disabled={busy || Boolean(dialog)}>
        Log out
      </button>
      {error ? <p className="session-logout__error" role="alert">{error}</p> : null}
      <ConfirmDialog
        open={Boolean(dialog)}
        title="Sign out and discard unsaved changes?"
        confirmLabel="Sign out"
        tone="danger"
        busy={busy}
        onConfirm={performSignOut}
        onCancel={cancel}
      >
        {dialog?.inThisWindow ? (
          <p>This window has unsaved Health Resources changes. Signing out discards them. Save the draft first to keep them.</p>
        ) : null}
        {dialog?.inOtherWindows ? (
          <p>Another Axonlink admin window has unsaved Health Resources changes. Signing out here ends that window’s session too. Its unsaved changes stay in that window until you sign in again there.</p>
        ) : null}
      </ConfirmDialog>
    </>
  );
}
