import { useCallback, useEffect, useRef, useState } from "react";
import ConfirmDialog from "../HealthResources/ConfirmDialog";
import { logoutAdmin } from "./authApi";
import { askOtherTabsForUnsavedChanges, hasUnsavedChanges } from "./sessionBus";

// The signed-in administrator's account control. It wraps the existing account block in each screen's sidebar or header,
// so Logout sits inside the account section and never overlays page content. Before signing out it checks this window and
// other open console windows for unsaved Health Resources changes, and asks for confirmation if any would be discarded.
//
// Props:
// - className: class for the outer wrapper, so the screen keeps its existing layout for the account block.
// - triggerClassName: optional class for the button itself (used where the button is the account block).
// - placement: "up" opens the menu above the trigger (sidebars), "down" below it (header).
// - onNavigate: when given, the menu offers "My profile".
export default function AccountMenu({ className = "", triggerClassName = "", placement = "up", onNavigate, children }) {
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [position, setPosition] = useState({});
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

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
      setOpen(false);
      window.dispatchEvent(new CustomEvent("axonlink:signed-out"));
    }
  }, []);

  const requestSignOut = useCallback(async () => {
    setError("");
    const inThisWindow = hasUnsavedChanges();
    const inOtherWindows = await askOtherTabsForUnsavedChanges();
    setOpen(false);
    if (inThisWindow || inOtherWindows) {
      setDialog({ inThisWindow, inOtherWindows });
      return;
    }
    await performSignOut();
  }, [performSignOut]);

  const cancelDialog = useCallback(() => setDialog(null), []);

  // The popover is fixed to the viewport, so a scrolling sidebar cannot clip it.
  const openMenu = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPosition(placement === "down"
        ? { top: rect.bottom + 8, right: Math.max(8, window.innerWidth - rect.right) }
        : { bottom: Math.max(8, window.innerHeight - rect.top + 8), left: Math.max(8, rect.left) });
    }
    setOpen((value) => !value);
  };

  return (
    <div className={`account-menu ${className}`.trim()} ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className={`account-menu__trigger ${triggerClassName}`.trim()}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={openMenu}
        disabled={busy}
      >
        {children}
      </button>
      {open ? (
        <div role="menu" aria-label="Account" className="account-menu__popover" style={position}>
          {onNavigate ? (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onNavigate("profile"); }}>
              My profile
            </button>
          ) : null}
          <button type="button" role="menuitem" className="account-menu__logout" onClick={requestSignOut} disabled={busy}>
            Log out
          </button>
        </div>
      ) : null}
      {error ? <p className="account-menu__error" role="alert">{error}</p> : null}
      <ConfirmDialog
        open={Boolean(dialog)}
        title="Sign out and discard unsaved changes?"
        confirmLabel="Sign out"
        tone="danger"
        busy={busy}
        onConfirm={performSignOut}
        onCancel={cancelDialog}
      >
        {dialog?.inThisWindow ? (
          <p>This window has unsaved Health Resources changes. Signing out discards them. Save the draft first to keep them.</p>
        ) : null}
        {dialog?.inOtherWindows ? (
          <p>Another Axonlink admin window has unsaved Health Resources changes. Signing out here ends that window’s session too. Its unsaved changes stay in that window until you sign in again there.</p>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
