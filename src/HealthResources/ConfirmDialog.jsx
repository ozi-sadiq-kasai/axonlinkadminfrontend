import { useEffect, useId, useRef } from "react";

// Confirmation for actions that change what patients see. Escape and Cancel both leave the action untouched.
export default function ConfirmDialog({ open, title, children, confirmLabel, tone = "primary", busy = false, onConfirm, onCancel }) {
  const titleId = useId();
  const cancelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    cancelRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape" && !busy) onCancel(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="hr-dialog-backdrop">
      <div className="hr-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>{title}</h2>
        <div className="hr-dialog__body">{children}</div>
        <div className="hr-dialog__actions">
          <button type="button" className="hr-button hr-button--ghost" ref={cancelRef} onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className={`hr-button hr-button--${tone}`} onClick={onConfirm} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
