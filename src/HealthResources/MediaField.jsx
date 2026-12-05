import { useRef, useState } from "react";
import { MEDIA_UPLOADS_CONFIGURED } from "./healthResourceModel";
import { MEDIA_RULES, uploadHealthResourceMedia } from "./mediaUpload";

const PHASE_TEXT = {
  requesting: "Preparing upload…",
  uploading: "Uploading…",
  verifying: "Checking the file…",
  finalising: "Saving the file…",
  done: "Uploaded.",
};

// Media selection for the cover, video and video thumbnail. Uploads run only where the build enables them; elsewhere the
// control is hidden and an existing reference stays visible. A failed step keeps the previous selection unchanged.
export default function MediaField({ label, kind, mediaId, onUploaded, onClear, disabled = false, required = false, helpText }) {
  const inputRef = useRef(null);
  const [phase, setPhase] = useState(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const uploadsEnabled = MEDIA_UPLOADS_CONFIGURED && Boolean(MEDIA_RULES[kind]) && Boolean(onUploaded);
  const busy = phase !== null && phase !== "done";

  async function handleFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setProgress(0);
    try {
      const id = await uploadHealthResourceMedia({ kind, file, onPhase: setPhase, onProgress: setProgress });
      onUploaded(id);
    } catch (uploadError) {
      setPhase(null);
      setError(uploadError?.message || "The upload could not be completed. Try again.");
    }
  }

  return (
    <div className="hr-media">
      <div className="hr-media__header">
        <span className="hr-field__label">{label}{required ? " *" : ""}</span>
      </div>
      <div className="hr-media__state" aria-live="polite">
        {busy ? <span>{PHASE_TEXT[phase]}{phase === "uploading" ? ` ${Math.round(progress * 100)}%` : ""}</span>
          : mediaId ? <span>{label} selected</span> : <span className="hr-muted">None selected</span>}
      </div>
      {error ? <p className="hr-media__note" role="alert">{error}</p> : null}
      <div className="hr-media__actions">
        {disabled || !uploadsEnabled ? null : (
          <>
            <input ref={inputRef} type="file" hidden accept={MEDIA_RULES[kind].types.join(",")} onChange={handleFile} />
            <button type="button" className="hr-button hr-button--ghost" disabled={busy} onClick={() => inputRef.current?.click()}>
              {mediaId ? `Replace ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}
            </button>
          </>
        )}
        {mediaId && onClear && !disabled && !busy ? (
          <button type="button" className="hr-button hr-button--ghost" onClick={onClear}>Remove</button>
        ) : null}
      </div>
      {uploadsEnabled && helpText ? <p className="hr-media__note">{helpText}</p> : null}
      {!uploadsEnabled && !disabled ? (
        <p className="hr-media__note">Media uploads are not enabled in this environment.</p>
      ) : null}
    </div>
  );
}
